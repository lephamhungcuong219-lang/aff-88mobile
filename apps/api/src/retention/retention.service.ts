import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import { KEEP_DAYS_FREE, KEEP_DAYS_PACK, KEEP_DAYS_PARTS } from "@media/shared";
import { BillingService } from "../billing/billing.service.js";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { DbService } from "../db/db.service.js";
import { RunsService } from "../runs/runs.service.js";

const EVERY_MS = 60 * 60_000;

export interface SweepItem {
  jobId: string;
  runIds: number[];
  userId: number;
  keptUntil: string;
  bytes: number;
}

export interface SweepResult {
  dryRun: boolean;
  jobs: SweepItem[];
  freedBytes: number;
  expiredOrders: number;
  /** Thư mục job được dọn file thành phần (quá KEEP_DAYS_PARTS ngày), và số byte giải phóng. */
  parts: SweepItem[];
  partsFreedBytes: number;
}

/**
 * Dọn theo hạn lưu, hai mức:
 * - file thành phần (video gốc, clip, file tạm, video trung gian: mọi thứ trừ output/final và logs) của mọi tài khoản
 *   được dọn KEEP_DAYS_PARTS ngày sau khi run cuối của thư mục job xong, như "Dọn dữ liệu" (không chạy tiếp từ giữa
 *   được nữa). Luôn chạy mỗi giờ, không phụ thuộc RETENTION_SWEEP;
 * - thư mục job quá hạn lưu video (7 ngày sau khi xong, 30 ngày khi có gói dung lượng, hoặc hạn admin đặt) bị xoá
 *   hết file, bản ghi run và giao dịch giữ nguyên. Chỉ chạy mỗi giờ khi RETENTION_SWEEP=1.
 * Run cũ không gắn tài khoản không bị đụng. Admin chạy tay được cả hai (kể cả chạy thử).
 */
