import { readdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { BadRequestException, ConflictException, ForbiddenException, GoneException, HttpException, HttpStatus, Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import {
  FINISHED_RUN_STATUSES,
  MAX_VIDEOS_PER_RUN,
  type KeyMode,
  PARAMS,
  REPORT_FILE_NAME,
  STEPS,
  GEMINI_PARAM_GROUPS,
  GEMINI_STEPS,
  isGeminiStep,
  isStepKey,
  stepLabel,
  validateParams,
  type CleanResultDto,
  type DeleteResultDto,
  type FinalVideoDto,
  type FinalVideosDto,
  type ParamValues,
  type RunDetailDto,
  type RunStorageDto,
  type RunListDto,
  type RunStatus,
  type StepKey,
  type RunQueueDto,
} from "@media/shared";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { GeminiUsageService } from "../billing/gemini-usage.service.js";
import { BillingService } from "../billing/billing.service.js";
import { SettingsService } from "../billing/settings.service.js";
import { StorageService } from "../billing/storage.service.js";
import { FeedbackService } from "./feedback.service.js";
import { DbService } from "../db/db.service.js";
import { ProfilesService } from "../profiles/profiles.service.js";
import { PipelineService } from "../pipeline/pipeline.service.js";
import { parseReport } from "./final-report.js";
import { cleanableEntries, removeAll, sizeOf } from "./job-files.js";
import { RunsRepository } from "./runs.repository.js";

const DOUYIN_URL = /^https?:\/\/([a-z0-9-]+\.)*(douyin\.com|iesdouyin\.com)\//i;
const SHARED_LINK = /https?:\/\/[^\s]*(douyin\.com|iesdouyin\.com)\/[^\s]*/i;
const RUN_STATUSES: RunStatus[] = ["queued", "running", "success", "failed", "cancelled", "interrupted"];
/** Khoảng cách tối thiểu giữa hai lần đối chiếu file của cùng một job khi người dùng mở trang. */
const SYNC_EVERY_MS = 30_000;

@Injectable()
export class RunsService {
  private readonly logger = new Logger(RunsService.name);
  /** jobId → lần đối chiếu file gần nhất (ms). */
  private readonly lastSync = new Map<string, number>();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly repo: RunsRepository,
    private readonly pipeline: PipelineService,
    private readonly profiles: ProfilesService,
    private readonly billing: BillingService,
    private readonly settings: SettingsService,
    private readonly storageSvc: StorageService,
    private readonly db: DbService,
    private readonly feedback: FeedbackService,
    private readonly geminiUsage: GeminiUsageService,
  ) {}

  /** Giá trị mặc định của form (định nghĩa trong @media/shared, không đọc từ .env). */
  defaults(): ParamValues {
    return Object.fromEntries(PARAMS.map((def) => [def.key, def.fallback]));
  }

  async create(userId: number, body: unknown): Promise<RunDetailDto> {
    const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const raw = typeof input.sourceUrl === "string" ? input.sourceUrl.trim() : "";
    if (!raw) throw new BadRequestException("Chưa nhập đường dẫn video Douyin");
    // Cho phép dán nguyên đoạn chia sẻ của app Douyin ("... https://v.douyin.com/xxx/ Copy ..."): lấy link trong đó
    const sourceUrl = SHARED_LINK.exec(raw)?.[0] ?? raw;
    if (sourceUrl.length > 2000 || !DOUYIN_URL.test(sourceUrl)) {
      throw new BadRequestException("Đường dẫn phải là link video Douyin (douyin.com)");
    }
    const params = this.checkParams(input.params, await this.isDev(userId));
    const probe = await this.probeFor(userId, input.probe);
    const keyMode = probe ? "acme" : await this.keyModeFor(userId, input.keyMode);
    const id = await this.startRun(userId, keyMode, params, { sourceUrl, probe });
    return this.get(id, userId);
  }

  /** Chạy lại từ đầu với cùng link; `params` (nếu có) ghi đè tham số cũ. Tính là một lần chạy mới. */
  async rerun(id: number, body: unknown, owner: number): Promise<RunDetailDto> {
    const old = await this.mustGet(id, owner);
    const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const params = this.checkParams(input.params ?? old.params, await this.isDev(owner));
    const probe = await this.probeFor(owner, input.probe ?? old.probe);
    const keyMode = probe ? "acme" : await this.keyModeFor(owner, input.keyMode ?? old.billing?.keyMode);
    const newId = await this.startRun(owner, keyMode, params, { sourceUrl: old.sourceUrl, probe });
    return this.get(newId, owner);
  }

  /**
   * Run đo chi phí: chỉ tài khoản có role "dev" được tạo. Dùng key của Acme, không giữ chỗ, không trừ tiền; số đo Gemini
   * ghi riêng (gemini_usage.probe) và hiện ở trang admin, tab Thu chi AI.
   */
  private async probeFor(userId: number, requested: unknown): Promise<boolean> {
    if (requested !== true) return false;
    const [row] = await this.db.sql<{ role: string }[]>`select role from users where id = ${userId}`;
    if (row?.role !== "dev") throw new ForbiddenException("Chỉ tài khoản Dev được tạo run đo chi phí");
    return true;
  }

  /** Key mode của run mới: theo yêu cầu, không thì theo lựa chọn đã lưu của tài khoản. */
  private async keyModeFor(userId: number, requested: unknown): Promise<KeyMode> {
    if (requested === "acme" || requested === "own") return requested;
    const [row] = await this.db.sql<{ preferred_keys: KeyMode }[]>`select preferred_keys from users where id = ${userId}`;
    return row?.preferred_keys ?? "acme";
  }

  /**
   * Kiểm tra trước khi chạy (key, dung lượng, credit) rồi tạo run và giữ chỗ credit trong cùng transaction.
   * Credit giữ chỗ đủ cho số video tối đa; khi xong chỉ trừ đúng số video thật.
   */
  private async startRun(
    userId: number,
    keyMode: KeyMode,
    params: ParamValues,
    extra: Omit<Parameters<RunsRepository["create"]>[0], "params" | "profileId" | "userId" | "keyMode" | "hold">,
  ): Promise<number> {
    let profileId: number;
    if (keyMode === "acme") {
      if (await this.settings.acmeKeysBusy()) {
        throw coded(409, "E_ACME_BUSY", "Key của Acme đang tạm dừng hoặc hết hạn mức: hãy dùng key của bạn hoặc thử lại sau");
      }
      profileId = await this.profiles.acmeId();
    } else {
      profileId = await this.profiles.userProfileId(userId);
      if (!(await this.profiles.hasAllKeys(profileId))) {
        throw coded(400, "E_KEYS_MISSING", "Chưa đủ key Apify và Gemini: thêm ở trang Hồ sơ hoặc chọn key của Acme");
      }
    }
    const [used, packs] = await Promise.all([this.storageSvc.usedBytes(userId), this.storageSvc.activePacks(userId)]);
    if (used >= StorageService.quota(packs)) {
      throw coded(409, "E_STORAGE_FULL", "Hết dung lượng lưu trữ: xoá bớt video hoặc mua thêm dung lượng");
    }
    const target = Number(params.REORDER_TARGET_VIDEOS) || 0;
    const maxVideos = target > 0 ? Math.min(target, MAX_VIDEOS_PER_RUN) : MAX_VIDEOS_PER_RUN;
    // run đo chi phí không giữ chỗ credit (không thu tiền)
    const id = await this.billing.reserveAndCreate(userId, keyMode, extra.probe ? 0 : maxVideos, async (tx, hold) => {
      // ví đã khoá trong transaction này: hai yêu cầu cùng lúc của một tài khoản không cùng lọt qua giới hạn
      const [row] = await tx<{ n: number; cap: number | null }[]>`
        select (select count(*) from runs where user_id = ${userId} and status in ('queued', 'running'))::int as n,
               (select max_active_runs from users where id = ${userId}) as cap`;
      const limit = row?.cap ?? this.config.maxActiveRunsPerUser;
      if ((row?.n ?? 0) >= limit) {
        throw coded(429, "E_TOO_MANY_RUNS",
          `Bạn đang có ${row!.n} lần chạy chưa xong (tối đa ${limit} lần cùng lúc): đợi một lần chạy xong hoặc huỷ bớt rồi thử lại`,
          { active: row!.n, limit });
      }
      return this.repo.create({ ...extra, params, profileId, userId, keyMode, hold }, tx);
    });
    this.pipeline.enqueue(id);
    return id;
  }

  /**
   * Chạy tiếp từ bước lỗi: run mới dùng chung thư mục job, các bước đã xong lấy lại kết quả cũ.
   * Có thể chỉnh tham số (ví dụ đổi số video rồi chạy lại từ "Nấu các cảnh"), và chọn bước bắt đầu.
   */
  async resume(id: number, body: unknown, owner: number): Promise<RunDetailDto> {
    const old = await this.mustGet(id, owner);
    if (!FINISHED_RUN_STATUSES.includes(old.status) || this.pipeline.isRunningHere(id)) {
      throw new ConflictException("Run này chưa kết thúc");
    }
    if (old.billing?.filesDeletedAt) {
      throw new BadRequestException("File của run này đã bị xoá: chỉ chạy lại từ đầu được");
    }
    if (old.cleanedAt) {
      throw new BadRequestException("Run này đã được dọn dữ liệu (chỉ còn video final): chỉ chạy lại từ đầu được");
    }
    const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const rows = await this.repo.getStepRows(id);
    const done = new Set(rows.filter((r) => r.status === "success" || r.status === "reused").map((r) => r.step_key));

    // "Tiếp tục với các video đạt" (retry.ts): bước Gemini đã hết lượt giữ các video đạt của lần trước, không gọi Gemini.
    // Chỉ khi chuỗi bị khoá ở bước đó và lần lỗi cuối còn ít nhất một video đạt; giữ nguyên cấu hình (video đạt gắn với nó).
    const salvage = input.salvage === true;
    if (salvage) {
      const blocked = old.retry.blockedStep;
      const good = blocked ? old.steps.find((s) => s.key === blocked)?.errorParams?.good : undefined;
      if (!blocked || typeof good !== "number" || good < 1) {
        throw coded(409, "E_NO_GOOD_VIDEOS", "Không có video đạt để tiếp tục: hãy chạy lại link với cấu hình khác");
      }
      input.fromStep = blocked;
      input.params = undefined;
    }

    let startStep: StepKey | undefined;
    if (input.fromStep !== undefined) {
      if (!isStepKey(input.fromStep)) throw new BadRequestException("Bước không hợp lệ");
      startStep = input.fromStep;
    } else {
      startStep = STEPS.find((s) => !done.has(s.key))?.key;
    }
    if (!startStep) throw new BadRequestException("Run này đã chạy xong mọi bước");
    const startIndex = STEPS.findIndex((s) => s.key === startStep);
    const missing = STEPS.slice(0, startIndex).find((s) => !done.has(s.key));
    if (missing) throw new BadRequestException(`Không thể bắt đầu từ bước này: bước "${missing.label}" chưa chạy xong`);
    if (startIndex === 0) throw new BadRequestException("Bắt đầu từ bước đầu tiên thì dùng chạy lại");
    // Run thành công rồi chạy lại từ một bước = chuỗi mới, không giới hạn theo chuỗi cũ (retry.ts)
    if (old.status !== "success") {
      const chain = await this.repo.chain(id);
      if (chain.active) throw new ConflictException("Đang có một lần chạy tiếp của run này: hãy đợi xong hoặc huỷ trước");
      const over = STEPS.slice(startIndex).find((s) =>
        isGeminiStep(s.key) && (old.retry.runs[s.key] ?? 0) >= old.retry.limit && !(salvage && s.key === startStep));
      if (over) {
        throw coded(409, "E_RETRY_LIMIT",
          `Bước "${over.label}" đã chạy ${old.retry.limit} lần mà vẫn lỗi: hãy chạy lại link với cấu hình khác từ trang chủ`);
      }
    }

    const params = this.checkParams(input.params ?? old.params, await this.isDev(owner));
    // chạy tiếp run đo chi phí vẫn là run đo chi phí (cùng chuỗi)
    const keyMode = old.probe ? "acme" : await this.keyModeFor(owner, input.keyMode ?? old.billing?.keyMode);
    const newId = await this.startRun(owner, keyMode, params, {
      probe: old.probe,
      sourceUrl: old.sourceUrl,
      context: old.context,
      title: old.title,
      jobId: old.jobId,
      resumedFrom: id,
      startStep,
      salvageStep: salvage ? startStep : undefined,
      reusedSteps: new Map(rows.map((r) => [r.step_key, r])),
    });
    return this.get(newId, owner);
  }

  /** Run đang chờ ở đâu: trong hàng đợi run, hoặc bước hiện tại đang chờ suất CPU / Gemini… (null: không chờ). */
  async queue(id: number, owner: number | null): Promise<RunQueueDto | null> {
    await this.mustGet(id, owner);
    return this.pipeline.queuePosition(id);
  }

  /**
   * Huỷ run. Người dùng tự huỷ (owner khác null) run dùng key của Acme: ghi lại số bước Gemini của chính run đã xong lúc bấm, để khi run kết
   * thúc BillingService tính phí huỷ theo đúng số đó (bước xong thêm trong lúc đang dừng không tính). Key riêng của người dùng hoặc admin huỷ: miễn phí.
   */
  async cancel(id: number, owner: number | null): Promise<RunDetailDto> {
    await this.mustGet(id, owner);
    if (owner !== null) {
      await this.db.sql`
        update runs set cancel_gemini_steps = (
          select count(*)::int from run_steps where run_id = ${id} and step_key = any(${[...GEMINI_STEPS]}::text[]) and status = 'success')
        where id = ${id} and status in ('queued', 'running') and key_mode = 'acme'`;
    }
    if (!(await this.pipeline.cancel(id))) {
      // run vừa kết thúc trước khi kịp huỷ: bỏ dấu huỷ đã ghi
      await this.db.sql`update runs set cancel_gemini_steps = null where id = ${id} and status <> 'cancelled'`;
      throw new ConflictException("Run này không còn chạy");
    }
    return this.get(id, owner);
  }

  /** Dung lượng thư mục job và các run dùng chung, cho hộp thoại xoá. */
  async storage(id: number, owner: number | null): Promise<RunStorageDto> {
    const run = await this.mustGet(id, owner);
    const dir = this.jobDir(run.jobId);
    const ids = await this.repo.idsByJobId(run.jobId);
    const cleanable = await cleanableEntries(dir);
    let cleanableBytes = 0;
    for (const p of cleanable) cleanableBytes += await sizeOf(p);
    return {
      jobId: run.jobId,
      sharedWith: ids.filter((other) => other !== id),
      busy: await this.pipeline.anyActive(ids),
      totalBytes: await sizeOf(dir),
      finalBytes: await sizeOf(path.join(dir, "output", "final")),
      cleanableBytes,
      cleanedAt: run.cleanedAt,
    };
  }

  /**
   * "Dọn dữ liệu": xoá video gốc, các clip, file tạm và video trung gian; chỉ giữ output/final và log.
   * Áp dụng cho cả thư mục job, nên mọi run dùng chung thư mục đều được đánh dấu đã dọn.
   */
  async clean(id: number, owner: number | null): Promise<CleanResultDto> {
    const run = await this.mustGet(id, owner);
    const ids = await this.repo.idsByJobId(run.jobId);
    if (await this.pipeline.anyActive(ids)) {
      throw new ConflictException("Có run đang chạy trên thư mục này, hãy đợi xong hoặc huỷ trước");
    }
    const entries = await cleanableEntries(this.jobDir(run.jobId));
    let freedBytes = 0;
    for (const p of entries) freedBytes += await sizeOf(p);
    await removeAll(entries);
    await this.repo.markCleaned(run.jobId, new Date());
    await this.storageSvc.refreshJob(run.jobId);
    for (const other of ids) await this.pipeline.notifyRunChanged(other);
    return { freedBytes, runIds: ids };
  }

  /**
   * Xoá hẳn: bản ghi run (cả các bước) và file của nó. Thư mục job bị xoá toàn bộ (kể cả final) khi
   * không còn run nào khác dùng; còn run khác dùng chung thì chỉ xoá log của run này.
   */
  async remove(id: number, owner: number | null): Promise<DeleteResultDto> {
    const run = await this.mustGet(id, owner);
    if (await this.pipeline.anyActive([id])) throw new ConflictException("Run đang chạy, hãy huỷ trước");
    const dir = this.jobDir(run.jobId);
    const others = (await this.repo.idsByJobId(run.jobId)).filter((other) => other !== id);
    let result: DeleteResultDto;
    if (others.length) {
      const logsDir = path.join(dir, "logs");
      const logs = (await readdir(logsDir).catch(() => [] as string[]))
        .filter((n) => n.startsWith(`${id}-`))
        .map((n) => path.join(logsDir, n));
      let freedBytes = 0;
      for (const p of logs) freedBytes += await sizeOf(p);
      await removeAll(logs);
      result = { files: "logs", freedBytes };
    } else {
      const freedBytes = await sizeOf(dir);
      await rm(dir, { recursive: true, force: true });
      result = { files: "all", freedBytes };
    }
    await this.repo.delete(id);
    if (others.length) await this.storageSvc.refreshJob(run.jobId);
    return result;
  }

  /** Video trong output/final kèm tiêu đề, lời thoại, cảnh báo đọc từ stats.txt. */
  async videos(id: number, owner: number | null): Promise<FinalVideosDto> {
    // chỉ cần chủ + thư mục job: không dựng cả chi tiết run (đỡ 4 truy vấn mỗi lần mở tab Video)
    const run = Number.isSafeInteger(id) && id > 0 ? await this.repo.brief(id) : undefined;
    if (!run || (owner !== null && run.userId !== owner)) throw new NotFoundException(`Không tìm thấy run ${id}`);
    await this.syncJobFiles(run.jobId);
    const finalDir = path.join(this.jobDir(run.jobId), "output", "final");
    const names = await readdir(finalDir).catch(() => [] as string[]);
    const report = names.includes(REPORT_FILE_NAME) ? REPORT_FILE_NAME : null;
    const sections = report ? parseReport(await readFile(path.join(finalDir, report), "utf8").catch(() => "")) : [];
    const videos: FinalVideoDto[] = [];
    for (const name of names.filter((n) => n.toLowerCase().endsWith(".mp4")).sort(naturalOrder)) {
      const index = Number(/video_(\d+)\.mp4$/i.exec(name)?.[1]) || null;
      const info = sections.find((s) => s.file === name) ?? sections.find((s) => index !== null && s.index === index);
      videos.push({
        missing: false,
        name,
        sizeBytes: (await stat(path.join(finalDir, name)).catch(() => null))?.size ?? 0,
        index,
        title: info?.title ?? null,
        angle: info?.angle ?? null,
        durationText: info?.durationText ?? null,
        transcript: info?.transcript ?? null,
        voice: info?.voice ?? null,
        warnings: info?.warnings ?? [],
        sourceOverlapS: info?.sourceOverlapS ?? null,
        videoOverlaps: info?.videoOverlaps ?? [],
      });
    }
    // Video có trong báo cáo (kế hoạch) mà không có file: vẫn trả về, đánh dấu missing, để web hiện chỗ trống
    // và cho người dùng báo lỗi. Tên giả "video_N.mp4" chỉ làm khoá, không có file để tải.
    for (const s of sections) {
      if (videos.some((v) => v.index === s.index || (s.file !== null && v.name === s.file))) continue;
      videos.push({
        missing: true,
        name: s.file ?? `video_${s.index}.mp4`,
        sizeBytes: 0,
        index: s.index,
        title: s.title,
        angle: s.angle,
        durationText: s.durationText,
        transcript: s.transcript,
        voice: s.voice,
        warnings: s.warnings,
        sourceOverlapS: s.sourceOverlapS,
        videoOverlaps: s.videoOverlaps,
      });
    }
    videos.sort((a, b) => (a.index ?? Infinity) - (b.index ?? Infinity) || naturalOrder(a.name, b.name));
    // báo cáo cũ chưa ghi giọng đọc: lấy từ tts.json nếu file thành phần còn
    if (videos.some((v) => v.transcript && !v.voice)) {
      const voices = await ttsVoices(this.jobDir(run.jobId));
      for (const v of videos) if (!v.voice && v.index !== null) v.voice = voices.get(v.index) ?? null;
    }
    // Thiếu file final là lỗi hệ thống: tự ghi nhận sự cố (mỗi run một lần) để Acme xử lý dù người dùng chưa báo
    const missing = videos.filter((v) => v.missing).map((v) => v.index);
    if (missing.length) {
      await this.feedback.recordIncident(id, "missing_file", { videos: missing, total: videos.length }).catch((e: Error) => {
        this.logger.warn(`không ghi được sự cố thiếu file của run ${id}: ${e.message}`);
      });
    }
    return { videos, report };
  }

  list(query: { limit?: string; offset?: string; status?: string }, owner: number): Promise<RunListDto> {
    const limit = Math.min(Math.max(Number(query.limit) || 50, 1), 200);
    const offset = Math.max(Number(query.offset) || 0, 0);
    const status = RUN_STATUSES.find((s) => s === query.status);
    return this.repo.list({ limit, offset, status, userId: owner });
  }

  /** Chi tiết run; trước đó đối chiếu với file thật trên ổ (file có thể bị xoá ngoài app). */
  async get(id: number, owner: number | null): Promise<RunDetailDto> {
    let run = await this.mustGet(id, owner);
    if (await this.syncJobFiles(run.jobId)) run = await this.mustGet(id, owner);
    // chi phí AI của run: chỉ admin (owner null) và tài khoản Dev; người dùng thường chỉ thấy số tiền bị trừ
    if (owner === null || (await this.isDev(owner))) run = { ...run, aiCost: await this.geminiUsage.runCost(id) };
    return run;
  }

  private async isDev(userId: number): Promise<boolean> {
    const [row] = await this.db.sql<{ role: string }[]>`select role from users where id = ${userId}`;
    return row?.role === "dev";
  }

  /**
   * Đối chiếu trạng thái run với file thật của thư mục job, cho trường hợp file bị xoá ngoài app
   * (admin xoá thẳng trên ổ / bucket):
   * - thư mục job không còn → mọi run của job "đã xoá file" (files_deleted_at), dung lượng = 0;
   * - còn thư mục nhưng file trung gian (input, temp, video chưa ghép giọng) đã hết, sau khi đã từng tải video
   *   → "đã dọn" (cleaned_at): không cho chạy tiếp từ giữa nữa;
   * - đo lại dung lượng (storage_bytes) để hạn mức của người dùng đúng với thực tế.
   * Bỏ qua khi job đang chạy. Mỗi job đối chiếu tối đa một lần mỗi SYNC_EVERY_MS, trừ khi `force`.
   * Trả về true nếu có thay đổi trạng thái (đã báo cho giao diện qua SSE).
   */
  async syncJobFiles(jobId: string, force = false): Promise<boolean> {
    const now = Date.now();
    if (!force && now - (this.lastSync.get(jobId) ?? 0) < SYNC_EVERY_MS) return false;
    this.lastSync.set(jobId, now);
    const rows = await this.db.sql<{ id: string; status: string; cleaned_at: Date | null; files_deleted_at: Date | null; storage_bytes: string | null }[]>`
      select id, status, cleaned_at, files_deleted_at, storage_bytes from runs where job_id = ${jobId}`;
    if (!rows.length || rows.every((r) => r.files_deleted_at)) return false;
    if (rows.some((r) => r.status === "queued" || r.status === "running" || this.pipeline.isRunningHere(Number(r.id)))) return false;
    const ids = rows.map((r) => Number(r.id));
    const dir = this.jobDir(jobId);
    let changed = false;

    const exists = (await stat(dir).catch(() => null))?.isDirectory() ?? false;
    if (!exists) {
      await this.db.sql`
        update runs set files_deleted_at = now(), storage_bytes = 0 where job_id = ${jobId} and files_deleted_at is null`;
      this.logger.warn(`Thư mục job ${jobId} không còn trên ổ: đánh dấu đã xoá file cho run ${ids.join(", ")}`);
      changed = true;
    } else {
      if (rows.some((r) => !r.cleaned_at)) {
        let leftover = 0;
        for (const p of await cleanableEntries(dir)) leftover += await sizeOf(p);
        if (leftover === 0) {
          const [downloaded] = await this.db.sql<{ n: string }[]>`
            select count(*) as n from run_steps
            where run_id = any(${ids}::bigint[]) and step_key = 'download_media' and status in ('success', 'reused')`;
          if (Number(downloaded?.n ?? 0) > 0) {
            await this.db.sql`update runs set cleaned_at = now() where job_id = ${jobId} and cleaned_at is null`;
            this.logger.warn(`File trung gian của job ${jobId} không còn: đánh dấu đã dọn cho run ${ids.join(", ")}`);
            changed = true;
          }
        }
      }
      const bytes = await sizeOf(dir);
      if (rows.some((r) => Number(r.storage_bytes ?? -1) !== bytes)) {
        await this.db.sql`update runs set storage_bytes = ${bytes} where job_id = ${jobId}`;
      }
    }
    if (changed) for (const id of ids) await this.pipeline.notifyRunChanged(id);
    return changed;
  }

  /** Đối chiếu mọi job còn file (cho tác vụ định kỳ). */
  async syncAllJobFiles(): Promise<{ jobs: number; changed: number }> {
    const jobs = await this.db.sql<{ job_id: string }[]>`
      select distinct job_id from runs where job_id is not null and files_deleted_at is null`;
    let changed = 0;
    for (const { job_id } of jobs) {
      try {
        if (await this.syncJobFiles(job_id, true)) changed++;
      } catch (err) {
        this.logger.warn(`Không đối chiếu được job ${job_id}: ${(err as Error).message}`);
      }
    }
    return { jobs: jobs.length, changed };
  }

  /** Log đầy đủ của một bước (file trong <job>/logs). */
  async stepLog(id: number, key: string, owner: number | null): Promise<string> {
    if (!isStepKey(key)) throw new NotFoundException("Không có bước này");
    const run = await this.mustGet(id, owner);
    const dir = path.join(this.jobDir(run.jobId), "logs");
    const names = await readdir(dir).catch(() => [] as string[]);
    const name = names.find((n) => n.startsWith(`${id}-`) && n.endsWith(`-${key}.log`));
    if (!name) throw new NotFoundException("Bước này chưa có log");
    return readFile(path.join(dir, name), "utf8");
  }

  /** Đường dẫn tuyệt đối của một file trong output/final (video hoặc stats.txt) của run. */
  async finalFile(id: number, name: string, owner: number | null): Promise<string> {
    const run = await this.mustGet(id, owner);
    if (run.billing?.filesDeletedAt) throw new GoneException("Video đã hết hạn lưu và bị xoá");
    const ok = name === REPORT_FILE_NAME || /^[A-Za-z0-9_.-]{1,200}\.mp4$/i.test(name);
    if (!ok || name.startsWith(".")) throw new BadRequestException("Tên file không hợp lệ");
    const finalDir = path.join(this.jobDir(run.jobId), "output", "final");
    const file = path.join(finalDir, name);
    if (path.dirname(file) !== finalDir) throw new BadRequestException("Tên file không hợp lệ");
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) {
      // file mất ngoài app: đối chiếu lại để lần sau trang hiện đúng "đã xoá"
      await this.syncJobFiles(run.jobId, true);
      if ((await stat(finalDir).catch(() => null)) === null) throw new GoneException("Video của run này đã bị xoá");
      throw new NotFoundException(`Không tìm thấy ${name}`);
    }
    return file;
  }

  private checkParams(input: unknown, dev: boolean): ParamValues {
    const { values, issues } = validateParams(input, this.defaults(), { dev });
    if (issues.length) throw new BadRequestException({ message: "Tham số không hợp lệ", issues });
    return values;
  }

  private jobDir(jobId: string): string {
    if (!/^[A-Za-z0-9_-]+$/.test(jobId)) throw new BadRequestException("Job id không hợp lệ");
    return path.join(this.config.jobsRoot, jobId);
  }

  /** Run theo id; `owner` = id người dùng (chỉ thấy run của mình), null = admin (thấy mọi run). */
  private async mustGet(id: number, owner: number | null): Promise<RunDetailDto> {
    const run = Number.isSafeInteger(id) && id > 0 ? await this.repo.get(id) : null;
    if (!run || (owner !== null && run.userId !== owner)) throw new NotFoundException(`Không tìm thấy run ${id}`);
    return run;
  }

  /** Người dùng có quyền xem run này không (cho SSE). */
  async canSee(id: number, owner: number): Promise<boolean> {
    return (await this.repo.ownerOf(id)) === owner;
  }

  /**
   * Admin / hết hạn lưu: xoá toàn bộ file của thư mục job nhưng giữ bản ghi run (lịch sử, giao dịch).
   */
  async deleteFiles(id: number): Promise<DeleteResultDto> {
    const run = await this.mustGet(id, null);
    const ids = await this.repo.idsByJobId(run.jobId);
    if (await this.pipeline.anyActive(ids)) throw new ConflictException("Có run đang chạy trên thư mục này");
    const dir = this.jobDir(run.jobId);
    const freedBytes = await sizeOf(dir);
    await rm(dir, { recursive: true, force: true });
    await this.db.sql`update runs set files_deleted_at = now(), storage_bytes = 0 where job_id = ${run.jobId}`;
    for (const other of ids) await this.pipeline.notifyRunChanged(other);
    return { files: "all", freedBytes };
  }
}

