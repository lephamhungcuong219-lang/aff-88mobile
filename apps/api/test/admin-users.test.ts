import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { boot, dropSchema, type Api, type Client } from "./helpers.js";

const ADM = "/api/acmeemca/kratos";

/** Admin → Người dùng: tìm, sửa, credit, gói dung lượng, phiên đăng nhập, key riêng, vào tài khoản. */
describe("admin quản lý người dùng", () => {
  let api: Api;
  let admin: Client;
  let user: Client;
  let id = 0;

  before(async () => {
    api = await boot();
    admin = await api.admin();
    user = api.client();
    id = await user.login("quanly@example.com");
  });
  after(async () => {
    await api.close();
    await dropSchema(api.schema);
  });

  it("tìm người dùng theo email / id, xem chi tiết", async () => {
    const all = await admin.get(`${ADM}/users?limit=10`);
    assert.equal(all.status, 200);
    assert.ok(all.body.total >= 1);
    const byEmail = await admin.get(`${ADM}/users?q=quanly`);
    assert.deepEqual(byEmail.body.items.map((u: { id: number }) => u.id), [id]);
    assert.equal(byEmail.body.items[0].runs, 0);
    const byId = await admin.get(`${ADM}/users?q=${id}`);
    assert.equal(byId.body.items[0].id, id);
    assert.equal((await admin.get(`${ADM}/users?q=khong-ai-ca`)).body.total, 0);
    const detail = await admin.get(`${ADM}/users/${id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.user.status, "active");
    assert.ok(detail.body.sessions.some((s: { active: boolean }) => s.active));
    assert.equal((await admin.get(`${ADM}/users/999999`)).status, 404);
  });

  it("sửa thông tin: kiểm tra từng trường", async () => {
    for (const bad of [{ name: "  " }, { status: "banned" }, { maxActiveRuns: 0 }, { maxActiveRuns: 51 }, { preferredKeys: "x" }, { createdAt: "không phải ngày" }]) {
      assert.equal((await admin.patch(`${ADM}/users/${id}`, bad)).status, 400, JSON.stringify(bad));
    }
    const ok = await admin.patch(`${ADM}/users/${id}`, {
      name: "  Người Thử  ", note: "khách VIP", preferredKeys: "own", termsAccepted: true, createdAt: "2026-01-01T00:00:00Z", maxActiveRuns: 4,
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.user.name, "Người Thử");
    assert.equal(ok.body.user.note, "khách VIP");
    assert.equal(ok.body.user.maxActiveRuns, 4);
    assert.ok(ok.body.user.termsAcceptedAt);
    const cleared = await admin.patch(`${ADM}/users/${id}`, { note: "", maxActiveRuns: "", termsAccepted: false });
    assert.equal(cleared.body.user.note, null);
    assert.equal(cleared.body.user.maxActiveRuns, null);
    assert.equal(cleared.body.user.termsAcceptedAt, null);
    assert.equal((await admin.patch(`${ADM}/users/999999`, { name: "x" })).status, 404);
  });

  it("credit: cấp / thu hồi cần pool, số và lý do; lượt miễn phí; cấp lại tuần", async () => {
    assert.equal((await admin.post(`${ADM}/users/${id}/credits`, { pool: "gold", amount: 1, note: "x" })).status, 400);
    assert.equal((await admin.post(`${ADM}/users/${id}/credits`, { pool: "paid", amount: "nhiều", note: "x" })).status, 400);
    assert.equal((await admin.post(`${ADM}/users/${id}/credits`, { pool: "paid", amount: 1000 })).status, 400, "thiếu lý do");
    const before = (await admin.get(`${ADM}/users/${id}`)).body.wallet;
    const granted = await admin.post(`${ADM}/users/${id}/credits`, { pool: "paid", amount: 20000, note: "bù lỗi" });
    assert.equal(granted.status, 200, JSON.stringify(granted.body));
    assert.equal(granted.body.paid, before.paid + 20000);
    const revoked = await admin.post(`${ADM}/users/${id}/credits`, { pool: "paid", amount: -5000, note: "cấp nhầm" });
    assert.equal(revoked.body.paid, before.paid + 15000);
    const detail = (await admin.get(`${ADM}/users/${id}`)).body;
    assert.ok(detail.ledger.some((l: { note: string | null }) => l.note === "bù lỗi"));
    // credit admin cấp tay tách khỏi tiền tự nạp (wallet.toppedUp chỉ là chuyển khoản)
    assert.deepEqual(detail.adminCredits, { granted: 20000, revoked: 5000 });
    assert.equal(detail.paidLeft.admin, 15000, "cấp 20k, thu hồi 5k, chưa tiêu");
    assert.equal(detail.paidLeft.user + detail.paidLeft.bonus + detail.paidLeft.admin, detail.wallet.paid, "cộng lại đúng số dư");
    assert.equal(detail.wallet.toppedUp, before.toppedUp, "cấp tay không tính vào tự nạp");
    const counts = (await admin.get(`${ADM}/overview`)).body.counts;
    assert.ok(counts.admin_granted >= 20000 && counts.admin_revoked >= 5000, JSON.stringify(counts));
    assert.equal(counts.paid_left_user + counts.paid_left_bonus + counts.paid_left_admin, counts.paid_balances, JSON.stringify(counts));

    assert.equal((await admin.post(`${ADM}/users/${id}/free-videos`, {})).status, 400);
    assert.equal((await admin.post(`${ADM}/users/${id}/free-videos`, { used: 1 })).status, 200);
    assert.equal((await admin.post(`${ADM}/users/${id}/weekly-reset`)).status, 200);
  });

  it("gói dung lượng: cấp rồi cho hết hạn", async () => {
    const pack = await admin.post(`${ADM}/users/${id}/storage-pack`, { plan: "1gb", days: 30 });
    assert.equal(pack.status, 200, JSON.stringify(pack.body));
    const listed = (await admin.get(`${ADM}/users?q=quanly`)).body.items[0];
    assert.ok(listed.packBytes > 0);
    assert.ok(listed.packUntil);
    assert.equal((await admin.post(`${ADM}/users/${id}/storage-pack`, { expire: true })).status, 200);
    assert.equal((await admin.get(`${ADM}/users?q=quanly`)).body.items[0].packBytes, 0);
  });

  it("key riêng của người dùng: đặt (kiểm tra giá trị), xoá", async () => {
    assert.equal((await admin.put(`${ADM}/users/${id}/keys/geminiApiKey`, { value: "" })).status, 400);
    assert.equal((await admin.put(`${ADM}/users/${id}/keys/geminiApiKey`, { value: "có khoảng trắng" })).status, 400);
    const set = await admin.put(`${ADM}/users/${id}/keys/geminiApiKey`, { value: "AIzaUserKey123" });
    assert.equal(set.status, 200, JSON.stringify(set.body));
    assert.match(JSON.stringify(set.body), /123/, "hiện gợi ý cuối key");
    assert.doesNotMatch(JSON.stringify(set.body), /AIzaUserKey123/, "không trả lại key đầy đủ");
    const del = await admin.req("DELETE", `${ADM}/users/${id}/keys/geminiApiKey`);
    assert.equal(del.status, 200);
    assert.doesNotMatch(JSON.stringify(del.body), /123/);
  });

  it("phiên đăng nhập: thu hồi một phiên, thu hồi hết; khoá tài khoản thì người dùng bị đăng xuất", async () => {
    assert.equal((await admin.req("DELETE", `${ADM}/sessions/999999`)).status, 404);
    const second = api.client();
    await second.login("quanly@example.com");
    const sessions = (await admin.get(`${ADM}/users/${id}`)).body.sessions.filter((s: { active: boolean }) => s.active);
    assert.ok(sessions.length >= 2);
    assert.equal((await admin.req("DELETE", `${ADM}/sessions/${sessions[0].id}`)).status, 200);
    assert.equal((await admin.req("DELETE", `${ADM}/sessions/${sessions[0].id}`)).status, 404, "đã thu hồi rồi");

    const all = await admin.post(`${ADM}/users/${id}/sessions/revoke`);
    assert.equal(all.status, 200);
    assert.ok(all.body.revoked >= 1);
    assert.equal((await user.get("/api/me")).body.user, null);
    assert.equal((await second.get("/api/me")).body.user, null);

    await user.login("quanly@example.com");
    assert.ok((await user.get("/api/me")).body.user);
    await admin.patch(`${ADM}/users/${id}`, { status: "disabled" });
    assert.equal((await user.get("/api/me")).body.user, null, "khoá tài khoản thu hồi mọi phiên");
    assert.equal((await admin.post(`${ADM}/users/${id}/impersonate`)).status, 400, "tài khoản khoá thì không vào được");
    await admin.patch(`${ADM}/users/${id}`, { status: "active" });
  });

  it("vào tài khoản người dùng: mở phiên của người đó", async () => {
    const helper = await api.admin();
    const r = await helper.post(`${ADM}/users/${id}/impersonate`);
    assert.equal(r.status, 200);
    const me = await helper.get("/api/me");
    assert.ok(me.body.user);
    assert.equal(Number(me.body.user.id), id);
    assert.equal((await admin.post(`${ADM}/users/999999/impersonate`)).status, 404);
  });
});
