// Chạy TRONG container acme-api (cần gói postgres và DATABASE_URL / DB_SSL_CA / DB_SCHEMA của nó):
//   docker exec -w /app/apps/api acme-api node runs-report.mjs 3,4,5
// In JSON: mỗi run và mỗi bước (bắt đầu, kết thúc, thời gian chạy, thời gian chờ suất trước bước).
import postgres from "postgres";
import { readFileSync } from "node:fs";

const schema = process.env.DB_SCHEMA || "media";
const ssl = process.env.DB_SSL_CA ? { ca: readFileSync(process.env.DB_SSL_CA, "utf8") } : undefined;
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false, ssl, connection: { search_path: schema } });
const ids = process.argv[2].split(",").map(Number);

const runs = await sql`
  select id, user_id, status, error_code, failed_step, created_at, started_at, finished_at, charged_videos, resumed_from
  from runs where id = any(${ids}) order by id`;
const steps = await sql`
  select run_id, step_key, step_order, status, attempts, started_at, finished_at, duration_ms
  from run_steps where run_id = any(${ids}) order by run_id, step_order`;

const out = runs.map((r) => {
  let prev = r.started_at;
  const list = steps
    .filter((s) => Number(s.run_id) === Number(r.id))
    .map((s) => {
      // chờ suất: từ lúc bước trước xong tới lúc bước này thật sự bắt đầu
      const wait = s.started_at && prev ? Math.max(0, (s.started_at - prev) / 1000) : null;
      if (s.finished_at) prev = s.finished_at;
      return {
        key: s.step_key,
        status: s.status,
        attempts: s.attempts,
        start: s.started_at,
        end: s.finished_at,
        dur: s.duration_ms === null ? null : s.duration_ms / 1000,
        wait,
      };
    });
  return {
    id: Number(r.id),
    user: Number(r.user_id),
    status: r.status,
    error: r.error_code,
    failedStep: r.failed_step,
    videos: r.charged_videos,
    resumedFrom: r.resumed_from ? Number(r.resumed_from) : null,
    created: r.created_at,
    started: r.started_at,
    finished: r.finished_at,
    total: r.finished_at ? (r.finished_at - r.created_at) / 1000 : null,
    steps: list,
  };
});
console.log(JSON.stringify(out));
await sql.end();
