import { statfs } from "node:fs/promises";
import { availableParallelism, freemem, loadavg, totalmem, uptime } from "node:os";
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import { ACME_MARGIN_WARN_PER_VIDEO, recommendedConcurrency, type SystemStatusDto } from "@media/shared";
import { GeminiUsageService } from "../billing/gemini-usage.service.js";
import { SettingsService } from "../billing/settings.service.js";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { DbService } from "../db/db.service.js";
import { PipelineService } from "../pipeline/pipeline.service.js";
import { AlertsService } from "./alerts.service.js";

/** Kiểm tra định kỳ (ổ đĩa, hàng đợi, trần chi phí key Acme, DB): sự cố → cảnh báo; hết sự cố → tự đóng. */
const CHECK_EVERY_MS = 5 * 60_000;
/** Lần kiểm tra đầu sau khi khởi động (đợi hàng đợi phục hồi xong). */
const FIRST_CHECK_MS = 60_000;
const GB = 1024 ** 3;

@Injectable()
export class MonitorService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger("Monitor");
  private timer: NodeJS.Timeout | null = null;
  private first: NodeJS.Timeout | null = null;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
    private readonly alerts: AlertsService,
    private readonly pipeline: PipelineService,
    private readonly settings: SettingsService,
    private readonly geminiUsage: GeminiUsageService,
  ) {}

  onApplicationBootstrap(): void {
    // chỉ server giữ hàng đợi mới cần kiểm tra (nhiều server: tránh cảnh báo trùng); server chạy test thì không
    if (!this.config.pipelineWorker) return;
    this.first = setTimeout(() => void this.check(), FIRST_CHECK_MS);
    this.timer = setInterval(() => void this.check(), CHECK_EVERY_MS);
  }

  onModuleDestroy(): void {
    if (this.first) clearTimeout(this.first);
    if (this.timer) clearInterval(this.timer);
  }

  /** Một lượt kiểm tra; trả về các sự cố đang có (để test và để admin bấm "Kiểm tra ngay"). */
  async check(): Promise<string[]> {
    const problems: string[] = [];
    const flag = async (on: boolean, fingerprint: string, level: "error" | "warn", message: string, detail: Record<string, unknown> = {}) => {
      if (on) {
        problems.push(fingerprint);
        await this.alerts.record(level, fingerprint, message, detail, { fingerprint });
      } else {
        await this.alerts.resolve(fingerprint);
      }
    };

    try {
      await this.db.sql`select 1`;
    } catch (err) {
      // DB hỏng: các kiểm tra còn lại đều cần DB
      await this.alerts.record("error", "db.down", `Không kết nối được database: ${(err as Error).message}`, {}, { fingerprint: "db.down" });
      return ["db.down"];
    }
    await this.alerts.resolve("db.down");

    try {
      const disk = await this.disk();
      if (disk) {
        const freeGb = disk.free / GB;
        await flag(freeGb < this.config.alerts.diskFreeMinGb, "disk.low", "error",
          `Ổ chứa video còn ${freeGb.toFixed(1)} GB trống (ngưỡng ${this.config.alerts.diskFreeMinGb} GB): dọn bớt hoặc tăng dung lượng, hết chỗ thì mọi run sẽ lỗi`,
          { freeBytes: disk.free, totalBytes: disk.total });
      }

      const concurrency = await this.pipeline.concurrency();
      const [oldest] = await this.db.sql<{ id: string; waited_s: number }[]>`
        select id, extract(epoch from now() - created_at)::float as waited_s from runs
        where status = 'queued' order by id limit 1`;
      const runWaitMin = oldest ? oldest.waited_s / 60 : 0;
      // bước chờ suất lâu nhất (CPU, Gemini…): run đã được nhận nhưng bước hiện tại chưa tới lượt
      const task = this.pipeline.longestTaskWaitMin();
      const waitedMin = Math.max(runWaitMin, task?.minutes ?? 0);
      const what = task && task.minutes >= runWaitMin
        ? `Một bước đã chờ suất ${task.resource === "cpu" ? "CPU" : task.resource} ${Math.round(task.minutes)} phút`
        : `Run #${oldest?.id} đã chờ ${Math.round(runWaitMin)} phút trong hàng đợi`;
      // tạm dừng: run chưa nhận đang chờ, hoặc run đã nhận đang kẹt ở bước CPU
      const cpuWaiting = task?.resource === "cpu" || this.pipeline.pools.cpu.order().length > 0;
      await flag(concurrency === 0 && (!!oldest || cpuWaiting), "queue.paused", "warn",
        "Hàng đợi đang tạm dừng (số task CPU cùng lúc = 0) trong khi có run đang chờ", { oldestRun: oldest ? Number(oldest.id) : null, cpuWaiting });
      await flag(concurrency > 0 && waitedMin >= this.config.alerts.queueWaitMin, "queue.wait", "warn",
        `${what}: cân nhắc tăng số task CPU cùng lúc hoặc nâng máy`,
        { oldestRun: oldest ? Number(oldest.id) : null, concurrency, resource: task?.resource ?? null });
      await flag(this.config.pipelineWorker && !this.pipeline.leader, "pipeline.no_lock", "warn",
        "Server này không giữ được hàng đợi (có server khác đang chạy run?): run mới có thể không được xử lý");

      const s = await this.settings.get();
      const breakdown = await this.settings.acmeCostBreakdown();
      const cost = breakdown.total;
      await flag(breakdown.unpriced.length > 0, "gemini.unpriced", "warn",
        `Model Gemini chưa có giá: ${breakdown.unpriced.join(", ")}. Chi phí của chúng chưa tính vào trần key Acme: nhập giá ở trang admin (Chi phí AI)`,
        { models: breakdown.unpriced });

      // lãi mỗi video của key Acme (30 ngày, gồm cả tiền Gemini đốt ở run lỗi): thấp thì xem lại giá bán hoặc giá Google
      const eco = await this.geminiUsage.economics(30);
      const acme = eco.groups.acme;
      const vnd = (n: number) => `${n.toLocaleString("vi-VN")}đ`;
      const enough = acme.videos >= 10;
      await flag(enough && acme.marginPerVideo !== null && acme.marginPerVideo < ACME_MARGIN_WARN_PER_VIDEO, "acme.margin", "warn",
        `Lãi mỗi video chạy bằng key Acme 30 ngày qua chỉ ${vnd(acme.marginPerVideo ?? 0)} (thu ${vnd(eco.price.acme)}/video, ` +
          `chi Gemini ${vnd(acme.costPerVideo ?? 0)}/video gồm cả run lỗi): xem tab Thu chi AI ở trang admin`,
        { marginPerVideo: acme.marginPerVideo, costPerVideo: acme.costPerVideo });
      const next = eco.upcoming;
      await flag(enough && !!next && next.marginPerVideo !== null && next.marginPerVideo < ACME_MARGIN_WARN_PER_VIDEO, "acme.margin.upcoming", "warn",
        `Từ ${next?.from} Google đổi giá: với lượng dùng 30 ngày qua, chi Gemini sẽ là ${vnd(next?.costPerVideo ?? 0)}/video, ` +
          `lãi mỗi video key Acme còn ${vnd(next?.marginPerVideo ?? 0)}: cân nhắc chỉnh giá trước ngày đó`,
        { from: next?.from, costPerVideo: next?.costPerVideo, marginPerVideo: next?.marginPerVideo });
      const cap = s.acmeMonthlyCap;
      await flag(cap > 0 && cost >= cap, "acme.cap", "error",
        `Chi phí AI key Acme tháng này ${cost.toLocaleString("vi-VN")}đ đã chạm trần ${cap.toLocaleString("vi-VN")}đ: người dùng không chạy được bằng key Acme (kể cả video miễn phí) tới khi nâng trần`,
        { cost, cap });
      await flag(cap > 0 && cost >= cap * 0.8 && cost < cap, "acme.cap80", "warn",
        `Chi phí AI key Acme tháng này ${cost.toLocaleString("vi-VN")}đ đã qua 80% trần ${cap.toLocaleString("vi-VN")}đ`, { cost, cap });
    } catch (err) {
      this.logger.warn(`Kiểm tra định kỳ lỗi: ${(err as Error).message}`);
    }
    return problems;
  }

  async status(): Promise<SystemStatusDto> {
    const [queue, concurrency, disk] = await Promise.all([this.pipeline.snapshot(), this.pipeline.concurrency(), this.disk()]);
    const cpus = availableParallelism();
    return {
      queue: {
        leader: this.pipeline.leader,
        worker: this.config.pipelineWorker,
        concurrency,
        concurrencyDefault: this.config.concurrency,
        running: queue.running,
        queued: queue.queued,
        maxActiveRunsPerUser: this.config.maxActiveRunsPerUser,
        ffmpegThreads: this.pipeline.ffmpegThreads(),
        maxRuns: this.config.maxRuns,
        pools: this.pipeline.poolsSnapshot(),
      },
      host: {
        cpus,
        loadAvg: loadavg(),
        memTotalBytes: totalmem(),
        memFreeBytes: freemem(),
        diskFreeBytes: disk?.free ?? null,
        diskTotalBytes: disk?.total ?? null,
        uptimeS: Math.round(uptime()),
      },
      recommendedConcurrency: recommendedConcurrency(cpus, totalmem()),
    };
  }

  private async disk(): Promise<{ free: number; total: number } | null> {
    try {
      const s = await statfs(this.config.mediaRoot);
      return { free: s.bavail * s.bsize, total: s.blocks * s.bsize };
    } catch {
      return null;
    }
  }
}
