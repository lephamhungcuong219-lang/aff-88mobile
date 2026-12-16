import { Injectable } from "@nestjs/common";
import { ACME_MONTHLY_CAP_DEFAULT } from "@media/shared";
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
  /**
   * "Dùng hết mọi cảnh" là cố gắng dùng hết: kế hoạch được bỏ sót các cảnh có tổng thời lượng tới chừng này % video gốc
   * (bước "Nấu các cảnh", REORDER_UNUSED_OK_PERCENT).
   */
  unusedScenesPercent: number;
}

/** Mặc định của unusedScenesPercent. */
export const UNUSED_SCENES_PERCENT_DEFAULT = 10;

const DEFAULTS: AppSettings = {
  acmeMonthlyCap: ACME_MONTHLY_CAP_DEFAULT,
  acmeKeysPaused: false,
  pipelineConcurrency: null,
  unusedScenesPercent: UNUSED_SCENES_PERCENT_DEFAULT,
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
      if (key === "unusedScenesPercent" && typeof value === "number" && value >= 0 && value <= 100) out.unusedScenesPercent = value;
      if (key === "pipelineConcurrency" && typeof value === "number" && Number.isInteger(value) && value >= 0) {
        out.pipelineConcurrency = Math.min(value, MAX_PIPELINE_CONCURRENCY);
      }
    }
    return out;
  }

  async set(patch: { [K in keyof AppSettings]?: AppSettings[K] | null }): Promise<AppSettings> {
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

  /** Chi phí AI ước tính của key Acme từ đầu tháng (giờ VN). */
  async acmeCostThisMonth(): Promise<number> {
    const [row] = await this.db.sql<{ n: string | null }[]>`
      select sum(acme_cost) as n from runs where finished_at >= ${vnMonthStart()}`;
    return Number(row?.n ?? 0);
  }

  async acmeKeysBusy(): Promise<boolean> {
    const s = await this.get();
    if (s.acmeKeysPaused) return true;
    // kho key thiếu loại key nào đang dùng được (hết, hỏng hết, hoặc đều đang nghỉ vì hết hạn mức)
    if (!(await this.acmeKeys.ready()).ok) return true;
    return (await this.acmeCostThisMonth()) >= s.acmeMonthlyCap;
  }
}
