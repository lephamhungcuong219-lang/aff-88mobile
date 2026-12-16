import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FairSlots, type Release, type SlotMeta } from "../src/pipeline/fair-slots.js";

/** Đồng hồ giả: mỗi lần đọc tăng 1 ms (thứ tự đến rõ ràng, không phụ thuộc tốc độ máy). */
function clock() {
  let t = 1_000;
  return () => t++;
}

const task = (userId: number | null, runId: number, step = "split_video"): SlotMeta => ({ userId, runId, step });
const flush = () => new Promise((r) => setImmediate(r));

/** Xin suất và ghi lại thứ tự được cấp. */
function track(pool: FairSlots) {
  const granted: string[] = [];
  const releases = new Map<string, Release>();
  const ask = (name: string, meta: SlotMeta, signal?: AbortSignal) =>
    pool.acquire(meta, signal).then((release) => {
      granted.push(name);
      releases.set(name, release);
      return release;
    });
  const done = async (name: string) => {
    releases.get(name)!();
    await flush();
  };
  return { granted, ask, done };
}

describe("FairSlots: suất tài nguyên xoay vòng theo người dùng", () => {
  it("A gửi 3 task rồi B gửi 1, 1 suất: chạy A1 B1 A2 A3", async () => {
    const pool = new FairSlots(1, clock());
    const { granted, ask, done } = track(pool);
    void ask("A1", task(1, 1));
    void ask("A2", task(1, 2));
    void ask("A3", task(1, 3));
    void ask("B1", task(2, 4));
    await flush();
    assert.deepEqual(granted, ["A1"]);
    assert.deepEqual(pool.order().map((t) => t.runId), [4, 2, 3], "thứ tự dự kiến: B1 A2 A3");
    assert.equal(pool.position(4), 1);
    assert.equal(pool.position(3), 3);
    assert.equal(pool.position(1), null, "task đang chạy không có vị trí chờ");
    await done("A1");
    await done("B1");
    await done("A2");
    await done("A3");
    assert.deepEqual(granted, ["A1", "B1", "A2", "A3"]);
  });

  it("run chạy tiếp giữ chỗ của run gốc trong hàng của người đó (không xuống cuối vì id mới)", async () => {
    const pool = new FairSlots(1, clock());
    const { granted, ask, done } = track(pool);
    void ask("A20", task(1, 20));
    await flush();
    void ask("A21", task(1, 21));
    void ask("A22", task(1, 22));
    // run 23 chạy tiếp run 13 (lỗi): xếp như run 13, trước 21 và 22
    void ask("A23", { ...task(1, 23, "compose_videos"), order: 13 });
    await flush();
    assert.deepEqual(pool.order().map((t) => t.runId), [23, 21, 22]);
    await done("A20");
    assert.deepEqual(granted, ["A20", "A23"]);
  });

  it("thêm suất thì task của người chưa được phục vụ chạy ngay", async () => {
    const pool = new FairSlots(1, clock());
    const { granted, ask } = track(pool);
    void ask("A1", task(1, 1));
    void ask("A2", task(1, 2));
    void ask("B1", task(2, 3));
    await flush();
    assert.deepEqual(granted, ["A1"]);
    pool.setCapacity(2);
    await flush();
    assert.deepEqual(granted, ["A1", "B1"]);
    assert.equal(pool.capacity, 2);
  });

  it("người đang giữ nhiều suất nhường người đang giữ ít hơn", async () => {
    const pool = new FairSlots(3, clock());
    const { granted, ask, done } = track(pool);
    void ask("A1", task(1, 1));
    void ask("A2", task(1, 2));
    void ask("B1", task(2, 3));
    await flush();
    void ask("A3", task(1, 4));
    void ask("B2", task(2, 5));
    await flush();
    // B1 trả suất: A đang giữ 2, B giữ 0 → B2 trước A3 dù A3 đến trước
    await done("B1");
    assert.deepEqual(granted.slice(3), ["B2"]);
  });

  it("trong một người: run cũ hơn trước, cho run đã chạy dở xong sớm", async () => {
    const pool = new FairSlots(1, clock());
    const { granted, ask, done } = track(pool);
    void ask("x", task(1, 9));
    void ask("run7", task(1, 7, "compress_clips"));
    void ask("run5", task(1, 5, "render_videos"));
    await flush();
    await done("x");
    await done("run5");
    assert.deepEqual(granted, ["x", "run5", "run7"]);
  });

  it("run chưa gắn tài khoản (userId null) là một người riêng theo run", async () => {
    const pool = new FairSlots(1, clock());
    const { granted, ask, done } = track(pool);
    void ask("n1", task(null, 1));
    void ask("n1b", task(null, 1, "compress_clips"));
    void ask("n2", task(null, 2));
    await flush();
    await done("n1");
    assert.deepEqual(granted, ["n1", "n2"], "run 2 chưa được phục vụ nên đi trước task tiếp của run 1");
  });

  it("huỷ khi đang chờ: bỏ khỏi hàng, reject với lý do huỷ, không chiếm suất", async () => {
    const pool = new FairSlots(1, clock());
    const { granted, ask, done } = track(pool);
    void ask("A1", task(1, 1));
    const controller = new AbortController();
    const waiting = ask("B1", task(2, 2), controller.signal);
    void ask("C1", task(3, 3));
    await flush();
    controller.abort(new Error("cancel"));
    await assert.rejects(waiting, /cancel/);
    assert.deepEqual(pool.order().map((t) => t.runId), [3]);
    await done("A1");
    assert.deepEqual(granted, ["A1", "C1"]);
  });

  it("signal đã huỷ từ trước: reject ngay, không xếp hàng", async () => {
    const pool = new FairSlots(1, clock());
    const controller = new AbortController();
    controller.abort(new Error("gone"));
    await assert.rejects(pool.acquire(task(1, 1), controller.signal), /gone/);
    assert.equal(pool.order().length, 0);
    assert.equal(pool.running().length, 0);
  });

  it("huỷ sau khi đã nhận suất không làm gì; trả suất hai lần chỉ tính một lần", async () => {
    const pool = new FairSlots(1, clock());
    const controller = new AbortController();
    const release = await pool.acquire(task(1, 1), controller.signal);
    controller.abort();
    assert.equal(pool.running().length, 1);
    const { granted, ask } = track(pool);
    void ask("B1", task(2, 2));
    void ask("C1", task(3, 3));
    await flush();
    release();
    release();
    await flush();
    assert.deepEqual(granted, ["B1"], "trả hai lần không cấp thêm suất thứ hai");
    assert.equal(pool.running().length, 1);
  });

  it("0 suất = tạm dừng: không cấp gì; mở lại thì chạy tiếp theo thứ tự", async () => {
    const pool = new FairSlots(0, clock());
    const { granted, ask } = track(pool);
    void ask("A1", task(1, 1));
    void ask("B1", task(2, 2));
    await flush();
    assert.deepEqual(granted, []);
    assert.equal(pool.tryAcquire(task(3, 3)), null);
    pool.setCapacity(1);
    await flush();
    assert.deepEqual(granted, ["A1"]);
  });

  it("giảm suất khi đang chạy: task đang chạy chạy nốt, chỉ không cấp thêm", async () => {
    const pool = new FairSlots(2, clock());
    const { granted, ask, done } = track(pool);
    void ask("A1", task(1, 1));
    void ask("B1", task(2, 2));
    void ask("C1", task(3, 3));
    await flush();
    pool.setCapacity(1);
    assert.equal(pool.running().length, 2);
    await done("A1");
    assert.deepEqual(granted, ["A1", "B1"], "còn 1 task chạy = đủ 1 suất, C1 vẫn chờ");
    await done("B1");
    assert.deepEqual(granted, ["A1", "B1", "C1"]);
  });

  it("tryAcquire: nhận ngay khi còn suất và không ai chờ; không chen hàng", async () => {
    const pool = new FairSlots(1, clock());
    const release = pool.tryAcquire(task(1, 1));
    assert.ok(release);
    assert.equal(pool.tryAcquire(task(2, 2)), null);
    const { granted, ask } = track(pool);
    void ask("B1", task(2, 2));
    release();
    await flush();
    assert.deepEqual(granted, ["B1"]);
    assert.equal(pool.running()[0]!.runId, 2);
  });

  it("oldestWaitMs: thời gian chờ lâu nhất", async () => {
    let now = 0;
    const pool = new FairSlots(1, () => now);
    pool.tryAcquire(task(1, 1));
    assert.equal(pool.oldestWaitMs(), 0);
    void pool.acquire(task(2, 2));
    now = 5_000;
    void pool.acquire(task(3, 3));
    now = 65_000;
    assert.equal(pool.oldestWaitMs(), 65_000);
  });

  it("nhiều người, nhiều task: không ai bị bỏ đói, mỗi vòng mỗi người một lượt", async () => {
    const pool = new FairSlots(1, clock());
    const { granted, ask, done } = track(pool);
    void ask("hold", task(9, 99));
    for (let i = 1; i <= 4; i++) void ask(`A${i}`, task(1, i));
    for (let i = 1; i <= 2; i++) void ask(`B${i}`, task(2, 10 + i));
    void ask("C1", task(3, 20));
    await flush();
    await done("hold");
    for (let i = 0; i < 7; i++) await done(granted.at(-1)!);
    assert.deepEqual(granted, ["hold", "A1", "B1", "C1", "A2", "B2", "A3", "A4"]);
  });
});
