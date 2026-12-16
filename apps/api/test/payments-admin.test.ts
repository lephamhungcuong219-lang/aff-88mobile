import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { boot, dropSchema, type Api, type Client } from "./helpers.js";

const APIKEY = "sepay-test-key";

describe("webhook SePay", () => {
  let api: Api;
  let user: Client;
  before(async () => {
    api = await boot({ SEPAY_WEBHOOK_APIKEY: APIKEY });
    user = api.client();
    await user.login("payer@example.com");
  });
  after(async () => {
    await api.close();
    await dropSchema(api.schema);
  });

  const hook = (body: unknown, key = APIKEY) => api.client().post("/api/payments/sepay", body, { authorization: `Apikey ${key}` });

  it("sai khoá: 401, không ghi nhận", async () => {
    assert.equal((await hook({ id: 1 }, "sai")).status, 401);
    assert.equal((await api.client().post("/api/payments/sepay", { id: 1 })).status, 401);
    const rows = await api.sql`select count(*)::int as n from payment_events`;
    assert.equal(rows[0]!.n, 0);
  });

  it("chuyển khoản đúng mã đơn: đơn đã trả, ví được cộng; gửi lại cùng giao dịch: bỏ qua", async () => {
    const order = await user.post("/api/billing/topups", { amount: 50_000, method: "vietqr" });
    assert.ok(order.status < 300, JSON.stringify(order.body));
    const code: string = order.body.code;
    const before = (await user.get("/api/me")).body.wallet.paid as number;
    const payload = { id: 9001, transferType: "in", transferAmount: 50_000, content: `ACME ${code} chuyen tien`, referenceCode: "FT1" };
    const r = await hook(payload);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { success: true });
    const after = (await user.get("/api/me")).body.wallet.paid as number;
    assert.ok(after >= before + 50_000, `${before} -> ${after}`);
    const o = await user.get(`/api/billing/topups/${code}`);
    assert.equal(o.body.status, "paid");
    const dup = await hook(payload);
    assert.deepEqual(dup.body, { success: true, duplicate: true });
    assert.equal((await user.get("/api/me")).body.wallet.paid, after);
  });

  it("chuyển khoản không khớp đơn: ghi lại để admin xem, vẫn trả success", async () => {
    const r = await hook({ id: 9002, transferType: "in", transferAmount: 20_000, content: "khong co ma" });
    assert.deepEqual(r.body, { success: true });
    const [row] = await api.sql<{ status: string }[]>`select status from payment_events where external_id = '9002'`;
    assert.equal(row!.status, "unmatched");
  });
});

describe("cài đặt admin: hàng đợi", () => {
  let api: Api;
  let admin: Client;
  before(async () => {
    api = await boot({ PIPELINE_CONCURRENCY: "3" });
    admin = await api.admin();
  });
  after(async () => {
    await api.close();
    await dropSchema(api.schema);
  });

  it("số run chạy cùng lúc: kiểm tra giá trị, lưu, về mặc định", async () => {
    const sys0 = await admin.get("/api/acmeemca/kratos/system");
    assert.equal(sys0.status, 200);
    assert.equal(sys0.body.queue.concurrency, 3);
    assert.equal(sys0.body.queue.concurrencyDefault, 3);
    assert.ok(sys0.body.host.cpus > 0);
    assert.ok(sys0.body.recommendedConcurrency >= 1);
    for (const bad of [-1, 33, 1.5, "abc"]) {
      assert.equal((await admin.put("/api/acmeemca/kratos/settings", { pipelineConcurrency: bad })).status, 400, String(bad));
    }
    assert.equal((await admin.put("/api/acmeemca/kratos/settings", { pipelineConcurrency: 5 })).status, 200);
    assert.equal((await admin.get("/api/acmeemca/kratos/system")).body.queue.concurrency, 5);
    assert.equal((await admin.put("/api/acmeemca/kratos/settings", { pipelineConcurrency: null })).status, 200);
    assert.equal((await admin.get("/api/acmeemca/kratos/system")).body.queue.concurrency, 3);
    // nhật ký admin ghi lại thay đổi
    const [log] = await api.sql`select count(*)::int as n from admin_audit where action = 'settings.update'`;
    assert.equal(log!.n, 2);
  });

  it("% cảnh được bỏ sót khi dùng hết mọi cảnh: mặc định 10, kiểm tra giá trị, lưu, về mặc định", async () => {
    const url = "/api/acmeemca/kratos/settings";
    assert.equal((await admin.get(url)).body.unusedScenesPercent, 10);
    for (const bad of [-1, 101, "abc", true]) {
      assert.equal((await admin.put(url, { unusedScenesPercent: bad })).status, 400, String(bad));
    }
    const saved = await admin.put(url, { unusedScenesPercent: 15.5 });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.unusedScenesPercent, 15.5);
    assert.equal((await admin.get(url)).body.unusedScenesPercent, 15.5);
    assert.equal((await admin.put(url, { unusedScenesPercent: null })).body.unusedScenesPercent, 10);
  });

  it("gửi thử cảnh báo khi chưa cấu hình kênh: 400", async () => {
    assert.equal((await admin.post("/api/acmeemca/kratos/system/alerts/test")).status, 400);
  });

  it("route admin cần đăng nhập admin", async () => {
    const c = api.client();
    await c.login("not-admin@example.com");
    assert.notEqual((await c.get("/api/acmeemca/kratos/system")).status, 200);
  });
});
