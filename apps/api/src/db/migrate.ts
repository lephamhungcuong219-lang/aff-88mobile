/**
 * Chạy migration mà không khởi động API (không giữ hàng đợi, không chạy run):
 *   node apps/api/dist/db/migrate.js            chạy các migration chưa chạy
 *   node apps/api/dist/db/migrate.js --dry-run  chỉ liệt kê
 * Trong Docker: docker compose run --rm api node apps/api/dist/db/migrate.js
 * (API cũng tự chạy migration lúc khởi động; lệnh này để chạy trước khi deploy và xem kết quả.)
 */
import "reflect-metadata";
import { loadConfig, loadDotEnv } from "../config/config.js";
import { DbService } from "./db.service.js";
import { MIGRATIONS } from "./migrations.js";

loadDotEnv();
const config = loadConfig();
const db = new DbService(config);
const dryRun = process.argv.includes("--dry-run");
try {
  const exists = await db.sql<{ t: string | null }[]>`select to_regclass(${`"${db.schema}".schema_migrations`}) as t`;
  const done = exists[0]?.t
    ? new Set((await db.sql<{ version: number }[]>`select version from schema_migrations`).map((r) => r.version))
    : new Set<number>();
  const pending = MIGRATIONS.map((_, i) => i + 1).filter((v) => !done.has(v));
  console.log(`schema "${db.schema}": đã chạy ${done.size}/${MIGRATIONS.length}; chưa chạy: ${pending.length ? pending.join(", ") : "không có"}`);
  if (!dryRun && pending.length) {
    await db.onModuleInit();
    console.log(`Đã chạy migration ${pending.join(", ")}`);
  }
} finally {
  await db.onApplicationShutdown();
}
