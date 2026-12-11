import { appendFile, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import { Subject } from "rxjs";
import {
  PROFILE_SECRETS,
  REPORT_FILE_NAME,
  RETRY_LIMITS,
  STEP_SECRETS,
  STEPS,
  isAiOutputError,
  isGeminiStep,
  secretLabel,
  type ParamValues,
  type ProfileSecretKey,
  type RunContext,
  type RunEvent,
  type RunResult,
  type RunStepDto,
  type RunSummaryDto,
  type StepKey,
  type StepProgress,
  type ErrorParams,
} from "@media/shared";
import { ApifyError, ApifyService } from "../apify/apify.service.js";
import { BillingService } from "../billing/billing.service.js";
import { StorageService } from "../billing/storage.service.js";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { AcmeKeysService, type KeyLease } from "../profiles/acme-keys.service.js";
import { ProfilesService, type ProfileSecrets } from "../profiles/profiles.service.js";
import { RunsRepository, type StepPatch } from "../runs/runs.repository.js";
import { runProcess } from "./process-runner.js";
import { jobPaths, paramEnv, scriptCommand } from "./step-commands.js";

/** Ghi tiến độ / dòng log mới nhất vào DB tối đa mỗi chừng này (DB ở xa, mỗi lệnh ~vài trăm ms). */
const PERSIST_EVERY_MS = 2000;

interface StepOutcome {
  ok: boolean;
  cancelled?: boolean;
  patch: StepPatch;
  context?: RunContext;
}

/**
 * Chạy các run theo hàng đợi (mặc định một run một lúc), từng bước theo thứ tự trong STEPS.
 * Trạng thái được lưu vào DB (lịch sử) và đẩy realtime qua `events$` (SSE).
 */
@Injectable()
export class PipelineService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(PipelineService.name);
  private readonly queue: number[] = [];
  private readonly active = new Map<number, AbortController>();
  /** Mọi sự kiện của mọi run; controller lọc theo id. */
  readonly events$ = new Subject<{ runId: number; event: RunEvent }>();
  private shuttingDown = false;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly runs: RunsRepository,
    private readonly apify: ApifyService,
    private readonly profiles: ProfilesService,
    private readonly acmeKeys: AcmeKeysService,
    private readonly billing: BillingService,
    private readonly storage: StorageService,
  ) {}

  /** Run còn "queued"/"running" từ lần chạy server trước: process đã mất, đánh dấu bị gián đoạn. */
  async onApplicationBootstrap(): Promise<void> {
    const stale = await this.runs.listByStatus(["queued", "running"]);
    for (const { id } of stale) {
      for (const step of await this.runs.getStepRows(id)) {
        if (step.status === "running") {
          await this.runs.updateStep(id, step.step_key, {
            status: "failed",
            errorCode: "E_INTERRUPTED",
            errorMessage: "Server khởi động lại khi bước này đang chạy",
          });
        }
      }
      await this.runs.skipPendingSteps(id);
      await this.runs.updateRun(id, {
        status: "interrupted",
        errorCode: "E_INTERRUPTED",
        errorMessage: "Server khởi động lại khi run chưa xong",
        finishedAt: new Date(),
      });
      await this.finalize(id);
    }
    if (stale.length) this.logger.warn(`Đánh dấu ${stale.length} run bị gián đoạn: ${stale.map((r) => r.id).join(", ")}`);
  }

  onModuleDestroy(): void {
    this.shuttingDown = true;
    for (const controller of this.active.values()) controller.abort();
  }

  enqueue(runId: number): void {
    this.queue.push(runId);
    this.pump();
  }

  isActive(runId: number): boolean {
    return this.active.has(runId) || this.queue.includes(runId);
  }

  /** Huỷ run đang chờ hoặc đang chạy. Trả về false nếu run không còn hoạt động. */
  async cancel(runId: number): Promise<boolean> {
    const index = this.queue.indexOf(runId);
    if (index >= 0) {
      this.queue.splice(index, 1);
      await this.runs.skipPendingSteps(runId);
      await this.runs.updateRun(runId, { status: "cancelled", finishedAt: new Date() });
      await this.finalize(runId);
      await this.emitRun(runId);
      return true;
    }
    const controller = this.active.get(runId);
    if (!controller) return false;
    controller.abort();
    return true;
  }

  private pump(): void {
    while (!this.shuttingDown && this.active.size < this.config.concurrency && this.queue.length) {
      const runId = this.queue.shift()!;
      const controller = new AbortController();
      this.active.set(runId, controller);
      void this.execute(runId, controller.signal)
        .catch((err) => this.logger.error(`Run ${runId} lỗi ngoài dự kiến: ${(err as Error).stack ?? err}`))
        .finally(() => {
          this.active.delete(runId);
          this.pump();
        });
    }
  }

  private async execute(runId: number, signal: AbortSignal): Promise<void> {
    const row = await this.runs.getRow(runId);
    if (!row) return;
    const jobId = row.job_id ?? `run-${runId}`;
    let context: RunContext = row.context ?? {};
    const params = row.params;
    // đọc token một lần lúc bắt đầu: sửa / xoá profile giữa chừng không ảnh hưởng run đang chạy
    const profile = await this.profiles.secretsFor(row.profile_id ? Number(row.profile_id) : null);
    const startedAt = new Date();
    await this.runs.updateRun(runId, { status: "running", startedAt });
    await this.emitRun(runId);

    const logsDir = path.join(this.config.jobsRoot, jobId, "logs");
    await mkdir(logsDir, { recursive: true });

    const steps = await this.runs.getStepRows(runId);
    // Chạy tiếp sau một run lỗi: các bước Gemini mang theo kết quả lần trước (--continue, post_process/continuation.py).
    // Số lần các bước Gemini đã chạy trong chuỗi trước run này: để app tự chạy lại không vượt RETRY_LIMITS (retry.ts).
    const parent = row.resumed_from ? await this.runs.getRow(Number(row.resumed_from)) : null;
    const continuing = !!parent && parent.status !== "success";
    const chain = await this.runs.chain(runId);
    const prior = await this.runs.geminiStepRuns(chain.ids.filter((id) => id !== runId));
    // key của Acme đang mượn trong run này (mỗi loại một key) và các key đã lỗi trong run
    const leases = new Map<ProfileSecretKey, KeyLease>();
    const tried = new Map<ProfileSecretKey, number[]>();
    let failed: { step: StepKey; code: string | null; params: ErrorParams | null; message: string | null } | null = null;
    let cancelled = false;

    for (const step of steps) {
      if (step.status !== "pending") continue;
      if (signal.aborted) {
        cancelled = true;
        break;
      }
      const key = step.step_key;
      const stepStart = new Date();
      await this.runs.updateStep(runId, key, { status: "running", startedAt: stepStart });
      await this.runs.updateRun(runId, { currentStep: key });
      await this.emitStep(runId, key);
      await this.emitRun(runId);

      const logFile = path.join(logsDir, `${runId}-${String(step.step_order + 1).padStart(2, "0")}-${key}.log`);
      let outcome!: StepOutcome;
      // Bước Gemini: mỗi lần chạy gọi Gemini một lần. AI trả lời sai và công tắc AI_AUTO_RETRY bật thì chạy lại ngay,
      // mang theo kết quả lần trước, tới khi đạt hoặc hết lượt của chuỗi (retry.ts).
      const gemini = isGeminiStep(key);
      // "Tiếp tục với các video đạt": bước này chỉ giữ video đạt của lần trước (--salvage), không gọi Gemini, không tính lượt
      const salvaging = gemini && key === row.salvage_step;
      let attempts = 1;
      let resume = continuing;
      for (;;) {
        // Key của Acme: lỗi do key (hỏng / hết hạn mức) thì đổi sang key khác trong kho rồi chạy lại bước này
        for (;;) {
          const effective = profile?.pool ? await this.withAcmeKeys(profile, key, leases, tried, logFile) : profile;
          const mode = salvaging ? "salvage" : resume ? "continue" : "fresh";
          outcome = await this.runStep(runId, key, { jobId, context, params, profile: effective, logFile, signal, mode });
          if (outcome.ok || outcome.cancelled || !profile?.pool || signal.aborted) break;
          const needed = STEP_SECRETS[key];
          const lease = needed ? leases.get(needed) : undefined;
          if (!needed || !lease) break;
          if (!(await this.acmeKeys.reportFailure(lease.id, outcome.patch.errorCode ?? null, outcome.patch.errorMessage ?? null))) break;
          leases.delete(needed);
          tried.set(needed, [...(tried.get(needed) ?? []), lease.id]);
          const line = `[keys] Key Acme #${lease.id} ${lease.hint} lỗi ${outcome.patch.errorCode}: đổi key khác và chạy lại bước này`;
          await appendFile(logFile, `${line}
`);
          this.events$.next({ runId, event: { type: "log", step: key, line, stream: "stderr" } });
        }
        if (!gemini || salvaging || outcome.ok || outcome.cancelled || signal.aborted) break;
        if (params.AI_AUTO_RETRY === false || !isAiOutputError(outcome.patch.errorCode)) break;
        const used = (prior[key] ?? 0) + attempts;
        if (used >= RETRY_LIMITS.maxStepRuns) break;
        attempts += 1;
        resume = true;
        const line = `[retry] ${outcome.patch.errorCode}: AI trả lời chưa đạt, tự chạy lại bước này ` +
          `(lần ${used + 1}/${RETRY_LIMITS.maxStepRuns}), mang theo kết quả lần trước`;
        await appendFile(logFile, `${line}
`);
        this.events$.next({ runId, event: { type: "log", step: key, line, stream: "stderr" } });
        await this.runs.updateStep(runId, key, { attempts, progress: null, lastLog: line });
        await this.emitStep(runId, key);
      }
      const finishedAt = new Date();
      await this.runs.updateStep(runId, key, {
        ...outcome.patch,
        attempts: salvaging ? 0 : gemini ? attempts : null,
        status: outcome.ok ? "success" : outcome.cancelled ? "cancelled" : "failed",
        finishedAt,
        durationMs: finishedAt.getTime() - stepStart.getTime(),
      });
      await this.emitStep(runId, key);

      if (outcome.context) {
        context = outcome.context;
        await this.runs.updateRun(runId, { context, title: context.title ?? null });
      }
      if (!outcome.ok) {
        cancelled = !!outcome.cancelled;
        if (!cancelled) {
          failed = {
            step: key,
            code: outcome.patch.errorCode ?? null,
            params: outcome.patch.errorParams ?? null,
            message: outcome.patch.errorMessage ?? null,
          };
        }
        break;
      }
    }

    const finishedAt = new Date();
    const base = { finishedAt, durationMs: finishedAt.getTime() - startedAt.getTime(), currentStep: null };
    if (failed || cancelled) {
      await this.runs.skipPendingSteps(runId);
      await this.runs.updateRun(runId, failed
        ? { ...base, status: "failed", failedStep: failed.step, errorCode: failed.code, errorParams: failed.params, errorMessage: failed.message }
        : { ...base, status: "cancelled", errorMessage: "Đã huỷ" });
      // các bước "skipped" cần đẩy lại cho giao diện
      for (const s of await this.runs.getStepRows(runId)) if (s.status === "skipped") await this.emitStep(runId, s.step_key);
    } else {
      const result = await this.collectResult(jobId);
      await this.runs.updateRun(runId, { ...base, status: "success", result });
    }
    await this.finalize(runId, jobId);
    await this.emitRun(runId);
    this.logger.log(`Run ${runId}: ${failed ? `lỗi ở ${failed.step} (${failed.code ?? "?"})` : cancelled ? "đã huỷ" : "xong"}`);
  }

  private async runStep(
    runId: number,
    key: StepKey,
    ctx: {
      jobId: string;
      context: RunContext;
      params: ParamValues;
      profile: ProfileSecrets | null;
      logFile: string;
      signal: AbortSignal;
      /** Bước Gemini: làm mới, mang theo kết quả lần trước (--continue), hay chỉ giữ video đạt (--salvage). */
      mode: "fresh" | "continue" | "salvage";
    },
  ): Promise<StepOutcome> {
    const paths = jobPaths(this.config.jobsRoot, ctx.jobId, ctx.context.awemeId);
    const live = new LiveStep((patch) => this.runs.updateStep(runId, key, patch));
    const onLine = (line: string, stream: "stdout" | "stderr") => {
      live.set({ lastLog: line });
      this.events$.next({ runId, event: { type: "log", step: key, line, stream } });
    };
    const onProgress = (progress: StepProgress) => {
      live.set({ progress });
      void this.emitStepLive(runId, key, progress);
    };

    const needed = STEP_SECRETS[key];
    const secret = needed ? ctx.profile?.values[needed] : undefined;
    if (needed && !secret) {
      const message = !ctx.profile
        ? "Run này không gắn với profile nào: hãy chạy lại"
        : ctx.profile.pool
          ? `Key của Acme (${secretLabel(needed)}) đều đang hỏng hoặc hết hạn mức: hãy thử lại sau hoặc dùng key của bạn`
          : ctx.profile.unreadable.includes(needed)
          ? `Không giải mã được ${secretLabel(needed)} (APP_SECRET đã đổi?): nhập lại key ở trang Profile rồi chạy tiếp`
          : `Profile chưa có ${secretLabel(needed)}: thêm key ở trang Profile rồi chạy tiếp`;
      const code = ctx.profile?.pool ? "E_ACME_KEYS" : "E_AUTH";
      await appendFile(ctx.logFile, `[${key}] ${code}: ${message}
`);
      return { ok: false, patch: { errorCode: code, errorParams: { secret: needed }, errorMessage: message } };
    }

    try {
      if (key === "fetch_info") {
        const row = await this.runs.getRow(runId);
        const log = (line: string) => {
          onLine(line, "stderr");
          void appendFile(ctx.logFile, `${line}\n`);
        };
        try {
          const context = await this.apify.fetchVideoInfo(row!.source_url, secret!, ctx.signal, log);
          return { ok: true, context, patch: { stdout: `awemeId:${context.awemeId}` } };
        } catch (err) {
          if (ctx.signal.aborted) return { ok: false, cancelled: true, patch: { errorMessage: "Đã huỷ" } };
          const code = err instanceof ApifyError ? err.code : "E_UNEXPECTED";
          log(`[fetch_info] ${code}: ${(err as Error).message}`);
          return { ok: false, patch: { errorCode: code, errorMessage: (err as Error).message } };
        }
      }

      const command = scriptCommand(key, paths, ctx.context, ctx.params);
      const args = ["-m", `post_process.${command.script}`, ...command.args, ...(!isGeminiStep(key) || ctx.mode === "fresh" ? [] : [`--${ctx.mode}`])];
      const result = await runProcess({
        command: this.config.pythonBin,
        args,
        cwd: this.config.postProcessRoot,
        env: {
          ...process.env,
          ...paramEnv(ctx.params),
          // key lấy từ profile, không lấy từ .env
          ...profileEnv(ctx.profile),
          // một lần gọi Gemini cho mỗi lần chạy bước (mỗi video), app lo việc chạy lại (retry.ts)
          GEMINI_ANSWER_ATTEMPTS: "1",
          PYTHONPATH: this.config.postProcessRoot,
          PYTHONUNBUFFERED: "1",
          PYTHONIOENCODING: "utf-8",
        },
        logFile: ctx.logFile,
        signal: ctx.signal,
        onLine,
        onProgress,
      });
      const ok = result.exitCode === 0 && !result.cancelled;
      return {
        ok,
        cancelled: result.cancelled,
        patch: {
          exitCode: result.exitCode,
          stdout: result.stdout || null,
          errorCode: ok ? null : result.cancelled ? null : (result.errorCode ?? "E_FAILED"),
          // số video đạt (salvage:) đi kèm lỗi: giao diện cho chọn "tiếp tục với các video đạt"
          errorParams: ok || result.cancelled ? null : result.salvage ? { ...result.errorParams, ...result.salvage } : result.errorParams,
          errorMessage: ok ? null : result.cancelled ? "Đã huỷ" : result.errorMessage,
          ...live.flushValues(),
        },
      };
    } catch (err) {
      return { ok: false, patch: { errorCode: "E_INPUT", errorMessage: (err as Error).message } };
    } finally {
      await live.stop();
    }
  }

  /** Profile Acme kèm key mượn từ kho cho bước này (mượn mới nếu loại key đó chưa có trong run). */
  private async withAcmeKeys(
    profile: ProfileSecrets,
    step: StepKey,
    leases: Map<ProfileSecretKey, KeyLease>,
    tried: Map<ProfileSecretKey, number[]>,
    logFile: string,
  ): Promise<ProfileSecrets> {
    const needed = STEP_SECRETS[step];
    if (needed && !leases.has(needed)) {
      const lease = await this.acmeKeys.lease(needed, tried.get(needed) ?? []);
      if (lease) {
        leases.set(needed, lease);
        await appendFile(logFile, `[keys] Dùng key Acme #${lease.id} ${lease.hint} (${secretLabel(needed)})
`);
      }
    }
    const values: ProfileSecrets["values"] = {};
    for (const [kind, lease] of leases) values[kind] = lease.value;
    return { ...profile, values, unreadable: [] };
  }

  private async collectResult(jobId: string): Promise<RunResult> {
    const finalDir = jobPaths(this.config.jobsRoot, jobId).final;
    const names = await readdir(finalDir).catch(() => [] as string[]);
    return {
      videos: names.filter((n) => n.toLowerCase().endsWith(".mp4")).sort(),
      report: names.includes(REPORT_FILE_NAME) ? REPORT_FILE_NAME : null,
    };
  }

  /** Run vừa kết thúc: tính phí (hoặc nhả credit giữ chỗ) và đo lại dung lượng thư mục job. */
  private async finalize(runId: number, jobId?: string): Promise<void> {
    try {
      await this.billing.settleRun(runId);
    } catch (err) {
      this.logger.error(`Run ${runId}: lỗi khi tính phí: ${(err as Error).stack ?? err}`);
    }
    try {
      const job = jobId ?? (await this.runs.getRow(runId))?.job_id;
      if (job) await this.storage.refreshJob(job);
    } catch (err) {
      this.logger.warn(`Run ${runId}: không đo được dung lượng: ${(err as Error).message}`);
    }
  }

  /** Đẩy trạng thái mới của run cho giao diện (sau khi đổi ngoài pipeline, ví dụ dọn dữ liệu). */
  notifyRunChanged(runId: number): Promise<void> {
    return this.emitRun(runId);
  }

  private async emitRun(runId: number): Promise<void> {
    const run: RunSummaryDto | null = await this.runs.getSummary(runId);
    if (run) this.events$.next({ runId, event: { type: "run", run } });
  }

  private async emitStep(runId: number, key: StepKey): Promise<void> {
    this.lastStep.delete(`${runId}:${key}`);
    const step = await this.runs.getStep(runId, key);
    if (step) this.events$.next({ runId, event: { type: "step", step } });
  }

  /** Tiến độ trong bước: đẩy ngay cho giao diện, không đợi DB. */
  private readonly lastStep = new Map<string, RunStepDto>();
  private async emitStepLive(runId: number, key: StepKey, progress: StepProgress): Promise<void> {
    const cacheKey = `${runId}:${key}`;
    let step = this.lastStep.get(cacheKey);
    if (!step || step.status !== "running") {
      step = (await this.runs.getStep(runId, key)) ?? undefined;
      if (!step) return;
      this.lastStep.set(cacheKey, step);
    }
    step = { ...step, progress };
    this.lastStep.set(cacheKey, step);
    this.events$.next({ runId, event: { type: "step", step } });
  }
}

