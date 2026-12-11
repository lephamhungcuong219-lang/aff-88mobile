import path from "node:path";
import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { KEEP_DAYS_FREE, KEEP_DAYS_PACK, STORAGE_FREE_BYTES, STORAGE_PACK_BYTES, type StorageDto } from "@media/shared";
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

  static packActive(packUntil: Date | null, now = new Date()): boolean {
    return !!packUntil && packUntil.getTime() > now.getTime();
  }

  static quota(packUntil: Date | null): number {
    return STORAGE_FREE_BYTES + (StorageService.packActive(packUntil) ? STORAGE_PACK_BYTES : 0);
  }

  static keepDays(packUntil: Date | null): number {
    return StorageService.packActive(packUntil) ? KEEP_DAYS_PACK : KEEP_DAYS_FREE;
  }

  async summary(userId: number, packUntil: Date | null): Promise<StorageDto> {
    return {
      usedBytes: await this.usedBytes(userId),
      quotaBytes: StorageService.quota(packUntil),
      packUntil: packUntil?.toISOString() ?? null,
      keepDays: StorageService.keepDays(packUntil),
    };
  }
}