@Injectable()
export class RetentionService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RetentionService.name);
  private timer: NodeJS.Timeout | null = null;
  private syncTimer: NodeJS.Timeout | null = null;
  private partsTimer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
    private readonly runs: RunsService,
    private readonly billing: BillingService,
  ) {}

  onApplicationBootstrap(): void {
    // Đối chiếu file thật (luôn bật, chỉ sửa trạng thái trong DB): file bị xoá ngoài app thì run hiện "đã xoá" / "đã dọn"
    const sync = () =>
      void this.runs
        .syncAllJobFiles()
        .then((r) => r.changed && this.logger.log(`Đối chiếu file: ${r.changed}/${r.jobs} job đổi trạng thái`))
        .catch((err) => this.logger.error(`Đối chiếu file lỗi: ${(err as Error).message}`));
    this.syncTimer = setInterval(sync, EVERY_MS);
    setTimeout(sync, 20_000).unref();

    // File thành phần quá KEEP_DAYS_PARTS ngày: luôn dọn, mọi tài khoản
    const partsTick = () =>
      void this.sweepParts(false)
        .then((r) => {
          if (r.jobs.length) this.logger.log(`Dọn file thành phần: ${r.jobs.length} thư mục (${r.freedBytes} byte)`);
        })
        .catch((err) => this.logger.error(`Dọn file thành phần lỗi: ${(err as Error).message}`));
    this.partsTimer = setInterval(partsTick, EVERY_MS);
    setTimeout(partsTick, 40_000).unref();

    if (!this.config.retentionSweep) {
      this.logger.log("Tự xoá video hết hạn đang TẮT (RETENTION_SWEEP=1 để bật)");
      return;
    }
    const tick = () =>
      void this.sweep(false)
        .then((r) => {
          if (r.jobs.length || r.expiredOrders) {
            this.logger.log(`Dọn hết hạn: ${r.jobs.length} thư mục (${r.freedBytes} byte), ${r.expiredOrders} đơn nạp quá hạn`);
          }
        })
        .catch((err) => this.logger.error(`Dọn hết hạn lỗi: ${(err as Error).message}`));
    this.timer = setInterval(tick, EVERY_MS);
    setTimeout(tick, 30_000);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.syncTimer) clearInterval(this.syncTimer);
    if (this.partsTimer) clearInterval(this.partsTimer);
  }

  /**
   * Dọn file thành phần của các thư mục job mà mọi run đã xong quá KEEP_DAYS_PARTS ngày (tính từ run xong sau cùng,
   * vì "chạy tiếp" dùng lại thư mục), mọi tài khoản. Bỏ qua thư mục đã dọn, đã xoá, hoặc còn run đang chạy.
   */
  async sweepParts(dryRun: boolean): Promise<{ jobs: SweepItem[]; freedBytes: number }> {
    const rows = await this.db.sql<{ job_id: string; ids: string[]; user_id: string; until: Date; bytes: string | null }[]>`
      select r.job_id, array_agg(r.id order by r.id) as ids, max(r.user_id) as user_id, max(r.storage_bytes) as bytes,
        max(r.finished_at) + make_interval(days => ${KEEP_DAYS_PARTS}::int) as until
      from runs r
      where r.user_id is not null and r.files_deleted_at is null and r.cleaned_at is null and r.job_id is not null
      group by r.job_id
      having bool_and(r.status not in ('queued', 'running') and r.finished_at is not null)
        and max(r.finished_at) + make_interval(days => ${KEEP_DAYS_PARTS}::int) < now()`;
    const jobs: SweepItem[] = rows.map((r) => ({
      jobId: r.job_id,
      runIds: r.ids.map(Number),
      userId: Number(r.user_id),
      keptUntil: r.until.toISOString(),
      bytes: Number(r.bytes ?? 0),
    }));
    let freedBytes = 0;
    if (!dryRun) {
      for (const job of jobs) {
        try {
          freedBytes += (await this.runs.clean(job.runIds[0]!, null)).freedBytes;
        } catch (err) {
          this.logger.warn(`Không dọn được file thành phần của ${job.jobId}: ${(err as Error).message}`);
        }
      }
    }
    return { jobs, freedBytes };
  }

  async sweep(dryRun: boolean): Promise<SweepResult> {
    const parts = await this.sweepParts(dryRun);
    const rows = await this.db.sql<{ job_id: string; ids: string[]; user_id: string; until: Date; bytes: string | null }[]>`
      select r.job_id, array_agg(r.id order by r.id) as ids, max(r.user_id) as user_id, max(r.storage_bytes) as bytes,
        max(coalesce(r.keep_until, r.finished_at + make_interval(days =>
          case when w.storage_pack_until > now() then ${KEEP_DAYS_PACK}::int else ${KEEP_DAYS_FREE}::int end))) as until
      from runs r left join wallets w on w.user_id = r.user_id
      where r.user_id is not null and r.files_deleted_at is null and r.job_id is not null
      group by r.job_id
      having bool_and(r.status not in ('queued', 'running') and r.finished_at is not null)
        and max(coalesce(r.keep_until, r.finished_at + make_interval(days =>
          case when w.storage_pack_until > now() then ${KEEP_DAYS_PACK}::int else ${KEEP_DAYS_FREE}::int end))) < now()`;
    const jobs: SweepItem[] = rows.map((r) => ({
      jobId: r.job_id,
      runIds: r.ids.map(Number),
      userId: Number(r.user_id),
      keptUntil: r.until.toISOString(),
      bytes: Number(r.bytes ?? 0),
    }));
    let freedBytes = 0;
    let expiredOrders = 0;
    if (!dryRun) {
      for (const job of jobs) {
        try {
          freedBytes += (await this.runs.deleteFiles(job.runIds[0]!)).freedBytes;
        } catch (err) {
          this.logger.warn(`Không xoá được ${job.jobId}: ${(err as Error).message}`);
        }
      }
      expiredOrders = await this.billing.expireStaleOrders();
    }
    return { dryRun, jobs, freedBytes, expiredOrders, parts: parts.jobs, partsFreedBytes: parts.freedBytes };
  }
}
