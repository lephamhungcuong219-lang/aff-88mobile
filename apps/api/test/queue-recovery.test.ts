import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { boot, dropSchema, DOUYIN, seedAcmeKeys, until, type Api } from "./helpers.js";

/**
 * Server sập khi đang chạy run: lần khởi động sau, server giữ hàng đợi đưa run "running" (mồ côi) về hàng đợi để chạy
 * tiếp từ bước dở; quá PIPELINE_MAX_AUTO_RESUME lần thì đánh dấu gián đoạn. Run "queued" giữ nguyên.
 */
describe("hàng đợi sau khi khởi động lại", () => {
  let schema = "";
  const apis: Api[] = [];
  after(async () => {
    for (const a of apis) await a.close();
    if (schema) await dropSchema(schema);
  });

  it("chạy tiếp run dở, dừng run đã làm sập server quá số lần cho phép", async () => {
    // lần 1: chỉ API (không chạy run), tạo 3 run rồi giả lập trạng thái lúc server chết
    const first = await boot({ PIPELINE_WORKER: "0" });
    apis.push(first);
    schema = first.schema;
    const admin = await first.admin();
    await seedAcmeKeys(admin);
    // tạm dừng hàng đợi (0 run cùng lúc): server sau giữ hàng đợi nhưng không chạy thật bước nào
    assert.equal((await admin.put("/api/acmeemca/kratos/settings", { pipelineConcurrency: 0 })).status, 200);
    const ids: number[] = [];
    for (const email of ["r1@example.com", "r2@example.com", "r3@example.com"]) {
      const c = first.client();
      await c.login(email);
      const r = await c.post("/api/runs", { sourceUrl: DOUYIN(ids.length + 1), keyMode: "acme" });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      ids.push(r.body.id);
    }
    const [resumable, exhausted, waiting] = ids as [number, number, number];
    // run 1: đang chạy bước 2 khi server chết (bước 1 đã xong)
    const steps = await first.sql<{ step_key: string }[]>`select step_key from run_steps where run_id = ${resumable} order by step_order`;
    await first.sql`update runs set status = 'running', started_at = now(), current_step = ${steps[1]!.step_key} where id = ${resumable}`;
    await first.sql`update run_steps set status = 'success', finished_at = now() where run_id = ${resumable} and step_key = ${steps[0]!.step_key}`;
    await first.sql`update run_steps set status = 'running', started_at = now() where run_id = ${resumable} and step_key = ${steps[1]!.step_key}`;
    // run 2: đã tự chạy tiếp 2 lần rồi vẫn làm sập server
    await first.sql`update runs set status = 'running', started_at = now(), restarts = 2, current_step = ${steps[0]!.step_key} where id = ${exhausted}`;
    await first.sql`update run_steps set status = 'running', started_at = now() where run_id = ${exhausted} and step_key = ${steps[0]!.step_key}`;
    await first.close();

    // lần 2: server giữ hàng đợi
    const second = await boot({ PIPELINE_WORKER: "1" }, schema);
    apis.push(second);
    const status = (id: number) => second.sql<{ status: string; restarts: number }[]>`select status, restarts from runs where id = ${id}`.then((r) => r[0]!);
    await until(async () => (await status(exhausted)).status === "interrupted");

    const r1 = await status(resumable);
    assert.equal(r1.status, "queued", "run dở quay lại hàng đợi");
    assert.equal(r1.restarts, 1);
    const s1 = await second.sql<{ step_key: string; status: string }[]>`select step_key, status from run_steps where run_id = ${resumable} order by step_order`;
    assert.equal(s1[0]!.status, "success", "bước đã xong giữ nguyên");
    assert.equal(s1[1]!.status, "pending", "bước đang dở sẽ chạy lại");

    const r2 = await status(exhausted);
    assert.equal(r2.status, "interrupted");
    assert.equal((await status(waiting)).status, "queued", "run đang chờ giữ nguyên");

    // gián đoạn: có sự kiện hệ thống để admin biết
    const adminB = await second.admin();
    const events = await adminB.get("/api/acmeemca/kratos/system/events?open=1");
    assert.ok(events.body.items.some((e: { kind: string }) => e.kind === "run.interrupted"), JSON.stringify(events.body.items));
    const sys = await adminB.get("/api/acmeemca/kratos/system");
    assert.equal(sys.body.queue.leader, true);
    assert.equal(sys.body.queue.concurrency, 0);
    assert.deepEqual(sys.body.queue.queued.map((r: { id: number }) => r.id).sort(), [resumable, waiting].sort());
    const health = await second.client().get("/api/health");
    assert.equal(health.body.queueLeader, true);
  });

  it("chỉ một server giữ hàng đợi", async () => {
    const other = await boot({ PIPELINE_WORKER: "1" }, schema);
    apis.push(other);
    const health = await other.client().get("/api/health");
    assert.equal(health.body.queueLeader, false);
  });
});
