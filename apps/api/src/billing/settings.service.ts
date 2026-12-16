import { Injectable } from "@nestjs/common";
import {
  ACME_APIFY_COST_PER_RUN,
  ACME_MONTHLY_CAP_DEFAULT,
  DEFAULT_GEMINI_PRICES,
  DEFAULT_USD_VND,
  geminiCostUsd,
  isGeminiPrice,
  type AcmeCostBreakdown,
  type GeminiPrices,
} from "@media/shared";
import { vnMonthStart } from "../common/time.js";
import { DbService } from "../db/db.service.js";
import { AcmeKeysService } from "../profiles/acme-keys.service.js";

export interface AppSettings {
  /** Trần chi phí AI (ước tính) của key Acme mỗi tháng, toàn hệ thống. */
  acmeMonthlyCap: number;
  /** Admin tạm tắt key của Acme. */
  acmeKeysPaused: boolean;
  /** Số run chạy cùng lúc (0 = tạm dừng hàng đợi). null = theo PIPELINE_CONCURRENCY của server. */
  pipelineConcurrency: number | null;
  /** Giá Gemini theo model (USD / 1 triệu token), gộp trên DEFAULT_GEMINI_PRICES. */
  geminiPrices: GeminiPrices;
  /** Tỉ giá quy chi phí Gemini (USD) ra đồng. */
  usdVnd: number;
}

const DEFAULTS: AppSettings = {
  acmeMonthlyCap: ACME_MONTHLY_CAP_DEFAULT,
  acmeKeysPaused: false,
  pipelineConcurrency: null,
  geminiPrices: DEFAULT_GEMINI_PRICES,
  usdVnd: DEFAULT_USD_VND,
};
/** Trần an toàn cho số run chạy cùng lúc đặt từ trang admin. */
export const MAX_PIPELINE_CONCURRENCY = 32;

/** Cài đặt vận hành chỉnh được từ trang admin (bảng app_settings). */
@Injectable()
export class SettingsService {
  constructor(
    private readonly db: DbService,
    private readonly acmeKeys: AcmeKeysService,
  ) {}

  async get(): Promise<AppSettings> {
    const rows = await this.db.sql<{ key: string; value: unknown }[]>`select key, value from app_settings`;
    const out = { ...DEFAULTS };
    for (const { key, value } of rows) {
      if (key === "acmeMonthlyCap" && typeof value === "number" && value >= 0) out.acmeMonthlyCap = value;
      if (key === "acmeKeysPaused" && typeof value === "boolean") out.acmeKeysPaused = value;
      if (key === "pipelineConcurrency" && typeof value === "number" && Number.isInteger(value) && value >= 0) {
        out.pipelineConcurrency = Math.min(value, MAX_PIPELINE_CONCURRENCY);
      }
      if (key === "usdVnd" && typeof value === "number" && value > 0) out.usdVnd = value;
      if (key === "geminiPrices" && value && typeof value === "object" && !Array.isArray(value)) {
        const prices: GeminiPrices = { ...DEFAULT_GEMINI_PRICES };
        for (const [model, price] of Object.entries(value)) if (isGeminiPrice(price)) prices[model] = price;
        out.geminiPrices = prices;
      }
    }
    return out;
  }

  async set(patch: Partial<AppSettings>): Promise<AppSettings> {
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) continue;
      if (value === null) {
        await this.db.sql`delete from app_settings where key = ${key}`;
        continue;
      }
      await this.db.sql`
        insert into app_settings (key, value, updated_at) values (${key}, ${this.db.sql.json(value as never)}, now())
        on conflict (key) do update set value = excluded.value, updated_at = now()`;
    }
    return this.get();
  }

  /** Chi phí AI của key Acme từ đầu tháng (giờ VN), đồng. */
  async acmeCostThisMonth(): Promise<number> {
    return (await this.acmeCostBreakdown()).total;
  }

  /**
   * Gemini: số token đo thật của mọi lần gọi bằng key Acme trong tháng (cả run lỗi, cả lần tự chạy lại) × giá hiện tại.
   * Apify: ước tính ACME_APIFY_COST_PER_RUN cho mỗi run key Acme kết thúc trong tháng.
   * Run kết thúc trong tháng mà không có số đo Gemini (chạy trước khi app đo): dùng acme_cost ước tính cũ.
   */
  async acmeCostBreakdown(): Promise<AcmeCostBreakdown> {
    const from = vnMonthStart();
    const [settings, models, [runs]] = await Promise.all([
      this.get(),
      this.db.sql<{ model: string; input: string; cached: string; output: string; thoughts: string }[]>`
        select model, sum(input_tokens) as input, sum(cached_tokens) as cached, sum(output_tokens) as output, sum(thought_tokens) as thoughts
        from gemini_usage where key_mode = 'acme' and created_at >= ${from} group by model`,
      this.db.sql<{ measured: string; legacy: string | null }[]>`
        select count(*) filter (where exists (select 1 from gemini_usage g where g.run_id = r.id)) as measured,
          sum(r.acme_cost) filter (where not exists (select 1 from gemini_usage g where g.run_id = r.id)) as legacy
        from runs r where r.key_mode = 'acme' and r.finished_at >= ${from}`,
    ]);
    let usd = 0;
    const unpriced: string[] = [];
    for (const m of models) {
      const cost = geminiCostUsd(
        { input: Number(m.input), cached: Number(m.cached), output: Number(m.output), thoughts: Number(m.thoughts) },
        settings.geminiPrices[m.model],
      );
      if (cost === null) unpriced.push(m.model);
      else usd += cost;
    }
    const gemini = Math.round(usd * settings.usdVnd);
    const apify = Number(runs?.measured ?? 0) * ACME_APIFY_COST_PER_RUN;
    const legacy = Number(runs?.legacy ?? 0);
    return { total: gemini + apify + legacy, gemini, apify, legacy, unpriced };
  }

  async acmeKeysBusy(): Promise<boolean> {
    const s = await this.get();
    if (s.acmeKeysPaused) return true;
    // kho key thiếu loại key nào đang dùng được (hết, hỏng hết, hoặc đều đang nghỉ vì hết hạn mức)
    if (!(await this.acmeKeys.ready()).ok) return true;
    return (await this.acmeCostThisMonth()) >= s.acmeMonthlyCap;
  }
}