/** video_2 trước video_10. */
function naturalOrder(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true });
}

/** Lỗi HTTP kèm mã (`code`) để giao diện hiện đúng thông báo. */
function coded(status: number, code: string, message: string, extra: Record<string, unknown> = {}): HttpException {
  return new HttpException({ statusCode: status, code, message, ...extra }, status as HttpStatus);
}

/** Giọng đọc của từng video theo temp/<mã video>/tts.json (gemini_tts.py); rỗng khi file thành phần đã bị dọn. */
async function ttsVoices(jobDir: string): Promise<Map<number, string>> {
  const voices = new Map<number, string>();
  const temp = path.join(jobDir, "temp");
  for (const folder of await readdir(temp).catch(() => [] as string[])) {
    const raw = await readFile(path.join(temp, folder, "tts.json"), "utf8").catch(() => null);
    if (!raw) continue;
    try {
      const data = JSON.parse(raw.replace(/^\uFEFF/, "")) as { videos?: { video_index?: unknown; voice?: unknown }[] };
      for (const v of data.videos ?? []) {
        if (typeof v.video_index === "number" && typeof v.voice === "string" && v.voice) voices.set(v.video_index, v.voice);
      }
    } catch {
      /* file hỏng: bỏ qua */
    }
  }
  return voices;
}
