// Chạy test API: Postgres riêng trong Docker (container acme-api-test-pg, cổng 55432), biên dịch, rồi node --test.
// Đã có Postgres khác: TEST_DATABASE_URL=postgres://... pnpm test (mỗi file test dùng một schema riêng, tự xoá).
// Chọn file: pnpm test -- dist-test/test/queue.test.js
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONTAINER = "acme-api-test-pg";
const PORT = 55432;

function sh(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts }).trim();
}

let url = process.env.TEST_DATABASE_URL;
if (!url) {
  const state = (() => {
    try {
      return sh("docker", ["inspect", "-f", "{{.State.Running}}", CONTAINER]);
    } catch {
      return null;
    }
  })();
  if (state === null) {
    console.log(`Tạo Postgres test (${CONTAINER}, cổng ${PORT})…`);
    sh("docker", ["run", "-d", "--name", CONTAINER, "-e", "POSTGRES_PASSWORD=test", "-p", `127.0.0.1:${PORT}:5432`, "postgres:17-alpine"]);
  } else if (state !== "true") {
    sh("docker", ["start", CONTAINER]);
  }
  for (let i = 0; ; i++) {
    const ok = spawnSync("docker", ["exec", CONTAINER, "pg_isready", "-U", "postgres", "-h", "127.0.0.1"]).status === 0;
    if (ok) break;
    if (i > 60) throw new Error("Postgres test không lên");
    await new Promise((r) => setTimeout(r, 500));
  }
  url = `postgres://postgres:test@127.0.0.1:${PORT}/postgres`;
}

rmSync(path.join(root, "dist-test"), { recursive: true, force: true });
const tsc = spawnSync(process.execPath, [path.join(root, "node_modules/typescript/bin/tsc"), "-p", "tsconfig.test.json"], { cwd: root, stdio: "inherit" });
if (tsc.status !== 0) process.exit(tsc.status ?? 1);

const dir = path.join(root, "dist-test/test");
const picked = process.argv.slice(2).filter((a) => a !== "--");
const files = picked.length ? picked : readdirSync(dir).filter((f) => f.endsWith(".test.js")).map((f) => path.join(dir, f));
if (!existsSync(dir) || !files.length) throw new Error("Không có file test");
// từng file một: các file dùng chung khoá hàng đợi (advisory lock) của cùng database
// TEST_COVERAGE=1 (pnpm test:coverage): đo coverage của mã nguồn (src/, theo source map về file .ts)
const coverage = process.env.TEST_COVERAGE
  ? ["--experimental-test-coverage", "--test-coverage-include=**/src/**", "--test-coverage-exclude=**/test/**", "--test-coverage-exclude=**/node_modules/**"]
  : [];
const run = spawnSync(process.execPath, ["--enable-source-maps", "--test", "--test-concurrency=1", ...coverage, ...files], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, TEST_DATABASE_URL: url },
});
process.exit(run.status ?? 1);
