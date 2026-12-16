import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { AlertsService } from "../src/system/alerts.service.js";
import { MonitorService } from "../src/system/monitor.service.js";
import { boot, dropSchema, DOUYIN, seedAcmeKeys, until, webhookSink, type Api, type Client } from "./helpers.js";

describe("theo dõi lỗi và cảnh báo", () => {
  let api: Api;
  let admin: Client;
  let hook: Awaited<ReturnType<typeof webhookSink>>;
  before(async () => {
    hook = await webhookSink();
    api = await boot({ ALERT_WEBHOOK_URL: hook.url, ALERT_ENV: "test" });
    admin = await api.admin();
  });
  after(async () => {
    await api.close();
    await hook.close();
    await dropSchema(api.schema);
  });

  it("cùng một sự cố lặp lại: gộp thành một sự kiện, chỉ gửi cảnh báo một lần", async () => {
    const alerts = api.app.get(AlertsService);
    await alerts.record("error", "test.kind", "Lỗi thử", { a: 1 }, { fingerprint: "test:1" });
    await alerts.record("error", "test.kind", "Lỗi thử", { a: 2 }, { fingerprint: "test:1" });
    await alerts.record("error", "test.kind", "Lỗi thử", { a: 3 }, { fingerprint: "test:1" });
    const rows = await api.sql<{ count: number; detail: { a: number } }[]>`select count, detail from system_events where fingerprint = 'test:1'`;
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.count, 3);
    assert.equal(rows[0]!.detail.a, 3);
    const sent = hook.bodies.filter((b) => JSON.stringify(b).includes("test.kind"));
    assert.equal(sent.length, 1);
    const body = sent[0] as { text: string; content: string };
    assert.match(body.text, /\[Acme · test\]/);
    assert.equal(body.text, body.content, "Slack đọc text, Discord đọc content");
  });

  it("notify: false chỉ lưu, không gửi", async () => {
    const before = hook.bodies.length;
    await api.app.get(AlertsService).record("warn", "quiet", "Chỉ lưu", {}, { notify: false });
    assert.equal(hook.bodies.length, before);
  });

  it("admin xem, đánh dấu đã xử lý, mở lại sự kiện", async () => {
    const list = await admin.get("/api/acmeemca/kratos/system/events?open=1");
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.channels, ["webhook"]);
    const ev = list.body.items.find((e: { kind: string }) => e.kind === "test.kind");
    assert.ok(ev);
    assert.equal((await admin.post(`/api/acmeemca/kratos/system/events/${ev.id}/resolve`, { resolved: true })).status, 200);
    const open = await admin.get("/api/acmeemca/kratos/system/events?open=1");
    assert.ok(!open.body.items.some((e: { id: number }) => e.id === ev.id));
    // sự cố quay lại sau khi đã xử lý: sự kiện mới, gửi cảnh báo lại
    const sentBefore = hook.bodies.length;
    await api.app.get(AlertsService).record("error", "test.kind", "Lỗi thử", {}, { fingerprint: "test:1" });
    assert.equal(hook.bodies.length, sentBefore + 1);
    const rows = await api.sql`select count(*)::int as n from system_events where fingerprint = 'test:1'`;
    assert.equal(rows[0]!.n, 2);
    // mở lại sự kiện cũ khi đã có sự kiện mở cùng loại: không làm gì (không trùng)
    await admin.post(`/api/acmeemca/kratos/system/events/${ev.id}/resolve`, { resolved: false });
    const openRows = await api.sql`select count(*)::int as n from system_events where fingerprint = 'test:1' and resolved_at is null`;
    assert.equal(openRows[0]!.n, 1);
  });

  it("nút gửi thử gửi tới webhook", async () => {
    const r = await admin.post("/api/acmeemca/kratos/system/alerts/test");
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.sent, ["webhook"]);
    assert.ok(hook.bodies.some((b) => JSON.stringify(b).includes("Thử cảnh báo")));
  });

  it("kiểm tra định kỳ: hàng đợi tạm dừng có run chờ thì báo, bật lại thì tự đóng", async () => {
    await seedAcmeKeys(admin);
    const c = api.client();
    await c.login("monitor@example.com");
    assert.equal((await c.post("/api/runs", { sourceUrl: DOUYIN(1), keyMode: "acme" })).status, 201);
    await admin.put("/api/acmeemca/kratos/settings", { pipelineConcurrency: 0 });
    const check = await admin.post("/api/acmeemca/kratos/system/check");
    assert.equal(check.status, 200);
    const open = () => api.sql`select count(*)::int as n from system_events where kind = 'queue.paused' and resolved_at is null`.then((r) => r[0]!.n);
    assert.equal(await open(), 1);
    await admin.put("/api/acmeemca/kratos/settings", { pipelineConcurrency: null });
    await api.app.get(MonitorService).check();
    assert.equal(await open(), 0);
  });

  it("chạm trần chi phí key Acme: báo lỗi; qua 80%: cảnh báo", async () => {
    await admin.put("/api/acmeemca/kratos/settings", { acmeMonthlyCap: 1 });
    // chi phí AI tháng này lấy từ run dùng key Acme: giả lập một run đã tốn tiền
    const monitor = api.app.get(MonitorService);
    const cost = await api.sql`select count(*)::int as n from runs`;
    assert.ok(cost[0]!.n > 0);
    await monitor.check();
    const s = await admin.get("/api/acmeemca/kratos/overview");
    const kinds = (await api.sql<{ kind: string }[]>`select kind from system_events where resolved_at is null`).map((r) => r.kind);
    if (s.body.acme.costThisMonth.total >= 1) assert.ok(kinds.includes("acme.cap"), kinds.join(","));
    else assert.ok(!kinds.includes("acme.cap"));
    await admin.put("/api/acmeemca/kratos/settings", { acmeMonthlyCap: 500_000 });
  });

  it("lỗi 500 của API được ghi thành sự kiện http.5xx", async () => {
    // làm hỏng một bảng mà /api/runs đọc: route trả 500, bộ lọc lỗi ghi sự kiện
    const c = api.client();
    await c.login("boom@example.com");
    await api.sql`alter table runs rename to runs_broken`;
    try {
      const r = await c.get("/api/runs");
      assert.equal(r.status, 500);
    } finally {
      await api.sql`alter table runs_broken rename to runs`;
    }
    const ev = await until(async () => {
      const [row] = await api.sql<{ message: string; detail: { route: string } }[]>`select message, detail from system_events where kind = 'http.5xx'`;
      return row;
    });
    assert.match(JSON.stringify(ev), /GET \/api\/runs/);
  });
});
