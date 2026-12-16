import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, describe, it } from "node:test";
import { STEPS } from "@media/shared";
import { PipelineService } from "../src/pipeline/pipeline.service.js";
import { events, fakePostProcess, python } from "./fake-post-process.js";
import { boot, dropSchema, DOUYIN, seedAcmeKeys, until, type Api, type Client } from "./helpers.js";

/** Tạo run (server không chạy hàng đợi), coi như đã xong các bước trước `from`. */
async function createRun(api: Api, c: Client, n: number, from: string): Promise<{ id: number; job: string }> {
  const r = await c.post("/api/runs", { sourceUrl: DOUYIN(n), keyMode: "acme" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id: number = r.body.id;
  const aweme = `74000000000000000${String(n).padStart(2, "0")}`;
  await api.sql`update runs set context = ${api.sql.json({ awemeId: aweme, videoUrl: "https://example.com/v.mp4", musicUrl: "https://example.com/m.mp3" })} where id = ${id}`;
  const order = STEPS.findIndex((s) => s.key === from);
  await api.sql`update run_steps set status = 'success', finished_at = now() where run_id = ${id} and step_order < ${order}`;
  const [row] = await api.sql<{ job_id: string | null }[]>`select job_id from runs where id = ${id}`;
  return { id, job: row!.job_id ?? `run-${id}` };
}

describe("xếp lịch theo task: suất CPU xoay vòng theo người, bước AI không chờ CPU", () => {
  const apis: Api[] = [];
  const schemas: string[] = [];
  after(async () => {
    for (const a of apis) await a.close();
    for (const s of schemas) await dropSchema(s);
  });

  it("1 suất CPU, A có 3 task CPU, B gửi sau: A1 B1 A2 A3", async () => {
    const fake = fakePostProcess();
    const setup = await boot({ PIPELINE_WORKER: "0", MAX_ACTIVE_RUNS_PER_USER: "5" });
    apis.push(setup);
    schemas.push(setup.schema);
    await seedAcmeKeys(await setup.admin());
    const a = setup.client();
    const b = setup.client();
    await a.login("sched-a@example.com");
    await b.login("sched-b@example.com");
    const runsA = [await createRun(setup, a, 1, "download_media"), await createRun(setup, a, 2, "download_media"), await createRun(setup, a, 3, "download_media")];
    const runB = await createRun(setup, b, 4, "download_media");
    await setup.close();

    // B tải chậm hơn: tới lượt CPU khi task đầu của A đang chạy và hai task kia của A đã chờ sẵn
    const plan = {
      download_media: { extra: { [runB.job]: 1.5 } },
      split_video: { sleep: 3, exit: 1 },
    };
    const worker = await boot(
      { PIPELINE_WORKER: "1", PIPELINE_CONCURRENCY: "1", POST_PROCESS_ROOT: fake.root, PYTHON_BIN: python(), FAKE_LOG: fake.log, FAKE_PLAN: JSON.stringify(plan) },
      setup.schema,
    );
    apis.push(worker);
    await until(async () => {
      const [r] = await worker.sql<{ n: number }[]>`select count(*)::int as n from runs where status = 'failed'`;
      return r!.n === 4;
    }, 60_000);

    const ev = events(fake.log);
    const splits = ev.filter((e) => e.step === "split_video" && e.kind === "start").map((e) => e.job);
    const jobsA = runsA.map((r) => r.job);
    const dump = await worker.sql`select run_id, step_key, status, error_code, error_message from run_steps where status not in ('pending', 'success', 'skipped') order by run_id`;
    assert.equal(splits.length, 4, `${readFileSync(fake.log, "utf8")}\n${JSON.stringify(dump, null, 1)}`);
    assert.ok(jobsA.includes(splits[0]!), `task CPU đầu tiên là của A: ${splits.join(", ")} / A = ${jobsA.join(", ")}`);
    assert.equal(splits[1], runB.job, `B chen vào ngay sau task đầu của A: ${splits.join(", ")}`);
    assert.deepEqual(splits.slice(2), jobsA.filter((j) => j !== splits[0]), "hai task còn lại của A theo thứ tự run");
    // không bao giờ quá 1 task CPU cùng lúc
    let running = 0;
    for (const e of ev.filter((x) => x.step === "split_video").sort((x, y) => x.t - y.t)) {
      running += e.kind === "start" ? 1 : -1;
      assert.ok(running <= 1, "quá 1 task CPU cùng lúc");
    }
    // tải video (không chiếm CPU) chạy song song cả 4 run
    const downloads = ev.filter((e) => e.step === "download_media" && e.kind === "start");
    assert.equal(downloads.length, 4);
    // nhả khoá hàng đợi (advisory lock theo schema; nhả cho gọn) cho test sau
    await worker.close();
  });

  it("bước Gemini chạy trong khi CPU đầy; chờ CPU thì có vị trí; huỷ và tắt server khi đang chờ", async () => {
    const fake = fakePostProcess();
    const setup = await boot({ PIPELINE_WORKER: "0" });
    apis.push(setup);
    schemas.push(setup.schema);
    const admin = await setup.admin();
    await seedAcmeKeys(admin);
    const users = ["q", "p", "r", "s"].map(() => setup.client());
    for (const [i, c] of users.entries()) await c.login(`sched2-${i}@example.com`);
    const [cq, cp, cr, cs] = users as [Client, Client, Client, Client];
    const q = await createRun(setup, cq, 11, "split_video");
    const p = await createRun(setup, cp, 12, "gemini_reorder");
    const r = await createRun(setup, cr, 13, "split_video");
    const s = await createRun(setup, cs, 14, "split_video");
    await setup.close();

    const plan = { split_video: { sleep: 30, exit: 1 }, gemini_reorder: { sleep: 1, exit: 1 } };
    const worker = await boot(
      { PIPELINE_WORKER: "1", PIPELINE_CONCURRENCY: "1", POST_PROCESS_ROOT: fake.root, PYTHON_BIN: python(), FAKE_LOG: fake.log, FAKE_PLAN: JSON.stringify(plan) },
      setup.schema,
    );
    apis.push(worker);
    const w = { q: worker.client(), r: worker.client(), s: worker.client(), admin: await worker.admin() };
    await w.q.login("sched2-0@example.com");
    await w.r.login("sched2-2@example.com");
    await w.s.login("sched2-3@example.com");

    // một run giữ suất CPU, hai run chờ CPU
    const holder = await until(async () => {
      const rows = await worker.sql<{ run_id: string; status: string; waiting_for: string | null }[]>`
        select run_id, status, waiting_for from run_steps where step_key = 'split_video' and run_id in (${q.id}, ${r.id}, ${s.id})`;
      const runningRow = rows.find((x) => x.status === "running");
      return rows.filter((x) => x.waiting_for === "cpu").length === 2 && runningRow ? Number(runningRow.run_id) : null;
    }, 20_000).catch(async (err) => {
      const dump = await worker.sql`select r.id, r.status, s.step_key, s.status as st, s.waiting_for, s.error_message from runs r join run_steps s on s.run_id = r.id where s.status not in ('success', 'skipped') and (s.status <> 'pending' or s.waiting_for is not null)`;
      throw new Error(`${(err as Error).message}\n${JSON.stringify(dump)}\n${readFileSync(fake.log, "utf8")}`);
    });
    const waiters = [q, r, s].filter((x) => x.id !== holder);
    const client = (id: number) => (id === q.id ? w.q : id === r.id ? w.r : w.s);

    // bước Gemini của P không chờ CPU: chạy xong khi CPU vẫn đang bận
    await until(async () => events(fake.log).some((e) => e.step === "gemini_reorder" && e.kind === "end"), 20_000);
    const ev = events(fake.log);
    assert.ok(!ev.some((e) => e.step === "split_video" && e.kind === "end"), "Gemini xong trước khi task CPU đang chạy xong");
    assert.equal(ev.filter((e) => e.step === "split_video" && e.kind === "start").length, 1, "chỉ 1 task CPU chạy");
    void p;

    // vị trí chờ CPU của từng bước (người dùng) và bảng suất (admin)
    const positions: number[] = [];
    for (const x of waiters) {
      const res = await client(x.id).get(`/api/runs/${x.id}/queue`);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.queue.kind, "step");
      assert.equal(res.body.queue.step, "split_video");
      assert.equal(res.body.queue.resource, "cpu");
      positions.push(res.body.queue.position);
      const detail = await client(x.id).get(`/api/runs/${x.id}`);
      const split = detail.body.steps.find((st: { key: string }) => st.key === "split_video");
      assert.equal(split.waitingFor, "cpu");
      assert.equal(split.status, "pending");
      assert.equal(split.startedAt, null, "chưa nhận suất thì chưa tính là bắt đầu");
    }
    assert.deepEqual(positions.sort(), [1, 2]);
    const sys = await w.admin.get("/api/acmeemca/kratos/system");
    assert.equal(sys.status, 200);
    const cpu = sys.body.queue.pools.find((x: { resource: string }) => x.resource === "cpu");
    assert.equal(cpu.capacity, 1);
    assert.deepEqual(cpu.running.map((t: { runId: number }) => t.runId), [holder]);
    assert.deepEqual(cpu.waiting.map((t: { runId: number }) => t.runId).sort(), waiters.map((x) => x.id).sort());
    assert.ok(sys.body.queue.maxRuns >= 1);

    // tạm dừng (0 suất CPU) khi không còn run chưa nhận nhưng có bước đang chờ CPU: vẫn báo admin
    assert.equal((await w.admin.put("/api/acmeemca/kratos/settings", { pipelineConcurrency: 0 })).status, 200);
    await w.admin.post("/api/acmeemca/kratos/system/check");
    const paused = await worker.sql<{ n: number }[]>`select count(*)::int as n from system_events where kind = 'queue.paused' and resolved_at is null`;
    assert.equal(paused[0]!.n, 1, "tạm dừng mà có bước kẹt chờ CPU thì báo");
    await w.admin.put("/api/acmeemca/kratos/settings", { pipelineConcurrency: null });

    // server giữ lại hàng đợi (mất khoá rồi giữ lại): run đang chạy / đang chờ ngay trên server này không bị coi là mồ côi
    await (worker.app.get(PipelineService) as unknown as { recover(): Promise<void> }).recover();
    const kept = await worker.sql<{ id: string; status: string; restarts: number }[]>`select id, status, restarts from runs where id in (${holder}, ${waiters[0]!.id}, ${waiters[1]!.id})`;
    assert.ok(kept.every((x) => x.status === "running" && x.restarts === 0), JSON.stringify(kept));
    const marks = await worker.sql<{ n: number }[]>`select count(*)::int as n from run_steps where waiting_for = 'cpu'`;
    assert.equal(marks[0]!.n, 2, "dấu đang chờ CPU của run đang chạy ở đây được giữ");

    // huỷ một run đang chờ CPU: không bao giờ chạy bước đó, bỏ khỏi hàng
    const [cancelled, stays] = waiters as [{ id: number; job: string }, { id: number; job: string }];
    const c = await client(cancelled.id).post(`/api/runs/${cancelled.id}/cancel`);
    assert.ok(c.status < 300, JSON.stringify(c.body));
    await until(async () => {
      const [row] = await worker.sql<{ status: string }[]>`select status from runs where id = ${cancelled.id}`;
      return row!.status === "cancelled";
    }, 10_000);
    const [cs1] = await worker.sql<{ status: string; waiting_for: string | null }[]>`
      select status, waiting_for from run_steps where run_id = ${cancelled.id} and step_key = 'split_video'`;
    assert.equal(cs1!.status, "cancelled");
    assert.equal(cs1!.waiting_for, null);
    const after1 = await w.admin.get("/api/acmeemca/kratos/system");
    const cpu1 = after1.body.queue.pools.find((x: { resource: string }) => x.resource === "cpu");
    assert.deepEqual(cpu1.waiting.map((t: { runId: number }) => t.runId), [stays.id]);
    assert.equal((await client(stays.id).get(`/api/runs/${stays.id}/queue`)).body.queue.position, 1);

    // tắt server khi một run đang chờ CPU: run về hàng đợi, không còn dấu "đang chờ", không tính lần tự chạy tiếp
    await worker.close();
    const check = await boot({ PIPELINE_WORKER: "0" }, setup.schema);
    apis.push(check);
    const [run] = await check.sql<{ status: string; restarts: number }[]>`select status, restarts from runs where id = ${stays.id}`;
    assert.equal(run!.status, "queued");
    assert.equal(run!.restarts, 0);
    const [st] = await check.sql<{ status: string; waiting_for: string | null }[]>`
      select status, waiting_for from run_steps where run_id = ${stays.id} and step_key = 'split_video'`;
    assert.equal(st!.status, "pending");
    assert.equal(st!.waiting_for, null);
    const starts = events(fake.log).filter((e) => e.step === "split_video" && e.kind === "start").map((e) => e.job);
    assert.ok(!starts.includes(cancelled.job), "run đã huỷ không chạy bước CPU");
    assert.ok(!starts.includes(stays.job), "run đang chờ không chạy bước CPU");
  });
});
