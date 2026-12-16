import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BillingService } from "../src/billing/billing.service.js";
import { cohorts, median, summarize } from "../src/admin/metrics.service.js";
import { boot, dropSchema, DOUYIN, seedAcmeKeys, type Api, type Client } from "./helpers.js";

const ADM = "/api/acmeemca/kratos";
const DAY = 86_400_000;
const NOW = Date.parse("2026-12-15T05:00:00Z");
const ago = (days: number, base = NOW) => new Date(base - days * DAY);

/** Người dùng giả cho phần tính toán (không cần database). */
function u(p: { age: number; video?: number | null; w1?: boolean; w2?: boolean; exhausted?: number | null; paid?: number | null }) {
  const created = ago(p.age);
  const at = (d: number | null | undefined) => (d === null || d === undefined ? null : new Date(created.getTime() + d * DAY));
  return { created_at: created, first_video_at: at(p.video), ran_w1: p.w1 ?? false, ran_w2: p.w2 ?? false, free_exhausted_at: at(p.exhausted), first_paid_at: at(p.paid) };
}

describe("chỉ số MVP: cách tính", () => {
  it("trung vị", () => {
    assert.equal(median([]), null);
    assert.equal(median([3, 1, 2]), 2);
    assert.equal(median([4, 1, 2, 3]), 2.5);
  });

  it("kích hoạt chỉ tính người đủ 7 ngày, video phải xong trong 7 ngày đầu", () => {
    const s = summarize(
      [
        u({ age: 20, video: 0.5 }), // kích hoạt
        u({ age: 20, video: 9 }), // video đầu ở ngày 9: không tính là kích hoạt
        u({ age: 8 }), // không có video
        u({ age: 3, video: 1 }), // chưa đủ 7 ngày: chờ, đã có video
        u({ age: 2 }), // chưa đủ 7 ngày
      ],
      NOW,
    );
    assert.deepEqual([s.activation.hit, s.activation.of, s.activation.pending, s.activation.pendingActivated], [1, 3, 2, 1]);
    assert.equal(s.activation.rate, 1 / 3);
    assert.equal(s.activation.medianHoursToFirstVideo, 24, "trung vị của 12 giờ, 1 ngày, 9 ngày");
  });

  it("quay lại: người chạy tuần 1, đủ 14 ngày, có chạy ở ngày 8–14", () => {
    const s = summarize([u({ age: 30, w1: true, w2: true }), u({ age: 30, w1: true }), u({ age: 30, w2: true }), u({ age: 10, w1: true, w2: true })], NOW);
    assert.deepEqual([s.retention.hit, s.retention.of, s.retention.pending], [1, 2, 1]);
  });

  it("trả tiền: trong số người hết miễn phí; người nạp trước khi hết đếm riêng", () => {
    const s = summarize(
      [
        u({ age: 30, exhausted: 5, paid: 7 }),
        u({ age: 30, exhausted: 5, paid: 6 }),
        u({ age: 30, exhausted: 5 }),
        u({ age: 30, exhausted: 5 }),
        u({ age: 30, paid: 1 }), // nạp khi chưa hết miễn phí
        u({ age: 30 }),
      ],
      NOW,
    );
    assert.deepEqual([s.payment.hit, s.payment.of], [2, 4]);
    assert.equal(s.payment.rate, 0.5);
    assert.equal(s.payment.paidBeforeLimit, 1);
    assert.equal(s.payment.medianDaysToPay, 1.5);
    assert.deepEqual([s.payment.ofSignups.hit, s.payment.ofSignups.of], [3, 6]);
  });

  it("không có ai: tỉ lệ null, không chia cho 0", () => {
    const s = summarize([], NOW);
    assert.equal(s.activation.rate, null);
    assert.equal(s.retention.rate, null);
    assert.equal(s.payment.rate, null);
    assert.equal(s.activation.medianHoursToFirstVideo, null);
  });

  it("chia theo tuần đăng ký giờ VN (thứ Hai), mới nhất trước; tuần còn mới đánh dấu", () => {
    const sun = Date.parse("2026-11-29T16:30:00Z"); // 23:30 Chủ nhật 29/11 giờ VN → tuần 23/11
    const mon = Date.parse("2026-11-29T17:30:00Z"); // 00:30 thứ Hai 30/11 giờ VN → tuần 30/11
    const list = [
      { ...u({ age: 0 }), created_at: new Date(sun) },
      { ...u({ age: 0 }), created_at: new Date(mon) },
      { ...u({ age: 0 }), created_at: new Date(mon + DAY) },
      u({ age: 60, video: 1 }),
    ];
    const c = cohorts(list, NOW);
    assert.deepEqual(c.map((x) => [x.week, x.signups]), [["2026-11-30", 2], ["2026-11-23", 1], ["2026-10-12", 1]]);
    assert.deepEqual(c.map((x) => x.immature), [true, false, false]);
    assert.equal(c[2]!.activation.rate, 1);
  });
});

