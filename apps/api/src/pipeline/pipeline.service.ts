import { appendFile, mkdir, readdir, readFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import path from "node:path";
import { Inject, Injectable, Logger, type BeforeApplicationShutdown, type OnApplicationBootstrap } from "@nestjs/common";
import type { ReservedSql } from "postgres";
import { Subject } from "rxjs";
import {
  PROFILE_SECRETS,
  REPORT_FILE_NAME,
  RETRY_LIMITS,
  SLOT_RESOURCES,
  STEP_SECRETS,
  STEPS,
  isAiOutputError,
  stepResource,
  isCacheableStep,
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
  type KeyMode,
  type QueueRunDto,
  type QueueTaskDto,
  type RunQueueDto,
  type SlotPoolDto,
  type SlotResource,
} from "@media/shared";
import { ApifyError, ApifyService } from "../apify/apify.service.js";
import { BillingService } from "../billing/billing.service.js";
import { StorageService } from "../billing/storage.service.js";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { SettingsService } from "../billing/settings.service.js";
import { GeminiUsageService } from "../billing/gemini-usage.service.js";
import { DbService } from "../db/db.service.js";
import { AlertsService } from "../system/alerts.service.js";
import { AcmeKeysService, type KeyLease } from "../profiles/acme-keys.service.js";
import { ProfilesService, type ProfileSecrets } from "../profiles/profiles.service.js";
import { RunsRepository, type StepPatch } from "../runs/runs.repository.js";
import { FairSlots, type SlotTask } from "./fair-slots.js";
import { runProcess, type GeminiUsageLine } from "./process-runner.js";
import { VideoLibraryService } from "../videos/library.service.js";
import { StepCacheService } from "../videos/step-cache.service.js";
import { jobPaths, paramEnv, scriptCommand } from "./step-commands.js";
import { reportDurations } from "../runs/final-report.js";

/** Ghi tiến độ / dòng log mới nhất vào DB tối đa mỗi chừng này (DB ở xa, mỗi lệnh ~vài trăm ms). */
const PERSIST_EVERY_MS = 2000;
/**
 * Khoá advisory của Postgres: chỉ một server giữ hàng đợi (chạy run) một lúc. Khoá gồm hai số: số cố định này và
 * hashtext(schema), nên mỗi schema (media, media_local, perf, schema test...) có hàng đợi riêng trên cùng một database.
 */
const QUEUE_LOCK_KEY = 72_610_001;
/** Nhịp xem hàng đợi trong DB (run mới tạo thì được gọi ngay, nhịp này chỉ là dự phòng). */
const POLL_MS = 5000;
/** Server chưa giữ được hàng đợi (server cũ còn chạy lúc deploy): thử lại sau chừng này. */
const LEAD_RETRY_MS = 15_000;
/** Lúc tắt server: đợi các run đang chạy dừng và lưu trạng thái tối đa chừng này. */
const SHUTDOWN_WAIT_MS = 20_000;
/** Mã lỗi do hệ thống (không phải do link, key hay câu trả lời của AI): gửi cảnh báo cho admin. */
const SYSTEM_ERROR_CODES = new Set(["E_UNEXPECTED", "E_FAILED", "E_INPUT", "E_ACME_KEYS", "E_INTERRUPTED", "E_DISK", "E_OOM"]);

interface StepOutcome {
  ok: boolean;
  cancelled?: boolean;
  patch: StepPatch;
  context?: RunContext;
  /** Lấy kết quả có sẵn trong kho, không chạy bước. */
  fromCache?: boolean;
}

/**
 * Hàng đợi chạy run, từng bước theo thứ tự trong STEPS. Trạng thái lưu vào DB và đẩy realtime qua `events$` (SSE).
 *
 * Xếp lịch theo task (bước), không theo run: run được nhận chạy (tối đa PIPELINE_MAX_RUNS cùng lúc), nhưng mỗi bước
 * phải xin suất tài nguyên của nó (stepResource) trước khi chạy và trả ngay khi xong:
 * - bước CPU (ffmpeg / OpenCV) dùng suất CPU, số suất = "số task CPU cùng lúc" (pipelineConcurrency);
 * - bước chờ mạng (Gemini, Apify, tải video) dùng suất riêng của dịch vụ (GEMINI_CONCURRENCY…), không chiếm CPU.
 * Suất cấp theo thứ tự công bằng giữa người dùng (fair-slots.ts). Một run đang chờ Gemini không giữ suất CPU nào.
 *
 * Hàng đợi nằm trong DB (runs.status = queued), không nằm trong bộ nhớ: server khởi động lại không mất run nào.
 * - Chỉ một server chạy run một lúc: server nào giữ được khoá advisory QUEUE_LOCK_KEY thì chạy (server khác chỉ
 *   phục vụ API, run mới vẫn vào hàng đợi trong DB).
 * - Chọn run tiếp theo công bằng: ưu tiên tài khoản đang có ít run chạy nhất, rồi tới run tạo sớm nhất.
 * - Số task CPU cùng lúc: admin đổi được lúc đang chạy (app_settings pipelineConcurrency), 0 = tạm dừng.
 * - Tắt server bình thường (deploy): run đang chạy dừng bước hiện tại và quay về hàng đợi, khởi động lên chạy tiếp
 *   từ chính bước đó. Server chết đột ngột: lúc khởi động, run "running" mồ côi cũng được chạy tiếp từ bước dở,
 *   tối đa PIPELINE_MAX_AUTO_RESUME lần (phòng run làm sập server lặp lại), quá thì đánh dấu gián đoạn.
 */
@Injectable()
export class PipelineService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(PipelineService.name);
  private readonly active = new Map<number, { controller: AbortController; userId: number | null; done: Promise<void> }>();
  /** Mọi sự kiện của mọi run; controller lọc theo id. */
  readonly events$ = new Subject<{ runId: number; event: RunEvent }>();
  private shuttingDown = false;
  /** Kết nối giữ khoá hàng đợi (null: server này chưa / không giữ hàng đợi). */
  private lockConn: ReservedSql | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private leadTimer: NodeJS.Timeout | null = null;
  private pumping = false;
  private pumpAgain = false;
  /** Số task CPU cùng lúc đang áp dụng (đọc lại từ app_settings mỗi lần xem hàng đợi). */
  private concurrencyNow: number;
  /** Suất tài nguyên cho các bước: CPU và các dịch vụ chờ mạng. */
  readonly pools: Record<SlotResource, FairSlots>;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
    private readonly runs: RunsRepository,
    private readonly apify: ApifyService,
    private readonly profiles: ProfilesService,
    private readonly acmeKeys: AcmeKeysService,
    private readonly billing: BillingService,
    private readonly storage: StorageService,
    private readonly settings: SettingsService,
    private readonly alerts: AlertsService,
    private readonly library: VideoLibraryService,
    private readonly stepCache: StepCacheService,
    private readonly geminiUsage: GeminiUsageService,
  ) {
    this.concurrencyNow = config.concurrency;
    this.pools = {
      cpu: new FairSlots(config.concurrency),
      gemini: new FairSlots(config.slotLimits.gemini),
      apify: new FairSlots(config.slotLimits.apify),
      download: new FairSlots(config.slotLimits.download),
    };
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.config.pipelineWorker) {
      this.logger.warn("PIPELINE_WORKER=0: server này không chạy run, run mới chỉ vào hàng đợi trong DB");
      return;
    }
    if (!(await this.tryLead())) {
      this.logger.warn("Một server khác đang giữ hàng đợi: server này chỉ phục vụ API, sẽ thử giữ lại hàng đợi định kỳ");
      this.leadTimer = setInterval(() => {
        void this.tryLead().then((ok) => {
          if (ok && this.leadTimer) {
            clearInterval(this.leadTimer);
            this.leadTimer = null;
          }
        });
      }, LEAD_RETRY_MS);
    }
  }

  /** Server này đang giữ hàng đợi (chạy run). */
  get leader(): boolean {
    return !!this.lockConn;
  }

  private async tryLead(): Promise<boolean> {
    if (this.lockConn || this.shuttingDown) return !!this.lockConn;
    let conn: ReservedSql | null = null;
    try {
      conn = await this.db.sql.reserve();
      const [row] = await conn<{ ok: boolean }[]>`select pg_try_advisory_lock(${QUEUE_LOCK_KEY}::int, hashtext(${this.config.db.schema})) as ok`;
      if (!row?.ok) {
        conn.release();
        return false;
      }
    } catch (err) {
      conn?.release();
      this.logger.warn(`Không giữ được hàng đợi: ${(err as Error).message}`);
      return false;
    }
    this.lockConn = conn;
    this.logger.log("Server này giữ hàng đợi xử lý");
    await this.recover();
    this.pollTimer = setInterval(() => void this.tick(), POLL_MS);
    void this.pump();
    return true;
  }

  /** Nhịp định kỳ: giữ kết nối khoá còn sống (mất kết nối = mất khoá) rồi xem hàng đợi. */
  private async tick(): Promise<void> {
    if (!this.lockConn) return;
    try {
      await this.lockConn`select 1`;
    } catch (err) {
      // mất kết nối giữ khoá: server khác có thể đã giữ hàng đợi; không nhận run mới nữa, thử giữ lại sau
      void this.alerts.record("error", "pipeline.lock_lost", `Mất kết nối giữ hàng đợi: ${(err as Error).message}`, {}, { fingerprint: "pipeline.lock_lost" });
      this.lockConn = null;
      if (this.pollTimer) clearInterval(this.pollTimer);
      this.pollTimer = null;
      this.leadTimer ??= setInterval(() => {
        void this.tryLead().then((ok) => {
          if (ok && this.leadTimer) {
            clearInterval(this.leadTimer);
            this.leadTimer = null;
          }
        });
      }, LEAD_RETRY_MS);
      return;
    }
    await this.pump();
  }

  /**
   * Lúc vừa giữ hàng đợi: run "running" là mồ côi (server trước chết khi đang chạy, khoá đã nhả).
   * Đưa bước đang dở về "chờ" để chạy tiếp từ đó; quá số lần tự chạy tiếp thì đánh dấu gián đoạn như trước.
   * Run "queued" không cần làm gì: vẫn nằm trong hàng đợi.
   */
  private async recover(): Promise<void> {
    // Run vẫn đang chạy trên chính server này (mất khoá rồi giữ lại được) không phải mồ côi: để nguyên.
    const here = [...this.active.keys()];
    // suất tài nguyên nằm trong bộ nhớ: dấu "đang chờ suất" của run không chạy ở đây là dấu cũ do server sập
    await this.db.sql`update run_steps set waiting_for = null where waiting_for is not null and not (run_id = any(${here}::bigint[]))`;
    const orphans = await this.db.sql<{ id: string; restarts: number; user_id: string | null }[]>`
      select id, restarts, user_id from runs where status = 'running' order by id`;
    const resumed: number[] = [];
    const interrupted: number[] = [];
    for (const row of orphans) {
      const id = Number(row.id);
      if (this.active.has(id)) continue;
      if (row.restarts >= this.config.maxAutoResume) {
        await this.markInterrupted(id);
        interrupted.push(id);
        continue;
      }
      await this.resetUnfinishedSteps(id);
      await this.db.sql`update runs set status = 'queued', restarts = restarts + 1, current_step = null where id = ${id}`;
      await this.emitRun(id);
      resumed.push(id);
    }
    const queued = await this.db.sql<{ n: number }[]>`select count(*)::int as n from runs where status = 'queued'`;
    if (resumed.length) this.logger.warn(`Server khởi động lại giữa chừng: chạy tiếp ${resumed.length} run (${resumed.join(", ")})`);
    if (interrupted.length) {
      void this.alerts.record("error", "run.interrupted",
        `Run ${interrupted.join(", ")} làm server khởi động lại quá ${this.config.maxAutoResume} lần: đã dừng, người dùng cần chạy tiếp tay`,
        { runs: interrupted });
    }
    this.logger.log(`Hàng đợi: ${queued[0]?.n ?? 0} run đang chờ`);
  }

  /** Bước đang chạy / bị dừng giữa chừng về lại "chờ" (xoá kết quả dở của lần chạy bị cắt). */
  private async resetUnfinishedSteps(runId: number): Promise<void> {
    await this.db.sql`
      update run_steps set status = 'pending', started_at = null, finished_at = null, duration_ms = null,
        exit_code = null, error_code = null, error_params = null, error_message = null, progress = null,
        last_log = 'Server khởi động lại giữa chừng: bước này sẽ chạy lại'
      where run_id = ${runId} and status in ('running', 'cancelled')`;
    await this.db.sql`update run_steps set waiting_for = null where run_id = ${runId} and waiting_for is not null`;
  }

  private async markInterrupted(id: number): Promise<void> {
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
      errorMessage: "Server khởi động lại nhiều lần khi run chưa xong",
      finishedAt: new Date(),
    });
    await this.finalize(id);
    await this.emitRun(id);
  }

  /** Tắt server (deploy, docker stop): dừng các run đang chạy và đưa chúng về hàng đợi để chạy tiếp sau. */
  async beforeApplicationShutdown(): Promise<void> {
    this.shuttingDown = true;
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.leadTimer) clearInterval(this.leadTimer);
    const running = [...this.active.values()];
    for (const run of running) run.controller.abort(SHUTDOWN);
    if (running.length) {
      this.logger.warn(`Tắt server: đưa ${running.length} run đang chạy về hàng đợi`);
      await Promise.race([
        Promise.allSettled(running.map((r) => r.done)),
        new Promise((resolve) => setTimeout(resolve, SHUTDOWN_WAIT_MS)),
      ]);
    }
    if (this.lockConn) {
      await this.lockConn`select pg_advisory_unlock(${QUEUE_LOCK_KEY}::int, hashtext(${this.config.db.schema}))`.catch(() => undefined);
      this.lockConn.release();
      this.lockConn = null;
    }
  }

  /** Có run mới vào hàng đợi (hoặc vừa có chỗ trống): xem hàng đợi ngay thay vì đợi nhịp định kỳ. */
  enqueue(_runId?: number): void {
    void this.pump();
  }

  /** Run đang chạy trên server này. */
  isRunningHere(runId: number): boolean {
    return this.active.has(runId);
  }

  /** Có run nào trong danh sách còn chưa xong (đang chờ hoặc đang chạy). */
  async anyActive(ids: number[]): Promise<boolean> {
    if (!ids.length) return false;
    if (ids.some((id) => this.active.has(id))) return true;
    const [row] = await this.db.sql<{ n: number }[]>`
      select count(*)::int as n from runs where id = any(${ids}::bigint[]) and status in ('queued', 'running')`;
    return (row?.n ?? 0) > 0;
  }

  /** Huỷ run đang chờ hoặc đang chạy. Trả về false nếu run không còn hoạt động. */
  async cancel(runId: number): Promise<boolean> {
    const run = this.active.get(runId);
    if (run) {
      run.controller.abort();
      return true;
    }
    // run đang chờ: đổi trạng thái có điều kiện, server giữ hàng đợi sẽ không chọn nó nữa
    const [row] = await this.db.sql<{ id: string }[]>`
      update runs set status = 'cancelled', finished_at = now(), current_step = null
      where id = ${runId} and status = 'queued' returning id`;
    if (!row) return false;
    await this.runs.skipPendingSteps(runId);
    await this.runs.updateRun(runId, { status: "cancelled", finishedAt: new Date() });
    await this.finalize(runId);
    await this.emitRun(runId);
    return true;
  }

  /** Số run chạy cùng lúc đang áp dụng. */
  async concurrency(): Promise<number> {
    const s = await this.settings.get();
    return s.pipelineConcurrency ?? this.config.concurrency;
  }

  /** Số luồng ffmpeg cho mỗi run: đặt sẵn, hoặc chia đều số lõi cho số run chạy cùng lúc. */
  ffmpegThreads(): number {
    if (this.config.ffmpegThreads > 0) return this.config.ffmpegThreads;
    return Math.max(1, Math.floor(availableParallelism() / Math.max(1, this.concurrencyNow)));
  }

  /** Các run đang chạy và đang chờ (theo thứ tự sẽ được chạy), cho trang admin. */
  async snapshot(): Promise<{ running: QueueRunDto[]; queued: QueueRunDto[] }> {
    const rows = await this.db.sql<
      { id: string; user_id: string | null; status: "queued" | "running"; created_at: Date; started_at: Date | null; current_step: string | null; restarts: number }[]
    >`
      select r.id, r.user_id, r.status, r.created_at, r.started_at, r.current_step, r.restarts from runs r
      where r.status in ('queued', 'running')
      order by r.status = 'running' desc,
        (select count(*) from runs x where x.status = 'running' and x.user_id is not distinct from r.user_id), r.id`;
    const dto = (r: (typeof rows)[number]): QueueRunDto => ({
      id: Number(r.id),
      userId: r.user_id ? Number(r.user_id) : null,
      status: r.status,
      createdAt: r.created_at.toISOString(),
      startedAt: r.started_at?.toISOString() ?? null,
      currentStep: r.current_step,
      restarts: r.restarts,
    });
    return { running: rows.filter((r) => r.status === "running").map(dto), queued: rows.filter((r) => r.status === "queued").map(dto) };
  }

  /**
   * Run đang chờ ở đâu: chưa được nhận (vị trí trong hàng đợi run), hoặc bước hiện tại đang chờ suất tài nguyên
   * (vị trí trong hàng của CPU / Gemini…). null: không chờ gì (đang chạy hoặc đã xong).
   */
  async queuePosition(runId: number): Promise<RunQueueDto | null> {
    for (const resource of SLOT_RESOURCES) {
      const pool = this.pools[resource];
      const position = pool.position(runId);
      if (position !== null) {
        const step = pool.order().find((t) => t.runId === runId)!.step;
        return { kind: "step", step, resource, position };
      }
    }
    const { queued } = await this.snapshot();
    const index = queued.findIndex((r) => r.id === runId);
    return index < 0 ? null : { kind: "run", position: index + 1 };
  }

  /** Suất tài nguyên: task đang chạy và đang chờ (theo thứ tự sẽ được cấp), cho trang admin. */
  poolsSnapshot(): SlotPoolDto[] {
    const dto = (resource: SlotResource, t: SlotTask, position: number | null): QueueTaskDto => ({
      runId: t.runId,
      userId: t.userId,
      step: t.step,
      resource,
      since: new Date(t.since).toISOString(),
      position,
    });
    return SLOT_RESOURCES.map((resource) => {
      const pool = this.pools[resource];
      return {
        resource,
        capacity: pool.capacity,
        running: pool.running().map((t) => dto(resource, t, null)),
        waiting: pool.order().map((t, i) => dto(resource, t, i + 1)),
      };
    });
  }

  /** Task (bước) đang chờ suất lâu nhất, tính bằng phút (cảnh báo hàng chờ lâu). */
  longestTaskWaitMin(): { resource: SlotResource; minutes: number } | null {
    let worst: { resource: SlotResource; minutes: number } | null = null;
    for (const resource of SLOT_RESOURCES) {
      const minutes = this.pools[resource].oldestWaitMs() / 60_000;
      if (minutes > 0 && (!worst || minutes > worst.minutes)) worst = { resource, minutes };
    }
    return worst;
  }

  /** Chọn và chạy run tiếp theo tới khi đủ số run chạy cùng lúc. Gọi chồng nhau thì gộp lại thành một lượt nữa. */
  private async pump(): Promise<void> {
    if (!this.lockConn || this.shuttingDown) return;
    if (this.pumping) {
      this.pumpAgain = true;
      return;
    }
    this.pumping = true;
    try {
      do {
        this.pumpAgain = false;
        this.concurrencyNow = await this.concurrency();
        this.pools.cpu.setCapacity(this.concurrencyNow);
        // nhận run (0 suất CPU = tạm dừng: không nhận run mới); giới hạn thật là suất của từng bước
        while (this.leader && !this.shuttingDown && this.concurrencyNow > 0 && this.active.size < this.config.maxRuns) {
          const busy = [...this.active.keys()];
          // công bằng: tài khoản đang có ít run chạy nhất trước, rồi tới run tạo sớm nhất
          const [next] = await this.db.sql<{ id: string; user_id: string | null }[]>`
            select r.id, r.user_id from runs r
            where r.status = 'queued' and not (r.id = any(${busy}::bigint[]))
            order by (select count(*) from runs x where x.status = 'running' and x.user_id is not distinct from r.user_id), r.id
            limit 1`;
          if (!next) break;
          this.start(Number(next.id), next.user_id ? Number(next.user_id) : null);
        }
      } while (this.pumpAgain);
    } catch (err) {
      this.logger.error(`Lỗi khi xem hàng đợi: ${(err as Error).message}`);
    } finally {
      this.pumping = false;
    }
  }

  private start(runId: number, userId: number | null): void {
    const controller = new AbortController();
    const done = this.execute(runId, controller.signal)
      .catch((err) => {
        this.logger.error(`Run ${runId} lỗi ngoài dự kiến: ${(err as Error).stack ?? err}`);
        void this.alerts.record("error", "run.crash", `Run ${runId} lỗi ngoài dự kiến: ${(err as Error).message}`, { runId },
          { fingerprint: `run.crash:${(err as Error).message.slice(0, 120)}` });
      })
      .finally(() => {
        this.active.delete(runId);
        void this.pump();
      });
    this.active.set(runId, { controller, userId, done });
  }

  private async execute(runId: number, signal: AbortSignal): Promise<void> {
    // nhận run có điều kiện: run vừa bị huỷ lúc còn chờ thì bỏ qua
    const [claimed] = await this.db.sql<{ id: string }[]>`
      update runs set status = 'running' where id = ${runId} and status = 'queued' returning id`;
    if (!claimed) return;
    const row = await this.runs.getRow(runId);
    if (!row) return;
    const jobId = row.job_id ?? `run-${runId}`;
    let context: RunContext = row.context ?? {};
    const params = row.params;
    // đọc token một lần lúc bắt đầu: sửa / xoá profile giữa chừng không ảnh hưởng run đang chạy
    const profile = await this.profiles.secretsFor(row.profile_id ? Number(row.profile_id) : null);
    const startedAt = new Date();
    await this.db.sql`update runs set started_at = coalesce(started_at, ${startedAt}) where id = ${runId}`;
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
    // chạy tiếp run lỗi: giữ chỗ của run gốc trong hàng chờ suất (fair-slots.ts), không xếp sau mọi run mới hơn
    const queueOrder = continuing ? Math.min(...chain.ids) : runId;
    // key của Acme đang mượn trong run này (mỗi loại một key) và các key đã lỗi trong run
    const leases = new Map<ProfileSecretKey, KeyLease>();
    const tried = new Map<ProfileSecretKey, number[]>();
    let failed: { step: StepKey; code: string | null; params: ErrorParams | null; message: string | null } | null = null;
    let cancelled = false;
    // các cảnh (sources/) của run này chính là bản cắt cảnh trong kho bước (lấy từ kho, hoặc run này vừa lưu vào):
    // chỉ khi đó mới dùng / lưu kết quả nén cảnh và dò caption, vì chúng làm trên đúng các cảnh đó
    let splitShared = false;

    // chạy tiếp từ sau bước Gemini: kế hoạch đã có từ run trước (bước "reused"), hạ khoản giữ chỗ ngay từ đầu
    const planned = [...steps].reverse().find((s) => PLAN_FILES[s.step_key] && (s.status === "reused" || s.status === "success"));
    if (planned) await this.notePlan(runId, jobId, context, planned.step_key);

    for (const step of steps) {
      if (step.status !== "pending") continue;
      if (signal.aborted) {
        cancelled = true;
        break;
      }
      const key = step.step_key;
      await this.runs.updateRun(runId, { currentStep: key });
      await this.emitRun(runId);
      // bước chỉ thật sự bắt đầu khi đã nhận suất tài nguyên (có thể phải chờ trong hàng của CPU / Gemini…)
      let stepStart: Date | null = null;
      const begin = async () => {
        if (stepStart) return;
        stepStart = new Date();
        await this.runs.updateStep(runId, key, { status: "running", startedAt: stepStart });
        await this.emitStep(runId, key);
      };
      const task = { runId, userId: row.user_id ? Number(row.user_id) : null, step: key, order: queueOrder };

      const logFile = path.join(logsDir, `${runId}-${String(step.step_order + 1).padStart(2, "0")}-${key}.log`);
      let outcome!: StepOutcome;
      // Bước Gemini: mỗi lần chạy gọi Gemini một lần. AI trả lời sai và công tắc AI_AUTO_RETRY bật thì chạy lại ngay,
      // mang theo kết quả lần trước, tới khi đạt hoặc hết lượt của chuỗi (retry.ts).
      const gemini = isGeminiStep(key);
      // "Tiếp tục với các video đạt": bước này chỉ giữ video đạt của lần trước (--salvage), không gọi Gemini, không tính lượt
      const salvaging = gemini && key === row.salvage_step;
      let attempts = 1;
      let resume = continuing;
      // Video đã có trong kho: lấy thông tin / chép file từ kho, không gọi Apify, không tải lại (không cần suất, không cần key)
      // Bước có kết quả cố định (cắt cảnh, nén cảnh, dò caption) mà kho đã có cho video này: chép từ kho, không chờ CPU
      const local =
        (await this.fromLibrary(runId, key, { jobId, context, logFile, sourceUrl: row.source_url })) ??
        (await this.fromStepCache(runId, key, { jobId, context, params, logFile, splitShared }));
      if (local) {
        await begin();
        outcome = local;
      } else {
        for (;;) {
          // Key của Acme: lỗi do key (hỏng / hết hạn mức) thì đổi sang key khác trong kho rồi chạy lại bước này
          for (;;) {
            const mode = salvaging ? "salvage" : resume ? "continue" : "fresh";
            outcome = await this.inSlot(task, signal, begin, async () => {
              const effective = profile?.pool ? await this.withAcmeKeys(profile, key, leases, tried, logFile) : profile;
              // ghi số token thật của từng lần gọi Gemini, kèm key Acme đang mượn và lần chạy thứ mấy trong chuỗi (bảng gemini_usage)
              const usage = {
                keyMode: profile?.pool ? "acme" : "own",
                probe: !!row.probe,
                acmeKeyId: leases.get("geminiApiKey")?.id ?? null,
                attempt: (prior[key] ?? 0) + attempts,
              } as const;
              return this.runStep(runId, key, { jobId, context, params, profile: effective, logFile, signal, mode, usage });
            });
            if (outcome.ok || outcome.cancelled || !profile?.pool || signal.aborted) break;
            const needed = STEP_SECRETS[key];
            const lease = needed ? leases.get(needed) : undefined;
            if (!needed || !lease) break;
            if (!(await this.acmeKeys.reportFailure(lease.id, outcome.patch.errorCode ?? null, outcome.patch.errorMessage ?? null))) break;
            leases.delete(needed);
            tried.set(needed, [...(tried.get(needed) ?? []), lease.id]);
            const line = `[keys] Key Acme #${lease.id} ${lease.hint} lỗi ${outcome.patch.errorCode}: đổi key khác và chạy lại bước này`;
            await appendFile(logFile, `${line}\n`);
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
          await appendFile(logFile, `${line}\n`);
          this.events$.next({ runId, event: { type: "log", step: key, line, stream: "stderr" } });
          await this.runs.updateStep(runId, key, { attempts, progress: null, lastLog: line });
          await this.emitStep(runId, key);
        }
      }
      const finishedAt = new Date();
      await this.runs.updateStep(runId, key, {
        ...outcome.patch,
        attempts: salvaging ? 0 : gemini ? attempts : null,
        fromCache: !!outcome.fromCache,
        status: outcome.ok ? "success" : outcome.cancelled ? "cancelled" : "failed",
        finishedAt,
        durationMs: stepStart ? finishedAt.getTime() - (stepStart as Date).getTime() : null,
      });
      await this.emitStep(runId, key);

      if (outcome.context) {
        context = outcome.context;
        await this.runs.updateRun(runId, { context, title: context.title ?? null });
        await this.library.remember(runId, context, row.source_url).catch((err: Error) => {
          this.logger.warn(`Run ${runId}: không ghi được thông tin video ${context.awemeId}: ${err.message}`);
        });
      }
      if (outcome.ok && PLAN_FILES[key]) await this.notePlan(runId, jobId, context, key);
      if (outcome.ok && isCacheableStep(key) && context.awemeId) {
        if (outcome.fromCache) {
          if (key === "split_video") splitShared = true;
        } else if (key === "split_video" || splitShared) {
          // vừa chạy xong: lưu vào kho bước cho các lần sau (lỗi thì chỉ ghi log, run vẫn chạy tiếp)
          const temp = jobPaths(this.config.jobsRoot, jobId, context.awemeId).temp;
          const awemeId = context.awemeId;
          const stored = await this.stepCache.variant(key, params)
            .then((variant) => this.stepCache.store(runId, awemeId, key, variant, temp, outcome.patch.stdout ?? null))
            .catch((err: Error) => {
              this.logger.warn(`Run ${runId}: không lưu được kết quả ${key} của ${awemeId} vào kho: ${err.message}`);
              return "failed" as const;
            });
          if (key === "split_video") splitShared = stored === "stored";
        }
      }
      if (key === "download_media" && outcome.ok && context.awemeId) {
        // vừa tải xong video chưa có trong kho: lưu vào kho cho các lần sau (lỗi thì chỉ ghi log, run vẫn chạy tiếp)
        if (!local) {
          const input = jobPaths(this.config.jobsRoot, jobId, context.awemeId).input;
          await this.library.store(context.awemeId, input).catch((err: Error) => {
            this.logger.warn(`Run ${runId}: không lưu được video ${context.awemeId} vào kho: ${err.message}`);
          });
        }
        // run chạy tiếp từ một run cũ (thông tin video lấy trước khi có bảng videos): gắn run với video ở đây
        await this.library.remember(runId, context, row.source_url).catch(() => undefined);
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

    // tắt server giữa chừng (deploy): không tính là huỷ, đưa run về hàng đợi để chạy tiếp từ bước đang dở
    if (cancelled && signal.reason === SHUTDOWN) {
      await this.resetUnfinishedSteps(runId);
      await this.runs.updateRun(runId, { status: "queued", currentStep: null });
      await this.emitRun(runId);
      this.logger.log(`Run ${runId}: tạm dừng vì tắt server, sẽ chạy tiếp khi server lên lại`);
      return;
    }
    const finishedAt = new Date();
    const base = { finishedAt, durationMs: finishedAt.getTime() - startedAt.getTime(), currentStep: null };
    if (failed && SYSTEM_ERROR_CODES.has(failed.code ?? "E_UNEXPECTED")) {
      void this.alerts.record("error", "run.failed",
        `Run ${runId} lỗi hệ thống ở bước ${failed.step} (${failed.code ?? "?"}): ${(failed.message ?? "").slice(0, 300)}`,
        { runId, step: failed.step, code: failed.code },
        { fingerprint: `run.failed:${failed.step}:${failed.code}` });
    }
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

  /**
   * Bước lấy được từ kho video (videos/library.service.ts), null: chạy bình thường.
   * - fetch_info: link có awemeId (douyin.com/video/<id>) và video đã trong kho: thông tin lấy từ bảng videos.
   * - download_media: video (awemeId từ Apify hoặc từ link) đã trong kho: chép file vào thư mục input.
   */
  private async fromLibrary(
    runId: number,
    key: StepKey,
    ctx: { jobId: string; context: RunContext; logFile: string; sourceUrl: string },
  ): Promise<StepOutcome | null> {
    if (key !== "fetch_info" && key !== "download_media") return null;
    const say = async (line: string) => {
      await appendFile(ctx.logFile, `${line}\n`);
      this.events$.next({ runId, event: { type: "log", step: key, line, stream: "stderr" } });
    };
    try {
      if (key === "fetch_info") {
        const context = await this.library.fetchFromLibrary(ctx.sourceUrl);
        if (!context) return null;
        const line = `[library] Video ${context.awemeId} đã có trong kho: dùng lại, không gọi Apify`;
        await say(line);
        return { ok: true, fromCache: true, context, patch: { stdout: `awemeId:${context.awemeId}`, lastLog: line } };
      }
      const awemeId = ctx.context.awemeId;
      if (!awemeId) return null;
      if (!(await this.library.hasFiles(awemeId))) {
        if (!ctx.context.fromLibrary) return null;
        // thông tin lấy từ kho (không có link tải của Apify) mà file trong kho vừa bị xoá: phải chạy lại từ đầu
        const message = `Video ${awemeId} không còn trong kho: hãy chạy lại link từ đầu`;
        await say(`[download_media] E_DOWNLOAD: ${message}`);
        return { ok: false, patch: { errorCode: "E_DOWNLOAD", errorMessage: message } };
      }
      const input = jobPaths(this.config.jobsRoot, ctx.jobId, awemeId).input;
      const file = await this.library.copyToInput(awemeId, input);
      const line = `[library] Video ${awemeId} đã có trong kho: chép vào thư mục input, không tải lại`;
      await say(line);
      return { ok: true, fromCache: true, patch: { exitCode: 0, stdout: `mp4:${file}`, lastLog: line } };
    } catch (err) {
      // kho lỗi (đọc / chép file): bỏ qua kho, chạy bước như bình thường
      this.logger.warn(`Run ${runId}: không dùng được kho video ở bước ${key}: ${(err as Error).message}`);
      return null;
    }
  }

  /**
   * Bước có kết quả cố định (CACHEABLE_STEPS) đã có trong kho bước cho video này và đúng biến thể tham số / script:
   * chép kết quả vào thư mục temp của run, không chạy script, không chờ suất CPU. null: chạy bước như bình thường.
   * Nén cảnh / dò caption chỉ lấy từ kho khi các cảnh của run cũng là bản trong kho (`splitShared`).
   */
  private async fromStepCache(
    runId: number,
    key: StepKey,
    ctx: { jobId: string; context: RunContext; params: ParamValues; logFile: string; splitShared: boolean },
  ): Promise<StepOutcome | null> {
    const awemeId = ctx.context.awemeId;
    if (!isCacheableStep(key) || !awemeId) return null;
    if (key !== "split_video" && !ctx.splitShared) return null;
    try {
      const variant = await this.stepCache.variant(key, ctx.params);
      const stdout = await this.stepCache.restore(awemeId, key, variant, jobPaths(this.config.jobsRoot, ctx.jobId, awemeId).temp);
      if (stdout === null) return null;
      const line = `[library] Video ${awemeId} đã có kết quả bước này (cùng tham số) từ một lần chạy trước: dùng lại, không chạy lại`;
      await appendFile(ctx.logFile, `${line}\n${stdout ? `[out] ${stdout.replace(/\n/g, "\n[out] ")}\n` : ""}`);
      this.events$.next({ runId, event: { type: "log", step: key, line, stream: "stderr" } });
      return { ok: true, fromCache: true, patch: { exitCode: 0, stdout: stdout || null, lastLog: line } };
    } catch (err) {
      // kho lỗi (đọc / chép file): chạy bước như bình thường
      this.logger.warn(`Run ${runId}: không dùng được kho bước ở ${key}: ${(err as Error).message}`);
      return null;
    }
  }

  /**
   * Chạy `fn` khi đã có suất tài nguyên của bước (bước "light" chạy ngay). Phải chờ thì ghi `waiting_for` để giao diện
   * hiện "đang chờ CPU…". Bị huỷ / tắt server khi đang chờ: trả kết quả "đã huỷ" (chưa chạy gì).
   */
  private async inSlot(
    task: { runId: number; userId: number | null; step: StepKey; order?: number },
    signal: AbortSignal,
    begin: () => Promise<void>,
    fn: () => Promise<StepOutcome>,
  ): Promise<StepOutcome> {
    const resource = stepResource(task.step);
    if (resource === "light") {
      await begin();
      return fn();
    }
    const pool = this.pools[resource];
    let release = pool.tryAcquire(task);
    let waited = false;
    if (!release) {
      await this.runs.updateStep(task.runId, task.step, { waitingFor: resource });
      await this.emitStep(task.runId, task.step);
      try {
        release = await pool.acquire(task, signal);
      } catch {
        await this.runs.updateStep(task.runId, task.step, { waitingFor: null });
        return { ok: false, cancelled: true, patch: { errorMessage: "Đã huỷ" } };
      }
      waited = true;
    }
    // từ đây đã giữ suất: mọi lỗi (kể cả lỗi database) đều phải trả suất, không thì mất suất tới khi khởi động lại
    try {
      if (waited) await this.runs.updateStep(task.runId, task.step, { waitingFor: null });
      await begin();
      return await fn();
    } finally {
      release();
    }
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
      /** Ghi lượt dùng Gemini: run dùng key của ai, key Acme nào. */
      usage?: { keyMode: KeyMode; probe: boolean; acmeKeyId: number | null; attempt: number };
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

    const usageWrites: Promise<void>[] = [];
    const onUsage = (u: GeminiUsageLine) => {
      usageWrites.push(
        this.geminiUsage.record({
          runId,
          step: key,
          keyMode: ctx.usage?.keyMode ?? "own",
          probe: ctx.usage?.probe ?? false,
          acmeKeyId: ctx.usage?.acmeKeyId ?? null,
          attempt: ctx.usage?.attempt ?? 1,
          ...u,
        }),
      );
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
          // "Dùng hết mọi cảnh" = cố gắng dùng hết: % thời lượng được bỏ sót (admin → Hệ thống)
          ...(key === "gemini_reorder" ? { REORDER_UNUSED_OK_PERCENT: String((await this.settings.get()).unusedScenesPercent) } : {}),
          // chia lõi CPU giữa các run chạy cùng lúc (post_process/encoding.py)
          FFMPEG_THREADS: String(this.ffmpegThreads()),
          PYTHONPATH: this.config.postProcessRoot,
          PYTHONUNBUFFERED: "1",
          PYTHONIOENCODING: "utf-8",
        },
        logFile: ctx.logFile,
        signal: ctx.signal,
        onLine,
        onProgress,
        onUsage,
      });
      await Promise.all(usageWrites);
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
    const videos = names.filter((n) => n.toLowerCase().endsWith(".mp4")).sort();
    const report = names.includes(REPORT_FILE_NAME) ? REPORT_FILE_NAME : null;
    // thời lượng thật từng video (gợi ý cộng đồng ước tính số video theo tổng số giây)
    const text = report ? await readFile(path.join(finalDir, report), "utf8").catch(() => null) : null;
    const durations = text ? reportDurations(text) : null;
    return { videos, report, ...(durations && durations.length === videos.length ? { durationsS: durations } : {}) };
  }

  /** Run vừa kết thúc: tính phí (hoặc nhả credit giữ chỗ) và đo lại dung lượng thư mục job. */
  private async finalize(runId: number, jobId?: string): Promise<void> {
    try {
      await this.billing.settleRun(runId);
    } catch (err) {
      this.logger.error(`Run ${runId}: lỗi khi tính phí: ${(err as Error).stack ?? err}`);
      void this.alerts.record("error", "billing.settle", `Run ${runId}: lỗi khi tính phí: ${(err as Error).message}`, { runId },
        { fingerprint: "billing.settle" });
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

  /**
   * Số video trong file kết quả của bước Gemini vừa xong (kế hoạch, lời thoại, đọc thoại) → phí dự kiến và khoản giữ
   * chỗ của run (BillingService.applyPlan). Chỉ đọc file của chính bước đó: file của bước sau có thể còn lại từ một
   * lần chạy cũ trong cùng thư mục job. Lỗi đọc file chỉ ghi log, run vẫn chạy tiếp.
   */
  private async notePlan(runId: number, jobId: string, context: RunContext, key: StepKey): Promise<void> {
    const file = PLAN_FILES[key];
    if (!file || !context.awemeId) return;
    try {
      const plan = JSON.parse(await readFile(path.join(jobPaths(this.config.jobsRoot, jobId, context.awemeId).temp, file), "utf8")) as { videos?: unknown };
      if (!Array.isArray(plan.videos)) return;
      if (await this.billing.applyPlan(runId, plan.videos.length)) await this.emitRun(runId);
    } catch (err) {
      this.logger.warn(`Run ${runId}: không đọc được số video từ ${file}: ${(err as Error).message}`);
    }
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

/** Lý do huỷ khi tắt server: run quay về hàng đợi thay vì bị huỷ. */
const SHUTDOWN = Symbol("shutdown");

/** File kết quả của các bước Gemini, trong <job>/temp/<awemeId>/: mảng `videos` là các video còn lại sau bước đó. */
const PLAN_FILES: Partial<Record<StepKey, string>> = {
  gemini_reorder: "reorder.json",
  gemini_voiceover: "voiceover.json",
  gemini_tts: "tts.json",
};

/** Biến môi trường cho script từ key của profile (GEMINI_API_KEY...). Key trống = "" để không lấy nhầm từ .env. */
function profileEnv(profile: ProfileSecrets | null): Record<string, string> {
  const env: Record<string, string> = {};
  for (const def of PROFILE_SECRETS) if (def.env) env[def.env] = profile?.values[def.key] ?? "";
  return env;
}
