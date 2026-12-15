import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { boot, dropSchema, DOUYIN, seedAcmeKeys, until, type Api } from "./helpers.js";

/** Python của repo (.venv) hoặc của máy. */
function python(): string {
  const repo = path.resolve(import.meta.dirname, "../../../..");
  for (const p of [path.join(repo, ".venv/Scripts/python.exe"), path.join(repo, ".venv/bin/python")]) if (existsSync(p)) return p;
  return process.platform === "win32" ? "python" : "python3";
}

/**
 * Deploy / docker stop khi run đang chạy: server dừng bước đang chạy và đưa run về hàng đợi (không tính là huỷ,
 * không trừ tiền, không tính lần tự chạy tiếp). Bước post_process giả: gói post_process chỉ ngủ.
 */
describe("tắt server khi đang chạy run", () => {
  let schema = "";
  const apis: Api[] = [];
  after(async () => {
    for (const a of apis) await a.close();
    if (schema) await dropSchema(schema);
  });

  it("run đang chạy quay về hàng đợi, bước dở sẽ chạy lại", async () => {
    const fake = mkdtempSync(path.join(tmpdir(), "acme-fake-pp-"));
    mkdirSync(path.join(fake, "post_process"));
    writeFileSync(path.join(fake, "post_process", "__init__.py"), "import time\nprint('fake step', flush=True)\ntime.sleep(120)\n");

    const first = await boot({ PIPELINE_WORKER: "0" });
    apis.push(first);
    schema = first.schema;
    const admin = await first.admin();
    await seedAcmeKeys(admin);
    const c = first.client();
    await c.login("deploy@example.com");
    const r = await c.post("/api/runs", { sourceUrl: DOUYIN(7), keyMode: "acme" });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const id: number = r.body.id;
    // bỏ qua bước Apify (gọi mạng): coi như đã lấy xong thông tin video
    await first.sql`update runs set context = ${first.sql.json({ awemeId: "7400000000000000007" })} where id = ${id}`;
    await first.sql`update run_steps set status = 'success', finished_at = now() where run_id = ${id} and step_key = 'fetch_info'`;
    await first.close();

    const worker = await boot({ PIPELINE_WORKER: "1", PIPELINE_CONCURRENCY: "1", POST_PROCESS_ROOT: fake, PYTHON_BIN: python() }, schema);
    apis.push(worker);
    const step = await until(async () => {
      const [row] = await worker.sql<{ step_key: string }[]>`select step_key from run_steps where run_id = ${id} and status = 'running'`;
      return row?.step_key;
    }, 20_000);
    const [running] = await worker.sql`select status from runs where id = ${id}`;
    assert.equal(running!.status, "running");

    const t0 = Date.now();
    await worker.close();
    assert.ok(Date.now() - t0 < 15_000, "tắt nhanh, không đợi bước chạy xong");

    const check0 = await boot({ PIPELINE_WORKER: "0" }, schema);
    apis.push(check0);
    const [run] = await check0.sql<{ status: string; restarts: number; finished_at: Date | null }[]>`select status, restarts, finished_at from runs where id = ${id}`;
    assert.equal(run!.status, "queued");
    assert.equal(run!.restarts, 0, "tắt có kiểm soát không tính là lần tự chạy tiếp");
    assert.equal(run!.finished_at, null);
    const check = check0;
    const steps = await check.sql<{ step_key: string; status: string }[]>`select step_key, status from run_steps where run_id = ${id}`;
    assert.equal(steps.find((s) => s.step_key === "fetch_info")!.status, "success");
    assert.equal(steps.find((s) => s.step_key === step)!.status, "pending");
    const [charged] = await check.sql`select count(*)::int as n from ledger where run_id = ${id} and (paid_delta < 0 or free_delta < 0)`;
    assert.equal(charged!.n, 0);
  });
});