describe("chỉ số MVP: API admin", () => {
  let api: Api;
  let admin: Client;

  before(async () => {
    api = await boot();
    admin = await api.admin();
    await seedAcmeKeys(admin);
  });
  after(async () => {
    await api.close();
    await dropSchema(api.schema);
  });

  /** Tạo người dùng đăng ký `days` ngày trước. */
  async function user(email: string, days: number): Promise<number> {
    const id = await api.client().login(email);
    await api.sql`update users set created_at = now() - ${days} * interval '1 day' where id = ${id}`;
    return id;
  }
  async function video(userId: number, daysAfterSignup: number, videos = 1) {
    await api.sql`
      insert into runs (status, source_url, user_id, key_mode, created_at, finished_at, charged_videos, charged_amount)
      select 'success', 'https://www.douyin.com/video/1', id, 'acme', created_at + ${daysAfterSignup} * interval '1 day',
        created_at + ${daysAfterSignup} * interval '1 day' + interval '5 minutes', ${videos}, 0
      from users where id = ${userId}`;
  }
  async function paid(userId: number) {
    await api.sql`insert into topup_orders (code, user_id, amount, method, status, expires_at, paid_at)
      values (${"T" + userId}, ${userId}, 50000, 'bank', 'paid', now(), now())`;
  }

  it("tính từ dữ liệu thật; tài khoản nội bộ không tính; lọc theo khoảng đăng ký", async () => {
    const a = await user("a@example.com", 20);
    await video(a, 0, 3);
    await video(a, 9); // quay lại tuần 2
    const b = await user("b@example.com", 20);
    await video(b, 2);
    await api.sql`update users set free_exhausted_at = now() - interval '5 days' where id = ${b}`;
    await paid(b);
    const c = await user("c@example.com", 20); // không làm gì
    await api.sql`update users set free_exhausted_at = now() - interval '3 days' where id = ${c}`;
    const old = await user("old@example.com", 200);
    await video(old, 1);
    const staff = await user("staff@example.com", 20);
    await video(staff, 0);
    assert.equal((await admin.patch(`${ADM}/users/${staff}`, { internal: "có" })).status, 400);
    const marked = await admin.patch(`${ADM}/users/${staff}`, { internal: true });
    assert.equal(marked.body.user.internal, true);

    const m = (await admin.get(`${ADM}/metrics?period=90`)).body;
    assert.equal(m.period, "90");
    assert.equal(m.signups, 3, "không tính người đăng ký 200 ngày trước và tài khoản nội bộ");
    assert.equal(m.internalUsers, 1);
    assert.deepEqual([m.activation.hit, m.activation.of], [2, 3]);
    assert.deepEqual([m.retention.hit, m.retention.of], [1, 2]);
    assert.deepEqual([m.payment.hit, m.payment.of], [1, 2]);
    assert.equal(m.cohorts.reduce((n: number, c: { signups: number }) => n + c.signups, 0), 3);

    const all = (await admin.get(`${ADM}/metrics?period=all`)).body;
    assert.equal(all.signups, 4);
    assert.equal((await admin.get(`${ADM}/metrics?period=lung-tung`)).body.period, "90", "khoảng sai: về mặc định");

    const cand = (await admin.get(`${ADM}/metrics/candidates`)).body as { userId: number; videos: number; paid: boolean }[];
    assert.deepEqual(cand.map((x) => x.userId), [a, b, old], "nhiều video nhất trước; không có người chưa có video / nội bộ");
    assert.equal(cand[0]!.videos, 4);
    assert.equal(cand[1]!.paid, true);
  });

  it("ghi chép phỏng vấn: kiểm tra dữ liệu, tóm tắt theo lần gần nhất của mỗi người, xoá", async () => {
    const [a] = await api.sql<{ id: string }[]>`select id from users where email = 'a@example.com'`;
    const [b] = await api.sql<{ id: string }[]>`select id from users where email = 'b@example.com'`;
    const [staff] = await api.sql<{ id: string }[]>`select id from users where email = 'staff@example.com'`;
    const post = (body: Record<string, unknown>) => admin.post(`${ADM}/metrics/interviews`, body);
    assert.equal((await post({ userId: a!.id, channel: "fax", views: 1 })).status, 400);
    assert.equal((await post({ userId: a!.id, channel: "zalo", views: -1 })).status, 400);
    assert.equal((await post({ userId: a!.id, channel: "zalo", penalized: "có" })).status, 400);
    assert.equal((await post({ userId: a!.id, channel: "zalo" })).status, 400, "không ghi gì");
    assert.equal((await post({ userId: 999999, channel: "zalo", views: 1 })).status, 404);

    const first = await post({ userId: a!.id, channel: "phone", views: 1000, orders: 0, penalized: false, note: "  thử  " });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(first.body.note, "thử");
    await post({ userId: a!.id, channel: "zalo", views: 5000, orders: 3 }); // lần sau: chưa hỏi về bị phạt
    await post({ userId: b!.id, channel: "zalo", views: 200, penalized: true });
    await post({ userId: staff!.id, channel: "zalo", views: 9_999_999, orders: 9 }); // nội bộ: không tính

    const iv = (await admin.get(`${ADM}/metrics`)).body.interviews;
    assert.equal(iv.people, 2);
    assert.equal(iv.medianViews, 2600, "trung vị của 5000 (lần gần nhất của A) và 200");
    assert.deepEqual([iv.withOrders.hit, iv.withOrders.of], [1, 1]);
    assert.deepEqual([iv.penalized.hit, iv.penalized.of], [1, 2], "A: lấy câu trả lời bị phạt ở lần trước");

    const list = (await admin.get(`${ADM}/metrics/interviews?userId=${a!.id}`)).body.items;
    assert.equal(list.length, 2);
    assert.equal((await admin.get(`${ADM}/metrics/candidates`)).body[0].interviews, 2);
    assert.equal((await admin.req("DELETE", `${ADM}/metrics/interviews/${list[0].id}`)).status, 200);
    assert.equal((await admin.req("DELETE", `${ADM}/metrics/interviews/${list[0].id}`)).status, 404);
    assert.equal((await admin.get(`${ADM}/metrics/interviews`)).body.items.length, 3);
  });

  it("mốc hết miễn phí: khi bị từ chối vì thiếu credit, và khi tính phí xong không còn đủ cho một video", async () => {
    const c = api.client();
    const id = await c.login("het@example.com");
    await c.get("/api/me"); // tạo ví, cấp credit tuần
    await api.sql`update users set created_at = now() - interval '10 days' where id = ${id}`;
    await api.sql`update wallets set free_balance = 0 where user_id = ${id}`;
    const r = await c.post("/api/runs", { sourceUrl: DOUYIN(901), keyMode: "acme", params: { REORDER_TARGET_VIDEOS: 1 } });
    assert.equal(r.status, 402, JSON.stringify(r.body));
    const [row] = await api.sql<{ free_exhausted_at: Date | null }[]>`select free_exhausted_at from users where id = ${id}`;
    assert.ok(row!.free_exhausted_at, "từ chối vì thiếu credit: ghi mốc");
    const first = row!.free_exhausted_at!.getTime();
    await c.post("/api/runs", { sourceUrl: DOUYIN(902), keyMode: "acme", params: { REORDER_TARGET_VIDEOS: 1 } });
    const [again] = await api.sql<{ free_exhausted_at: Date }[]>`select free_exhausted_at from users where id = ${id}`;
    assert.equal(again!.free_exhausted_at.getTime(), first, "giữ mốc đầu tiên");

    const billing = api.app.get(BillingService);
    const settle = async (email: string, free: number) => {
      const uc = api.client();
      const uid = await uc.login(email);
      await uc.get("/api/me");
      await api.sql`update users set created_at = now() - interval '10 days' where id = ${uid}`;
      await api.sql`update wallets set free_balance = ${free} where user_id = ${uid}`;
      const [run] = await api.sql<{ id: string }[]>`
        insert into runs (status, source_url, user_id, key_mode, result, finished_at)
        values ('success', 'x', ${uid}, 'acme', ${api.sql.json({ videos: ["a.mp4"] })}, now()) returning id`;
      await billing.settleRun(Number(run!.id));
      const [u2] = await api.sql<{ free_exhausted_at: Date | null }[]>`select free_exhausted_at from users where id = ${uid}`;
      return u2!.free_exhausted_at;
    };
    assert.ok(await settle("con-3000@example.com", 10_000), "10.000 − 7.000 = 3.000đ: không đủ cho video nữa");
    assert.equal(await settle("con-dư@example.com", 50_000), null, "còn 43.000đ: chưa hết");
  });
});
