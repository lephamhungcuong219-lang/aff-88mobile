import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { CANCEL_FEE_PER_GEMINI_STEP, FREE_CANCELS_PER_WEEK, GEMINI_STEPS } from "@media/shared";
import { boot, dropSchema, DOUYIN, seedAcmeKeys, type Api, type Client } from "./helpers.js";

/**
 * Phí huỷ (BillingService.settleCancel): người dùng huỷ sau khi có bước Gemini của chính run đã xong thì mất
 * CANCEL_FEE_PER_GEMINI_STEP mỗi bước, trừ FREE_CANCELS_PER_WEEK lần mỗi tuần. PIPELINE_WORKER=0: run nằm trong hàng
 * đợi, trạng thái các bước đặt thẳng vào DB rồi huỷ qua API.
 */
describe("phí huỷ run", () => {
  let api: Api;
  let admin: Client;
  let user: Client;
  let n = 500;

  before(async () => {
    api = await boot({ MAX_ACTIVE_RUNS_PER_USER: "5" });
    admin = await api.admin();
    await seedAcmeKeys(admin);
    user = api.client();
    await user.login("cancel-fee@example.com");
  });
  after(async () => {
    await api.close();
    await dropSchema(api.schema);
  });

  /** Run đang chờ, `done` bước Gemini đầu đã xong với trạng thái `status`. */
  async function queued(done: number, status = "success"): Promise<number> {
    const r = await user.post("/api/runs", { sourceUrl: DOUYIN(++n), keyMode: "acme" });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const keys = GEMINI_STEPS.slice(0, done) as string[];
    await api.sql`update run_steps set status = ${status}, finished_at = now() where run_id = ${r.body.id} and step_key = any(${keys}::text[])`;
    return r.body.id;
  }
  const wallet = async () => (await user.get("/api/me")).body.wallet;

  it("2 lượt miễn phí mỗi tuần, sau đó trừ 1.500đ mỗi bước Gemini đã xong", async () => {
    const start = await wallet();
    assert.equal(start.freeCancelsLeft, FREE_CANCELS_PER_WEEK);

    // chưa có bước Gemini nào xong: không mất gì, không dùng lượt miễn phí
    const none = await user.post(`/api/runs/${await queued(0)}/cancel`);
    assert.equal(none.status, 200);
    assert.equal(none.body.billing.charged, 0);
    assert.equal(none.body.billing.cancelGeminiSteps, 0);
    assert.equal((await wallet()).freeCancelsLeft, 2);

    // bước Gemini dùng lại kết quả lần trước (reused) không tính
    const reused = await user.post(`/api/runs/${await queued(3, "reused")}/cancel`);
    assert.equal(reused.body.billing.cancelGeminiSteps, 0);
    assert.equal((await wallet()).freeCancelsLeft, 2);

    const first = await user.post(`/api/runs/${await queued(2)}/cancel`);
    assert.equal(first.body.status, "cancelled");
    assert.equal(first.body.billing.charged, 0);
    assert.equal(first.body.billing.cancelFree, true);
    assert.equal(first.body.billing.cancelGeminiSteps, 2);
    assert.equal((await wallet()).freeCancelsLeft, 1);

    const second = await user.post(`/api/runs/${await queued(1)}/cancel`);
    assert.equal(second.body.billing.cancelFree, true);
    assert.equal((await wallet()).freeCancelsLeft, 0);

    const third = await user.post(`/api/runs/${await queued(3)}/cancel`);
    assert.equal(third.body.billing.cancelFree, false);
    assert.equal(third.body.billing.charged, 3 * CANCEL_FEE_PER_GEMINI_STEP);
    const after = await wallet();
    assert.equal(after.balance, start.balance - 3 * CANCEL_FEE_PER_GEMINI_STEP);
    assert.equal(after.held, 0, "nhả hết giữ chỗ");

    const txs = await user.get("/api/billing/transactions?group=run&limit=50");
    assert.equal(txs.status, 200, JSON.stringify(txs.body));
    const tx = txs.body.items.find((t: { runId: number; kind: string }) => t.runId === third.body.id);
    assert.equal(tx.kind, "run_cancel");
    assert.equal(tx.amount, -3 * CANCEL_FEE_PER_GEMINI_STEP);
    assert.equal(tx.meta.geminiSteps, 3);

    // admin hoàn được phí huỷ
    const refund = await admin.post(`/api/acmeemca/kratos/runs/${third.body.id}/refund`, { note: "thử" });
    assert.equal(refund.status, 200, JSON.stringify(refund.body));
    assert.equal((await wallet()).balance, start.balance);
  });

  it("admin huỷ: không tính phí, không dùng lượt", async () => {
    const id = await queued(3);
    const r = await admin.post(`/api/acmeemca/kratos/runs/${id}/cancel`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.billing.charged, 0);
    assert.equal(r.body.billing.cancelGeminiSteps, null);
  });

  it("key của người dùng: không tính phí, không dùng lượt", async () => {
    const id = await queued(3);
    await api.sql`update runs set key_mode = 'own' where id = ${id}`; // tránh phải nhập key thật
    const before = await wallet();
    const c = await user.post(`/api/runs/${id}/cancel`);
    assert.equal(c.body.billing.charged, 0);
    assert.equal(c.body.billing.cancelGeminiSteps, null);
    const after = await wallet();
    assert.equal(after.freeCancelsLeft, before.freeCancelsLeft);
    assert.equal(after.balance, before.balance);
  });

    it("lượt miễn phí làm mới mỗi tuần", async () => {
    await api.sql`update runs set finished_at = now() - interval '8 days' where cancel_free`;
    assert.equal((await wallet()).freeCancelsLeft, FREE_CANCELS_PER_WEEK);
    const r = await user.post(`/api/runs/${await queued(1)}/cancel`);
    assert.equal(r.body.billing.cancelFree, true);
    assert.equal(r.body.billing.charged, 0);
  });
});
