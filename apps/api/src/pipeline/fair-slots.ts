/**
 * Suất tài nguyên có giới hạn (CPU, gọi Gemini…) cấp cho các task theo kiểu xoay vòng giữa người dùng.
 *
 * Khi có suất trống, chọn người dùng (trong số người đang có task chờ) theo thứ tự:
 * 1. đang giữ ít suất của tài nguyên này hơn (ai đang được phục vụ nhiều thì nhường);
 * 2. được cấp suất lâu nhất rồi (chưa từng được cấp thì trước): xoay vòng, mỗi người một lượt;
 * 3. task đầu hàng của người đó đến sớm hơn.
 * Trong một người: run cũ hơn trước (cho run đã chạy dở xong sớm), cùng run thì task đến trước. Run chạy tiếp sau
 * một run lỗi giữ chỗ của run gốc (`order`), không xuống cuối hàng chỉ vì mang id mới.
 * Ví dụ 1 suất, A gửi A1 A2 A3 rồi B gửi B1: thứ tự chạy A1 B1 A2 A3. Không task nào bị bỏ đói: mỗi lượt cấp đẩy
 * người vừa được cấp xuống cuối vòng.
 *
 * Nằm trong bộ nhớ của server giữ hàng đợi: run (và các task của nó) chỉ chạy trên server đó.
 */

export interface SlotMeta {
  runId: number;
  /** null: run cũ chưa gắn tài khoản, coi như một người riêng theo run. */
  userId: number | null;
  step: string;
  /** Thứ tự trong hàng của một người (nhỏ trước); mặc định runId. Run chạy tiếp: id run gốc của chuỗi. */
  order?: number;
}

export interface SlotTask extends SlotMeta {
  /** Lúc bắt đầu chờ / lúc nhận suất (ms). */
  since: number;
}

interface Waiter extends SlotTask {
  seq: number;
  grant: () => void;
}

/** Trả suất (gọi nhiều lần cũng chỉ trả một lần). */
export type Release = () => void;

const owner = (t: SlotMeta) => (t.userId === null ? `run:${t.runId}` : `user:${t.userId}`);

export class FairSlots {
  private readonly holders = new Map<number, SlotTask>();
  private waiting: Waiter[] = [];
  private seq = 0;
  /** Số lượt cấp đã có; lastGrant: lượt cấp gần nhất của từng người (để xoay vòng). */
  private grants = 0;
  private readonly lastGrant = new Map<string, number>();

  constructor(
    private cap: number,
    private readonly now: () => number = Date.now,
  ) {}

  get capacity(): number {
    return this.cap;
  }

  /** Đổi số suất (admin đổi lúc đang chạy). Giảm thì task đang chạy vẫn chạy nốt, chỉ không cấp thêm. */
  setCapacity(n: number): void {
    this.cap = Math.max(0, Math.floor(n));
    this.drain();
  }

  /** Nhận suất ngay nếu còn suất trống và không ai đang chờ; không thì null (gọi acquire để xếp hàng). */
  tryAcquire(meta: SlotMeta): Release | null {
    if (this.waiting.length || this.holders.size >= this.cap) return null;
    const id = ++this.seq;
    this.holders.set(id, { ...meta, since: this.now() });
    this.lastGrant.set(owner(meta), ++this.grants);
    return this.releaser(id);
  }

  /**
   * Chờ tới lượt rồi nhận một suất. `signal` bị huỷ khi đang chờ: bỏ khỏi hàng, reject với `signal.reason`.
   * Phải gọi Release khi xong (kể cả lỗi).
   */
  acquire(meta: SlotMeta, signal?: AbortSignal): Promise<Release> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    return new Promise<Release>((resolve, reject) => {
      const id = ++this.seq;
      const onAbort = () => {
        const i = this.waiting.findIndex((w) => w.seq === id);
        if (i >= 0) {
          this.waiting.splice(i, 1);
          if (!this.busy(owner(meta))) this.lastGrant.delete(owner(meta));
          reject(signal!.reason);
        }
      };
      const waiter: Waiter = {
        ...meta,
        since: this.now(),
        seq: id,
        grant: () => {
          signal?.removeEventListener("abort", onAbort);
          this.holders.set(id, { ...meta, since: this.now() });
          this.lastGrant.set(owner(meta), ++this.grants);
          resolve(this.releaser(id));
        },
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      this.waiting.push(waiter);
      this.drain();
    });
  }

  /** Các task đang chờ theo đúng thứ tự sẽ được cấp suất. */
  order(): SlotTask[] {
    return this.sorted().map(({ runId, userId, step, since }) => ({ runId, userId, step, since }));
  }

  /** Vị trí (1 = tiếp theo) của task đang chờ của run này; null nếu run không chờ. */
  position(runId: number): number | null {
    const i = this.sorted().findIndex((w) => w.runId === runId);
    return i < 0 ? null : i + 1;
  }

  running(): SlotTask[] {
    return [...this.holders.values()];
  }

  /** Task đang chờ lâu nhất (để cảnh báo hàng chờ lâu). */
  oldestWaitMs(): number {
    if (!this.waiting.length) return 0;
    return this.now() - Math.min(...this.waiting.map((w) => w.since));
  }

  private releaser(id: number): Release {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const task = this.holders.get(id);
      this.holders.delete(id);
      // người không còn task nào ở đây: quên lượt cấp (bảng không phình theo số người dùng)
      if (task && !this.busy(owner(task))) this.lastGrant.delete(owner(task));
      this.drain();
    };
  }

  private busy(who: string): boolean {
    return [...this.holders.values()].some((h) => owner(h) === who) || this.waiting.some((w) => owner(w) === who);
  }

  /**
   * Thứ tự cấp suất của các task đang chờ: mô phỏng các lượt cấp tiếp theo (giả sử chưa task nào trả suất),
   * phần tử đầu là task được cấp ngay khi có suất.
   */
  private sorted(): Waiter[] {
    const held = new Map<string, number>();
    for (const h of this.holders.values()) held.set(owner(h), (held.get(owner(h)) ?? 0) + 1);
    const queues = new Map<string, Waiter[]>();
    for (const w of this.waiting) queues.set(owner(w), [...(queues.get(owner(w)) ?? []), w]);
    const rank = (w: Waiter) => w.order ?? w.runId;
    for (const q of queues.values()) q.sort((a, b) => rank(a) - rank(b) || a.runId - b.runId || a.since - b.since || a.seq - b.seq);
    const last = new Map(this.lastGrant);
    let turn = this.grants;
    const out: Waiter[] = [];
    while (queues.size) {
      let pick: string | null = null;
      for (const [who, q] of queues) {
        if (pick === null) {
          pick = who;
          continue;
        }
        const p = queues.get(pick)![0]!;
        const c = q[0]!;
        const diff =
          (held.get(who) ?? 0) - (held.get(pick) ?? 0) ||
          (last.get(who) ?? 0) - (last.get(pick) ?? 0) ||
          c.since - p.since ||
          c.seq - p.seq;
        if (diff < 0) pick = who;
      }
      const q = queues.get(pick!)!;
      out.push(q.shift()!);
      if (!q.length) queues.delete(pick!);
      last.set(pick!, ++turn);
    }
    return out;
  }

  private drain(): void {
    while (this.holders.size < this.cap && this.waiting.length) {
      const next = this.sorted()[0]!;
      this.waiting = this.waiting.filter((w) => w.seq !== next.seq);
      next.grant();
    }
  }
}
