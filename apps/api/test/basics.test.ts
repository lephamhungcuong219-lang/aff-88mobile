import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { GUIDE_KEYS } from "@media/shared";
import { MIGRATIONS } from "../src/db/migrations.js";
import { boot, dropSchema, type Api } from "./helpers.js";

describe("khởi động, migration, đăng nhập", () => {
  let api: Api;
  before(async () => {
    api = await boot();
  });
  after(async () => {
    await api.close();
    await dropSchema(api.schema);
  });

  it("chạy đủ mọi migration trên database trống", async () => {
    const rows = await api.sql<{ version: number }[]>`select version from schema_migrations order by version`;
    assert.deepEqual(rows.map((r) => r.version), MIGRATIONS.map((_, i) => i + 1));
    const cols = await api.sql<{ column_name: string }[]>`
      select column_name from information_schema.columns
      where table_schema = ${api.schema} and ((table_name = 'runs' and column_name = 'restarts') or (table_name = 'users' and column_name = 'max_active_runs'))`;
    assert.equal(cols.length, 2);
    const [t] = await api.sql`select to_regclass('system_events') as t`;
    assert.ok(t!.t);
  });

  it("boot lần hai trên cùng schema không chạy lại migration", async () => {
    const again = await boot({}, api.schema);
    const rows = await again.sql`select count(*)::int as n from schema_migrations`;
    assert.equal(rows[0]!.n, MIGRATIONS.length);
    await again.close();
  });

  it("GET /api/health báo database và hàng đợi", async () => {
    const r = await api.client().get("/api/health");
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { ok: true, db: true, queueLeader: false });
  });

  it("đăng nhập dev tạo tài khoản kèm ví miễn phí, /api/me trả về tài khoản", async () => {
    const c = api.client();
    const anon = await c.get("/api/me");
    assert.equal(anon.body.user, null);
    const id = await c.login("basics@example.com");
    const me = await c.get("/api/me");
    assert.equal(me.status, 200);
    assert.equal(Number(me.body.user.id), id);
    assert.ok(me.body.wallet.free > 0, "có credit miễn phí");
    // đăng nhập lại cùng email: cùng tài khoản
    assert.equal(await api.client().login("BASICS@example.com"), id);
  });

  it("route cần đăng nhập trả 401 khi chưa đăng nhập", async () => {
    const r = await api.client().get("/api/runs");
    assert.equal(r.status, 401);
  });

  it("đánh dấu đã xem hướng dẫn: chỉ nhận key hợp lệ", async () => {
    const c = api.client();
    await c.login("guides@example.com");
    const ok = await c.post(`/api/me/guides/${GUIDE_KEYS[0]}`);
    assert.equal(ok.status, 200);
    assert.ok(ok.body.user.guidesSeen.includes(GUIDE_KEYS[0]));
    const bad = await c.post("/api/me/guides/khong-co");
    assert.equal(bad.status, 400);
  });

  it("đăng nhập admin: sai mã 401, đúng mã vào được tổng quan", async () => {
    const wrong = await api.client().post("/api/acmeemca/kratos/login", { token: "sai" });
    assert.equal(wrong.status, 401);
    const admin = await api.admin();
    const o = await admin.get("/api/acmeemca/kratos/overview");
    assert.equal(o.status, 200);
    assert.equal(o.body.acme.acmeMonthlyCap, 500_000);
  });
});
