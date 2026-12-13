import path from "node:path";
import type { Sql } from "postgres";
import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { KEEP_DAYS_FREE, KEEP_DAYS_PACK, STORAGE_FREE_BYTES, type StorageDto, type StoragePackDto, type StoragePlanId } from "@media/shared";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { DbService } from "../db/db.service.js";
import { sizeOf } from "../runs/job-files.js";

/**
 * Dung lượng của người dùng = tổng kích thước các thư mục job còn file của họ (đĩa local, chưa dùng GCS).
 * Kích thước được đo lại khi run kết thúc, khi dọn / xoá, và lưu ở `runs.storage_bytes`
 * (mọi run dùng chung một thư mục job mang cùng một số).
 */
@Injectable()
export class StorageService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
  ) {}

  jobDir(jobId: string): string {
    if (!/^[A-Za-z0-9_-]+$/.test(jobId)) throw new BadRequestException("Job id không hợp lệ");
    return path.join(this.config.jobsRoot, jobId);
  }

  /** Đo lại thư mục job và ghi cho mọi run dùng chung. */
  async refreshJob(jobId: string): Promise<number> {
    const bytes = await sizeOf(this.jobDir(jobId));
    await this.db.sql`update runs set storage_bytes = ${bytes} where job_id = ${jobId}`;
    return bytes;
  }

  async usedBytes(userId: number): Promise<number> {
    const [row] = await this.db.sql<{ n: string | null }[]>`
      select sum(b) as n from (
        select max(coalesce(storage_bytes, 0)) as b from runs
        where user_id = ${userId} and files_deleted_at is null group by job_id
      ) x`;
    return Number(row?.n ?? 0);
  }

  /** Các gói dung lượng còn hạn, hết hạn sớm nhất trước. */
  async activePacks(userId: number): Promise<StoragePackDto[]> {
    const rows = await this.db.sql<{ id: string; plan: StoragePlanId; bytes: string; starts_at: Date; expires_at: Date; granted: boolean }[]>`
      select id, plan, bytes, starts_at, expires_at, granted from storage_packs
      where user_id = ${userId} and starts_at <= now() and expires_at > now()
      order by expires_at, id`;
    return rows.map((r) => ({
      id: Number(r.id),
      plan: r.plan,
      bytes: Number(r.bytes),
      startsAt: r.starts_at.toISOString(),
      expiresAt: r.expires_at.toISOString(),
      granted: r.granted,
    }));
  }

  static quota(packs: Pick<StoragePackDto, "bytes">[]): number {
    return packs.reduce((n, p) => n + p.bytes, STORAGE_FREE_BYTES);
  }

  /** Số ngày giữ của video làm xong lúc này: 30 khi có gói còn hạn, không thì 7. */
  static keepDays(packs: unknown[]): number {
    return packs.length ? KEEP_DAYS_PACK : KEEP_DAYS_FREE;
  }

  async summary(userId: number): Promise<StorageDto> {
    const [usedBytes, packs] = await Promise.all([this.usedBytes(userId), this.activePacks(userId)]);
    return { usedBytes, quotaBytes: StorageService.quota(packs), packs, keepDays: StorageService.keepDays(packs) };
  }
}

/**
 * Hạn xoá mặc định của một run đã xong (dùng trong SQL, `r` là bảng runs): lúc xong + 30 ngày nếu lúc đó chủ run có gói
 * dung lượng còn hạn, không thì + 7 ngày. Chốt một lần khi run xong, mua hay hết gói sau đó không đổi.
 */
export function defaultKeepUntilSql(sql: Sql) {
  return sql`r.finished_at + make_interval(days => case
    when exists (select 1 from storage_packs p
                 where p.user_id = r.user_id and p.starts_at <= r.finished_at and p.expires_at > r.finished_at)
      then ${KEEP_DAYS_PACK}::int else ${KEEP_DAYS_FREE}::int end)`;
}
