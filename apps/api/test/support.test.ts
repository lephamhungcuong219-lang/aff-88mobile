import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { SUPPORT_MESSAGE_MAX } from "@media/shared";
import { boot, dropSchema, DOUYIN, seedAcmeKeys, type Api, type Client } from "./helpers.js";

const ADM = "/api/acmeemca/kratos";

/**
 * Hộp thư hỗ trợ: người dùng mở chủ đề / nhắn tiếp, admin trả lời trong cùng chủ đề, đếm tin chưa đọc hai phía,
 * và admin trả lời phản hồi (tab Phản hồi) thì lời trả lời thành tin nhắn trong chủ đề gắn với phản hồi đó.
 */
describe("hộp thư hỗ trợ", () => {
  let api: Api;
  let admin: Client;
  let user: Client;
  let other: Client;

  before(async () => {
    api = await boot();
    admin = await api.admin();
    await seedAcmeKeys(admin);
    user = api.client();
    other = api.client();
    await user.login("support@example.com");
    await other.login("support-other@example.com");
  });
  after(async () => {
    await api.close();
    await dropSchema(api.schema);
  });

  it("người dùng mở chủ đề, admin trả lời, chưa đọc hai phía, đóng rồi người dùng nhắn thì mở lại", async () => {
    assert.equal((await user.post("/api/support/threads", { body: "   " })).status, 400, "tin trống");
    assert.equal((await user.post("/api/support/threads", { body: "x".repeat(SUPPORT_MESSAGE_MAX + 1) })).status, 400);

    const created = await user.post("/api/support/threads", { body: "Mình nạp tiền rồi mà chưa thấy cộng vào ví, giúp mình với" });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const id: number = created.body.id;
    assert.equal(created.body.subject, "Mình nạp tiền rồi mà chưa thấy cộng vào ví, giúp mình với");
    assert.equal(created.body.feedback, null);
    assert.deepEqual(created.body.messages.map((m: { author: string }) => m.author), ["user"]);

    assert.equal((await other.get(`/api/support/threads/${id}`)).status, 404, "không xem chủ đề của người khác");
    assert.equal((await other.post(`/api/support/threads/${id}/messages`, { body: "x" })).status, 404);
    assert.equal((await other.get("/api/support/threads")).body.threads.length, 0);

    assert.equal((await admin.get(`${ADM}/support/unread`)).body.unread, 1);
    const inbox = await admin.get(`${ADM}/support/threads?status=open`);
    assert.equal(inbox.body.threads[0].id, id);
    assert.equal(inbox.body.threads[0].unread, 1);
    assert.equal(inbox.body.threads[0].user.email, "support@example.com");

    const opened = await admin.get(`${ADM}/support/threads/${id}`);
    assert.equal(opened.body.messages.length, 1);
    assert.equal((await admin.get(`${ADM}/support/unread`)).body.unread, 0, "admin mở chủ đề là đã đọc");

    const replied = await admin.post(`${ADM}/support/threads/${id}/messages`, { body: "Acme đã cộng 100.000đ vào ví của bạn." });
    assert.equal(replied.status, 200);
    assert.deepEqual(replied.body.messages.map((m: { author: string }) => m.author), ["user", "admin"]);

    const mine = await user.get("/api/support/threads");
    assert.equal(mine.body.unread, 1, "người dùng có 1 tin chưa đọc");
    assert.deepEqual(mine.body.threads[0].lastMessage, { author: "admin", body: "Acme đã cộng 100.000đ vào ví của bạn." });
    await user.get(`/api/support/threads/${id}`);
    assert.equal((await user.get("/api/support/threads")).body.unread, 0, "mở chủ đề là đã đọc");

    assert.equal((await admin.patch(`${ADM}/support/threads/${id}`, { status: "lạ" })).status, 400);
    assert.equal((await admin.patch(`${ADM}/support/threads/${id}`, { status: "closed" })).body.status, "closed");
    const again = await user.post(`/api/support/threads/${id}/messages`, { body: "Cảm ơn nhé" });
    assert.equal(again.status, 200);
    assert.equal(again.body.status, "open", "người dùng nhắn vào chủ đề đã đóng thì mở lại");

    const audit = await admin.get(`${ADM}/audit`);
    const actions = (audit.body.items ?? audit.body).map((a: { action: string }) => a.action);
    assert.ok(actions.includes("support.reply") && actions.includes("support.status"), JSON.stringify(actions));
  });

  it("admin trả lời phản hồi: thành tin trong chủ đề gắn với phản hồi, trả lời lại thì nối tiếp, trả lời trong chủ đề cập nhật phản hồi", async () => {
    const r = await user.post("/api/runs", { sourceUrl: DOUYIN(7), keyMode: "acme" });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const runId: number = r.body.id;
    await api.sql`update runs set status = 'success', finished_at = now() where id = ${runId}`;
    const fb = await user.post(`/api/runs/${runId}/feedback`, { ratings: { result: 3 }, message: "Chạy còn lỗi nhiều", trigger: "success_prompt" });
    assert.equal(fb.status, 201, JSON.stringify(fb.body));
    const before = (await user.get("/api/support/threads")).body.threads.length;

    await admin.patch(`${ADM}/feedback/${fb.body.id}`, { status: "seen" });
    assert.equal((await user.get("/api/support/threads")).body.threads.length, before, "chỉ đổi trạng thái: chưa có chủ đề");

    await admin.patch(`${ADM}/feedback/${fb.body.id}`, { reply: "Cảm ơn bạn, Acme đang xem lại run này." });
    await admin.patch(`${ADM}/feedback/${fb.body.id}`, { reply: "Cảm ơn bạn, Acme đang xem lại run này.", status: "resolved" });
    const list = await user.get("/api/support/threads");
    const thread = list.body.threads.find((t: { feedback: { id: number } | null }) => t.feedback?.id === fb.body.id);
    assert.ok(thread, "có chủ đề gắn với phản hồi");
    assert.equal(thread.subject, `Phản hồi về lần chạy #${runId}`);
    assert.deepEqual(thread.feedback, { ...thread.feedback, runId, trigger: "success_prompt", ratings: { result: 3 }, message: "Chạy còn lỗi nhiều" });
    assert.equal(thread.unread, 1, "lưu lại cùng lời trả lời không tạo tin trùng");

    const inbox = await admin.get(`${ADM}/feedback?status=resolved`);
    assert.equal(inbox.body.items.find((f: { id: number }) => f.id === fb.body.id).threadId, thread.id, "tab Phản hồi biết chủ đề");

    await admin.patch(`${ADM}/feedback/${fb.body.id}`, { reply: "Đã sửa lỗi, bạn chạy lại giúp mình nhé." });
    await admin.post(`${ADM}/support/threads/${thread.id}/messages`, { body: "Mình đã hoàn 7.000đ cho bạn." });
    const detail = await user.get(`/api/support/threads/${thread.id}`);
    assert.deepEqual(detail.body.messages.map((m: { body: string }) => m.body), [
      "Cảm ơn bạn, Acme đang xem lại run này.",
      "Đã sửa lỗi, bạn chạy lại giúp mình nhé.",
      "Mình đã hoàn 7.000đ cho bạn.",
    ]);
    const mine = await user.get(`/api/runs/${runId}/feedback`);
    assert.equal(mine.body[0].reply, "Mình đã hoàn 7.000đ cho bạn.", "thẻ chấm sao hiện lời trả lời mới nhất");
  });
});
