import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { RATE_RULES, RateCounter, type RateRule } from "../src/system/rate-limit.guard.js";
import { boot, dropSchema, type Api } from "./helpers.js";

describe("RateCounter (cửa sổ cố định)", () => {
  const rule: RateRule = { name: "t", match: /^/, limit: 3, windowMs: 60_000 };

  it("cho qua tới giới hạn, chặn từ lần vượt và báo số giây phải đợi", () => {
    const c = new RateCounter();
    const t0 = 1_000_000;
    assert.equal(c.take("ip", rule, t0), null);
    assert.equal(c.take("ip", rule, t0 + 1), null);
    assert.equal(c.take("ip", rule, t0 + 2), null);
    assert.equal(c.take("ip", rule, t0 + 30_000), 30);
    assert.equal(c.take("ip", rule, t0 + 59_500), 1);
  });

  it("hết cửa sổ thì đếm lại; mỗi khoá đếm riêng", () => {
    const c = new RateCounter();
    for (let i = 0; i < 4; i++) c.take("a", rule, 0);
    assert.notEqual(c.take("a", rule, 1), null);
    assert.equal(c.take("b", rule, 1), null);
    assert.equal(c.take("a", rule, 60_000), null);
  });

  it("quy tắc OTP chặt hơn quy tắc chung", () => {
    const otp = RATE_RULES.find((r) => r.name === "otp-start")!;
    assert.ok(otp.match.test("POST /api/auth/otp/start"));
    assert.ok(otp.limit <= 10);
  });
});

describe("RATE_LIMIT=1 qua HTTP", () => {
  let api: Api;
  before(async () => {
    api = await boot({ RATE_LIMIT: "1" });
  });
  after(async () => {
    await api.close();
    await dropSchema(api.schema);
  });

  it("gửi mã OTP quá nhiều lần từ một IP: 429 E_TOO_MANY_REQUESTS kèm Retry-After", async () => {
    const otp = RATE_RULES.find((r) => r.name === "otp-start")!;
    const c = api.client();
    const ip = { "x-forwarded-for": "203.0.113.7" };
    for (let i = 0; i < otp.limit; i++) {
      const r = await c.post("/api/auth/otp/start", { phone: "0912345678" }, ip);
      // dịch vụ OTP có giới hạn gửi lại của riêng nó (cũng 429), chỉ kiểm tra giới hạn theo IP ở đây
      assert.notEqual(r.body?.code, "E_TOO_MANY_REQUESTS", `lần ${i + 1}`);
    }
    const blocked = await c.post("/api/auth/otp/start", { phone: "0912345678" }, ip);
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.code, "E_TOO_MANY_REQUESTS");
    assert.ok(blocked.body.retryAfterS > 0);
    assert.equal(blocked.headers.get("retry-after"), String(blocked.body.retryAfterS));
    // IP khác vẫn dùng được
    const other = await c.post("/api/auth/otp/start", { phone: "0987654321" }, { "x-forwarded-for": "203.0.113.8" });
    assert.notEqual(other.body?.code, "E_TOO_MANY_REQUESTS");
  });

  it("đăng nhập admin sai nhiều lần bị chặn", async () => {
    const c = api.client();
    const ip = { "x-forwarded-for": "203.0.113.20" };
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await c.post("/api/acmeemca/kratos/login", { token: "sai" }, ip)).status);
    assert.equal(statuses.slice(0, 10).every((s) => s === 401), true, statuses.join(","));
    assert.equal(statuses[11], 429);
  });

  it("health check và webhook thanh toán không bị giới hạn", async () => {
    const c = api.client();
    const ip = { "x-forwarded-for": "203.0.113.30" };
    for (let i = 0; i < 30; i++) assert.equal((await c.get("/api/health", ip)).status, 200);
    for (let i = 0; i < 25; i++) assert.notEqual((await c.post("/api/payments/sepay", {}, ip)).status, 429);
  });
});
