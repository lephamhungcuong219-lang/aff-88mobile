// Việc với database của bài đo. Chạy TRONG container acme-api, schema test (DB_SCHEMA, ví dụ "perf"):
//   docker exec -w /app/apps/api acme-api node db-tools.mjs copy-keys      chép key Acme đang dùng được từ schema media
//   docker exec -w /app/apps/api acme-api node db-tools.mjs reset-library  xoá kho video (đợt sau phải tải lại từ đầu)
// Không bao giờ ghi vào schema media: từ chối chạy khi DB_SCHEMA trống hoặc là media.
import postgres from "postgres";
import { readFileSync, rmSync } from "node:fs";

const schema = process.env.DB_SCHEMA;
if (!schema || schema === "media") {
  console.error("DB_SCHEMA phải là schema riêng của bài đo (ví dụ perf), không phải media");
  process.exit(1);
}
const ssl = process.env.DB_SSL_CA ? { ca: readFileSync(process.env.DB_SSL_CA, "utf8") } : undefined;
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, ssl, connection: { search_path: schema } });

const cmd = process.argv[2];
if (cmd === "copy-keys") {
  const copied = await sql`
    insert into acme_keys (kind, label, sealed, hint, enabled)
    select kind, label, sealed, hint, true from media.acme_keys m
    where m.enabled and m.invalid_at is null
      and not exists (select 1 from acme_keys p where p.sealed = m.sealed)
    returning kind`;
  // key chép từ lần đo trước có thể đang nghỉ / bị đánh dấu hỏng: cho dùng lại
  await sql`update acme_keys set invalid_at = null, cooldown_until = null`;
  console.log("copied:", copied.map((r) => r.kind));
  console.log(await sql`select kind, hint from acme_keys order by kind`);
} else if (cmd === "reset-library") {
  const removed = await sql`delete from videos returning aweme_id`;
  rmSync(`${process.env.MEDIA_ROOT || "/data/media"}/library`, { recursive: true, force: true });
  console.log("library cleared:", removed.length, "videos");
} else {
  console.error("lệnh: copy-keys | reset-library");
  process.exit(1);
}
await sql.end();