/** Gom các cập nhật liên tục (tiến độ, dòng log cuối) và ghi DB theo nhịp PERSIST_EVERY_MS. */
class LiveStep {
  private pending: StepPatch = {};
  private latest: StepPatch = {};
  private timer: NodeJS.Timeout | null = null;
  private writing: Promise<void> = Promise.resolve();

  constructor(private readonly write: (patch: StepPatch) => Promise<void>) {}

  set(patch: StepPatch): void {
    Object.assign(this.pending, patch);
    Object.assign(this.latest, patch);
    this.timer ??= setTimeout(() => this.flush(), PERSIST_EVERY_MS);
  }

  /** Giá trị mới nhất, để gộp vào lần ghi cuối của bước. */
  flushValues(): StepPatch {
    return { ...this.latest };
  }

  private flush(): void {
    this.timer = null;
    const patch = this.pending;
    this.pending = {};
    if (!Object.keys(patch).length) return;
    this.writing = this.writing.then(() => this.write(patch)).catch(() => undefined);
  }

  async stop(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.pending = {};
    await this.writing;
  }
}

export const STEP_COUNT = STEPS.length;

/** Biến môi trường cho script từ key của profile (GEMINI_API_KEY...). Key trống = "" để không lấy nhầm từ .env. */
function profileEnv(profile: ProfileSecrets | null): Record<string, string> {
  const env: Record<string, string> = {};
  for (const def of PROFILE_SECRETS) if (def.env) env[def.env] = profile?.values[def.key] ?? "";
  return env;
}
