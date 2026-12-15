import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { boot, dropSchema, DOUYIN, seedAcmeKeys, type Api, type Client } from "./helpers.js";

/** PIPELINE_WORKER=0: run chỉ nằm trong hàng đợi, không chạy thật. */
describe("giới hạn số lần chạy cùng lúc mỗi tài khoản, hàng đợi", () => {
  let api: Api;
  let admin: Client;
  let alice: Client;
  let bob: Client;
  let aliceId: number;
  let bobId: number;
  let n = 0;
  const create = (c: Client) => c.post("/api/runs", { sourceUrl: DOUYIN(++n), keyMode: "acme" });

  before(async () => {
    api = await boot({ MAX_ACTIVE_RUNS_PER_USER: "2" });
    admin = await api.admin();
    await seedAcmeKeys(admin);
    alice = api.client();
    bob = api.client();
    aliceId = await alice.login("alice@example.com");
    bobId = await bob.login("bob@example.com");
  });
  after(async () => {
    await api.close();
    await dropSchema(api.schema);
  });

  it("tạo được 2 run, run thứ 3 bị từ chối 429 E_TOO_MANY_RUNS", async () => {
    const a = await create(alice);
    assert.equal(a.status, 201, JSON.stringify(a.body));
    assert.equal(a.body.status, "queued");
    assert.equal((await create(alice)).status, 201);
    const third = await create(alice);
    assert.equal(third.status, 429);
    assert.equal(third.body.code, "E_TOO_MANY_RUNS");
    assert.equal(third.body.active, 2);
    assert.equal(third.body.limit, 2);
    // bị từ chối thì không giữ chỗ credit thêm
    const runs = await api.sql`select count(*)::int as n from runs where user_id = ${aliceId}`;
    assert.equal(runs[0]!.n, 2);
  });

  it("giới hạn tính riêng từng tài khoản", async () => {
    assert.equal((await create(bob)).status, 201);
  });

  it("huỷ một run đang chờ thì tạo lại được", async () => {
    const list = await alice.get("/api/runs");
    const queued = list.body.items.filter((r: { status: string }) => r.status === "queued");
    const id = queued[0].id;
    const availableBefore: number = (await alice.get("/api/me")).body.wallet.available;
    const c = await alice.post(`/api/runs/${id}/cancel`);
    assert.ok(c.status < 300, JSON.stringify(c.body));
    const after = await alice.get(`/api/runs/${id}`);
    assert.equal(after.body.status, "cancelled");
    assert.ok(after.body.steps.every((s: { status: string }) => s.status !== "pending" && s.status !== "running"));
    const runsQueued = await api.sql`select count(*)::int as n from runs where user_id = ${aliceId} and status = 'queued'`;
    assert.equal(runsQueued[0]!.n, 1);
    // huỷ khi chưa chạy: không trừ tiền
    const me = await alice.get("/api/me");
    assert.ok(me.body.wallet.available >= availableBefore, `${me.body.wallet.available} >= ${availableBefore}`);
    const [charged] = await api.sql`select count(*)::int as n from ledger where run_id = ${id} and (paid_delta < 0 or free_delta < 0)`;
    assert.equal(charged!.n, 0);
    assert.equal((await create(alice)).status, 201);
    assert.equal((await create(alice)).status, 429);
  });

  it("admin đặt mức riêng (VIP) cho một tài khoản, null = về mặc định", async () => {
    const bad = await admin.patch(`/api/acmeemca/kratos/users/${aliceId}`, { maxActiveRuns: 0 });
    assert.equal(bad.status, 400);
    const set = await admin.patch(`/api/acmeemca/kratos/users/${aliceId}`, { maxActiveRuns: 3 });
    assert.ok(set.status < 300, JSON.stringify(set.body));
    const detail = await admin.get(`/api/acmeemca/kratos/users/${aliceId}`);
    assert.equal(detail.body.user.maxActiveRuns, 3);
    assert.equal(detail.body.user.maxActiveRunsDefault, 2);
    assert.equal((await create(alice)).status, 201);
    const fourth = await create(alice);
    assert.equal(fourth.status, 429);
    assert.equal(fourth.body.limit, 3);
    await admin.patch(`/api/acmeemca/kratos/users/${aliceId}`, { maxActiveRuns: null });
    const reset = await admin.get(`/api/acmeemca/kratos/users/${aliceId}`);
    assert.equal(reset.body.user.maxActiveRuns, null);
  });

  it("hai yêu cầu cùng lúc không cùng lọt qua giới hạn", async () => {
    const c = api.client();
    const id = await c.login("race@example.com");
    const results = await Promise.all([create(c), create(c), create(c), create(c)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 201, 429, 429]);
    const [row] = await api.sql`select count(*)::int as n from runs where user_id = ${id}`;
    assert.equal(row!.n, 2);
  });

  it("vị trí trong hàng đợi: tài khoản đang có ít run chạy nhất được ưu tiên", async () => {
    // giả lập: alice đang có một run chạy, bob không có; run chờ của bob tạo sau vẫn đứng trước
    const [aliceQueued] = await api.sql<{ id: string }[]>`
      select id from runs where user_id = ${aliceId} and status = 'queued' order by id limit 1`;
    await api.sql`update runs set status = 'running', started_at = now() where id = ${aliceQueued!.id}`;
    const sys = await admin.get("/api/acmeemca/kratos/system");
    assert.equal(sys.status, 200);
    assert.equal(sys.body.queue.running.length, 1);
    const firstQueued = sys.body.queue.queued[0];
    assert.notEqual(firstQueued.userId, aliceId, "run đầu hàng đợi không phải của alice (đang có run chạy)");
    const [bobRun] = await api.sql<{ id: string }[]>`select id from runs where user_id = ${bobId} and status = 'queued' order by id limit 1`;
    const q = await bob.get(`/api/runs/${bobRun!.id}/queue`);
    assert.equal(q.status, 200);
    assert.ok(q.body.queue.position >= 1);
    // run không thuộc người gọi: không xem được
    assert.equal((await alice.get(`/api/runs/${bobRun!.id}/queue`)).status, 404);
    // run không đang chờ: queue = null
    const notQueued = await alice.get(`/api/runs/${aliceQueued!.id}/queue`);
    assert.equal(notQueued.body.queue, null);
  });
});
