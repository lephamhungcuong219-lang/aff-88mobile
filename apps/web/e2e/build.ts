/**
 * Build bản web cho e2e vào .next-test (không đụng .next của `pnpm start` đang chạy).
 *   node e2e/build.ts                         → .next-test, gọi API thật qua API_URL (mặc định localhost:4000)
 *   node e2e/build.ts --demo                  → .next-e2e, gọi API giả ở localhost:4012 (e2e/fake-api-server.ts)
 * `next build` ghi đè next-env.d.ts theo thư mục build: giữ lại bản gốc.
 */
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const demo = process.argv.includes("--demo");
const env = {
  ...process.env,
  NEXT_DIST_DIR: demo ? ".next-e2e" : ".next-test",
  ...(demo ? { API_URL: "http://localhost:4012" } : {}),
};
const nextEnv = readFileSync("next-env.d.ts", "utf8");
try {
  execSync("pnpm build:shared", { stdio: "inherit" });
  execSync("pnpm exec next build", { stdio: "inherit", env });
} finally {
  writeFileSync("next-env.d.ts", nextEnv);
}
