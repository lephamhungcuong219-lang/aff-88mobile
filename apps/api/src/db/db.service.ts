import { readFileSync } from "node:fs";
import { Inject, Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from "@nestjs/common";
import postgres, { type Sql } from "postgres";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { MIGRATIONS } from "./migrations.js";

/** Kết nối Postgres (Supabase) và tự chạy migration khi khởi động. */
@Injectable()
export class DbService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(DbService.name);
  readonly sql: Sql;
  readonly schema: string;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    const db = config.db;
    if (!/^[a-z_][a-z0-9_]*$/.test(db.schema)) throw new Error(`DB_SCHEMA không hợp lệ: ${db.schema}`);
    this.schema = db.schema;

    const ssl = db.ssl && db.sslCaFile
      ? { ca: readFileSync(db.sslCaFile, "utf8"), rejectUnauthorized: true }
      : undefined;
    const options = {
      max: db.poolSize,
      idle_timeout: 300,
      connect_timeout: 60,
      // Supabase Session pooler: không dùng prepared statement dùng chung giữa các kết nối
      prepare: false,
      ssl,
      // search_path để mọi câu lệnh dùng schema của app, không đụng tới schema n8n
      connection: { search_path: db.schema, application_name: "media-api" },
      onnotice: () => undefined,
    } as const;

    if (!db.url) throw new Error("Thiếu cấu hình database: đặt DATABASE_URL (Supabase → Connect → Session pooler) trong .env");
    this.sql = postgres(db.url, options);
  }

  async onModuleInit(): Promise<void> {
    const sql = this.sql;
    await sql.unsafe(`create schema if not exists "${this.schema}"`);
    await sql.unsafe(`create table if not exists "${this.schema}".schema_migrations (
      version int primary key, applied_at timestamptz not null default now())`);
    const done = new Set((await sql<{ version: number }[]>`select version from schema_migrations`).map((r) => r.version));
    for (const [index, statements] of MIGRATIONS.entries()) {
      const version = index + 1;
      if (done.has(version)) continue;
      await sql.begin(async (tx) => {
        await tx.unsafe(statements);
        await tx`insert into schema_migrations (version) values (${version})`;
      });
      this.logger.log(`Đã chạy migration ${version}`);
    }
  }

  /**
   * Đóng kết nối ở bước cuối cùng khi tắt server (sau beforeApplicationShutdown): hàng đợi còn cần DB để đưa
   * các run đang chạy về "chờ". Đóng ở onModuleDestroy thì DB đã đóng trước khi hàng đợi kịp lưu.
   */
  async onApplicationShutdown(): Promise<void> {
    await this.sql.end({ timeout: 5 });
  }
}
