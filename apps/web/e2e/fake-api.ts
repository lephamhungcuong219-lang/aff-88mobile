import {
  STEPS,
  STORAGE_PLANS,
  transferContent,
  type FeedbackDto,
  type FinalVideoDto,
  type FinalVideosDto,
  type GuideKey,
  type MeDto,
  type ProfileDto,
  type RunDetailDto,
  type RunStatus,
  type RunStepDto,
  type StepStatus,
  type TopupOrderDto,
  type TxDto,
  type WalletDto,
} from "@media/shared";

/**
 * Backend giả có trạng thái cho test e2e (e2e/*.spec.ts) và cho server demo (fake-api-server.ts).
 * Mô phỏng đủ các endpoint web gọi, chỉ ở mức web cần: không chạy pipeline, không có tiền thật, không có DB.
 * Mỗi test tạo một FakeApi mới; trạng thái (đăng nhập, ví, key, run, hướng dẫn đã xác nhận) còn nguyên khi đóng
 * trình duyệt rồi mở lại, giống server thật.
 */

export const LIMIT = 3;
export const OTP_CODE = "123456";
export const PHONE = "0912345678";
const NOW = "2026-12-14T03:00:00.000Z";
const PRICE_ACME = 7_000;

export type FakeResponse = { status: number; contentType: string; body: string };
export type FakeRequest = { method: string; pathname: string; search?: string; body?: unknown };
type FakeRun = { detail: RunDetailDto; videos: FinalVideosDto };
type Json = Record<string, unknown>;

export interface FakeOptions {
  /** Đã đăng nhập sẵn (mặc định có). */
  signedIn?: boolean;
  /** Đã đồng ý điều khoản trước lần chạy đầu (mặc định có). */
  termsAccepted?: boolean;
  /** Credit đã nạp (mặc định 100,000đ). */
  paid?: number;
}

export class FakeApi {
  signedIn: boolean;
  termsAccepted: boolean;
  name = "Người dùng thử";
  preferredKeys: "acme" | "own" = "acme";
  paid: number;
  /** = users.guides_seen */
  seen: GuideKey[] = [];
  /** Các lần gọi POST /api/me/guides/:key, theo thứ tự. */
  posts: string[] = [];
  /** Server lỗi khi lưu xác nhận hướng dẫn. */
  failGuides = false;
  secrets: Record<"apifyToken" | "geminiApiKey", string | null> = { apifyToken: null, geminiApiKey: null };
  tx: TxDto[] = [];
  topups = new Map<string, TopupOrderDto>();
  packs: WalletDto["storage"]["packs"] = [];
  runs = new Map<number, FakeRun>();
  /** = bảng feedback */
  feedback: FeedbackDto[] = [];
  /** Server lỗi khi gửi phản hồi. */
  failFeedback = false;
  /** Mọi request đã nhận: "METHOD /path". */
  log: string[] = [];
  private nextRunId = 200;
  private nextTx = 1;

  constructor(opts: FakeOptions = {}) {
    this.signedIn = opts.signedIn ?? true;
    this.termsAccepted = opts.termsAccepted ?? true;
    this.paid = opts.paid ?? 100_000;
    if (this.paid > 0) this.addTx("topup", this.paid, { method: "vietqr" }, null);
    // Run 101: Video 1 vi phạm cả hai loại. Run 102: chỉ Video 3 vi phạm đoạn trùng với video gốc.
    // Run 103: Video 1 vi phạm đoạn trùng với video gốc (run khác, cùng loại cảnh báo).
    this.runs.set(101, fakeRun(101, "success", [video(1, 4.25, [[2, 0], [3, 4.1]]), video(2, 1, [[1, 0], [3, 0]]), video(3, 1, [[1, 4.1], [2, 0]])]));
    this.runs.set(102, fakeRun(102, "success", [video(1, 2, [[2, 0], [3, 0]]), video(2, 1, [[1, 0], [3, 0]]), video(3, 5.5, [[1, 0], [2, 0]])]));
    this.runs.set(103, fakeRun(103, "success", [video(1, 3.8, [[2, 0]]), video(2, 1, [[1, 0]])]));
    // Run 104: không vi phạm gì. Run 105: lỗi ở bước "Nấu các cảnh". Run 106: đang chạy.
    this.runs.set(104, fakeRun(104, "success", [video(1, 2.1, [[2, 1]]), video(2, 1.5, [[1, 1]])]));
    this.runs.set(105, fakeRun(105, "failed", []));
    this.runs.set(106, fakeRun(106, "running", []));
    // Run 107: Video 2 có trong báo cáo nhưng không có file (final_report.py ghi cảnh báo thiếu file).
    this.runs.set(107, fakeRun(107, "success", [video(1, 2, [[2, 0]]), { ...video(2, 1, [[1, 0]]), ...MISSING }]));
  }

  // ----- dữ liệu -----

  wallet(): WalletDto {
    const quota = 200 * 1024 * 1024 + this.packs.reduce((s, p) => s + p.bytes, 0);
    return {
      paid: this.paid,
      free: 0,
      balance: this.paid,
      held: 0,
      available: this.paid,
      inFirstWeek: false,
      firstWeekEndsAt: "2026-12-08T00:00:00.000Z",
      freeVideosLeft: 0,
      freeVideosTotal: 0,
      nextWeeklyResetAt: "2026-12-21T00:00:00.000Z",
      toppedUp: this.tx.filter((t) => t.kind === "topup").reduce((s, t) => s + t.amount, 0),
      bonusLeft: 0,
      bonusTotal: 0,
      bonuses: [],
      storage: { usedBytes: 60 * 1024 * 1024, quotaBytes: quota, packs: this.packs, keepDays: this.packs.length ? 30 : 7 },
      acmeKeysBusy: false,
    };
  }

  me(): MeDto {
    return {
      user: {
        id: 1,
        name: this.name,
        email: null,
        phone: PHONE,
        authMethod: "phone",
        preferredKeys: this.preferredKeys,
        termsAccepted: this.termsAccepted,
        guidesSeen: [...this.seen],
        createdAt: "2026-12-01T00:00:00.000Z",
        impersonated: false,
      },
      wallet: this.wallet(),
    };
  }

  profile(): ProfileDto {
    const state = (v: string | null) => ({ set: !!v, hint: v ? `…${v.slice(-4)}` : null });
    return {
      id: 1,
      name: "default",
      note: null,
      secrets: { apifyToken: state(this.secrets.apifyToken), geminiApiKey: state(this.secrets.geminiApiKey) },
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: NOW,
    } as ProfileDto;
  }

  private addTx(kind: TxDto["kind"], amount: number, meta: TxDto["meta"], runId: number | null) {
    this.tx.unshift({ id: this.nextTx++, kind, at: NOW, paidDelta: amount, freeDelta: 0, amount, runId, orderCode: null, actor: "system", note: null, meta });
  }

  // ----- xử lý request -----

  handle({ method, pathname, search = "", body }: FakeRequest): FakeResponse {
    this.log.push(`${method} ${pathname}`);
    const b = (body && typeof body === "object" ? body : {}) as Json;
    const json = (data: unknown, status = 200): FakeResponse => ({ status, contentType: "application/json", body: JSON.stringify(data) });
    const fail = (status: number, message: string, extra: Json = {}) => json({ message, ...extra }, status);
    const authed = () => this.signedIn;
    let m: RegExpMatchArray | null;

    // tài khoản
    if (pathname === "/api/auth/config") return json({ devLogin: false, otpDev: true });
    if (pathname === "/api/auth/otp/start" && method === "POST") {
      if (typeof b.phone !== "string" || !b.phone) return fail(400, "Số điện thoại không hợp lệ");
      return json({ phone: b.phone, resendAfterS: 60, devCode: OTP_CODE });
    }
    if (pathname === "/api/auth/otp/verify" && method === "POST") {
      if (b.code !== OTP_CODE) return fail(400, "Mã không đúng");
      this.signedIn = true;
      return json(this.me());
    }
    if (pathname === "/api/auth/signout" && method === "POST") {
      this.signedIn = false;
      return json({ ok: true });
    }
    if (pathname === "/api/me" && method === "GET") return json(authed() ? this.me() : { user: null, wallet: null });
    if (!authed() && pathname.startsWith("/api/")) return fail(401, "Bạn cần đăng nhập", { code: "E_SIGNED_OUT" });
    if (pathname === "/api/me" && method === "PATCH") {
      if (typeof b.name === "string") this.name = b.name;
      if (b.preferredKeys === "acme" || b.preferredKeys === "own") this.preferredKeys = b.preferredKeys;
      return json(this.me());
    }
    if (pathname === "/api/me/accept-terms" && method === "POST") {
      this.termsAccepted = true;
      return json(this.me());
    }
    if ((m = pathname.match(/^\/api\/me\/guides\/([\w-]+)$/)) && method === "POST") {
      this.posts.push(m[1]!);
      if (this.failGuides) return fail(500, "lỗi giả lập");
      if (!this.seen.includes(m[1] as GuideKey)) this.seen.push(m[1] as GuideKey);
      return json(this.me());
    }

    // key riêng
    if (pathname === "/api/profile") return json(this.profile());
    if ((m = pathname.match(/^\/api\/profile\/keys\/(apifyToken|geminiApiKey)$/))) {
      const key = m[1] as keyof FakeApi["secrets"];
      if (method === "PUT") {
        if (typeof b.value !== "string" || b.value.trim().length < 8) return fail(400, "Key không hợp lệ");
        this.secrets[key] = b.value.trim();
      } else if (method === "DELETE") this.secrets[key] = null;
      return json(this.profile());
    }

    // ví, nạp tiền, gói lưu trữ
    if (pathname === "/api/billing/transactions") return json({ items: this.tx, total: this.tx.length });
    if (pathname === "/api/billing/topups" && method === "POST") {
      const amount = Number(b.amount);
      if (!(amount >= 20_000)) return fail(400, "Số tiền nạp tối thiểu là 20,000đ");
      const code = `T${String(this.topups.size + 1).padStart(5, "0")}`;
      const order: TopupOrderDto = {
        code,
        amount,
        bonus: 0,
        method: b.method === "momo" ? "momo" : "vietqr",
        status: "pending",
        createdAt: NOW,
        expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
        paidAt: null,
        transferContent: transferContent(code),
        bank: null,
        balanceAfter: null,
        simulate: true,
      };
      this.topups.set(code, order);
      return json(order);
    }
    if ((m = pathname.match(/^\/api\/billing\/topups\/([\w-]+)(\/simulate)?$/))) {
      const order = this.topups.get(m[1]!);
      if (!order) return fail(404, "Không tìm thấy đơn nạp");
      if (m[2] && method === "POST" && order.status === "pending") {
        if (b.result === "paid") {
          this.paid += order.amount;
          this.addTx("topup", order.amount, { method: order.method }, null);
          Object.assign(order, { status: "paid", paidAt: NOW, balanceAfter: this.paid });
        } else order.status = "expired";
      }
      return json(order);
    }
    if (pathname === "/api/billing/storage-pack" && method === "POST") {
      const plan = STORAGE_PLANS.find((p) => p.id === b.plan);
      if (!plan) return fail(400, "Gói không hợp lệ");
      if (this.paid < plan.price) return fail(400, "Không đủ credit", { code: "E_INSUFFICIENT_CREDIT" });
      this.paid -= plan.price;
      this.addTx("storage", -plan.price, { plan: plan.id }, null);
      this.packs.push({
        id: this.packs.length + 1,
        plan: plan.id,
        bytes: plan.bytes,
        startsAt: NOW,
        expiresAt: new Date(Date.parse(NOW) + plan.days * 86_400_000).toISOString(),
        granted: false,
      });
      return json(this.wallet());
    }

    // run
    if (pathname === "/api/params") return fail(404, "không cần cho test: web dùng mặc định");
    if (pathname === "/api/events") return { status: 200, contentType: "text/event-stream", body: "" };
    if (pathname === "/api/runs" && method === "GET") {
      const status = new URLSearchParams(search).get("status");
      const items = [...this.runs.values()].map((r) => r.detail).filter((r) => !status || r.status === status).sort((a, c) => c.id - a.id);
      return json({ items, total: items.length });
    }
    if (pathname === "/api/runs" && method === "POST") {
      if (typeof b.sourceUrl !== "string" || !/^https?:\/\//.test(b.sourceUrl)) return fail(400, "Link không hợp lệ");
      const id = this.nextRunId++;
      const run = fakeRun(id, "running", []);
      run.detail.sourceUrl = b.sourceUrl;
      this.runs.set(id, run);
      return json(run.detail);
    }
    if ((m = pathname.match(/^\/api\/runs\/(\d+)(?:\/(events|videos|cancel|resume|rerun|clean|storage|feedback)|\/steps\/(\w+)\/log)?$/))) {
      const id = Number(m[1]);
      const found = this.runs.get(id);
      if (!found) return fail(404, "Không tìm thấy lần chạy");
      const d = found.detail;
      switch (m[2]) {
        case "events":
          return { status: 200, contentType: "text/event-stream", body: `data: ${JSON.stringify({ type: "snapshot", run: d })}\n\n` };
        case "videos":
          return json(found.videos);
        case "feedback": {
          if (method === "GET") return json(this.feedback.filter((f) => f.runId === id).toReversed());
          if (this.failFeedback) return fail(500, "lỗi giả lập");
          const ratings = (b.ratings ?? {}) as FeedbackDto["ratings"];
          const issues = (Array.isArray(b.issues) ? b.issues : []) as FeedbackDto["issues"];
          const message = typeof b.message === "string" ? b.message.trim() : "";
          if (!Object.keys(ratings).length && !issues.length && !message) return fail(400, "Chọn ít nhất một mức đánh giá, một vấn đề, hoặc viết vài dòng");
          const fb: FeedbackDto = {
            id: this.feedback.length + 1,
            runId: id,
            videoIndex: typeof b.videoIndex === "number" ? b.videoIndex : null,
            ratings,
            issues,
            message,
            contactOk: b.contactOk === true,
            createdAt: new Date().toISOString(),
          };
          this.feedback.push(fb);
          return json(fb);
        }
        case "cancel":
          setStatus(d, "cancelled");
          return json(d);
        case "resume":
        case "rerun":
          setStatus(d, "running");
          return json(d);
        case "storage":
          return json({ jobId: d.jobId, sharedWith: [], busy: d.status === "running", totalBytes: 90_000_000, finalBytes: 45_000_000, cleanableBytes: d.cleanedAt ? 0 : 45_000_000 });
        case "clean":
          d.cleanedAt = NOW;
          return json({ freedBytes: 45_000_000, runIds: [id] });
      }
      if (m[3]) return { status: 200, contentType: "text/plain", body: `[${m[3]}] log giả lập\nxong` };
      if (method === "DELETE") {
        this.runs.delete(id);
        return json({ files: "all", freedBytes: 90_000_000 });
      }
      return json(d);
    }
    // file video, ảnh thu nhỏ, mọi thứ khác: không cần cho test
    return { status: 404, contentType: "text/plain", body: "" };
  }
}

/** Video không có file: API trả tên giả, 0 byte, kèm cảnh báo thiếu file của báo cáo. */
const MISSING: Pick<FinalVideoDto, "missing" | "sizeBytes" | "warnings"> = {
  missing: true,
  sizeBytes: 0,
  warnings: ["Chưa có file video này trong thư mục final."],
};

function video(index: number, sourceOverlapS: number, videoOverlaps: [number, number][]): FinalVideoDto {
  return {
    name: `job_video_${index}.mp4`,
    sizeBytes: 15_000_000,
    index,
    title: `Video thử ${index}`,
    angle: "Góc nội dung thử",
    durationText: "18,0 giây, 10 cảnh",
    transcript: "Lời thoại thử.",
    warnings: sourceOverlapS > LIMIT ? [`Đoạn giống hệt video gốc dài ${sourceOverlapS} giây ở 0:02–0:06, quá mức cho phép ${LIMIT} giây.`] : [],
    sourceOverlapS,
    videoOverlaps: videoOverlaps.map(([i, seconds]) => ({ index: i, seconds })),
    missing: false,
  };
}

function step(key: string, order: number, status: StepStatus): RunStepDto {
  const done = status === "success";
  return {
    key: key as RunStepDto["key"],
    label: STEPS.find((s) => s.key === key)!.label,
    order,
    status,
    startedAt: status === "pending" ? null : "2026-12-10T00:00:00.000Z",
    finishedAt: done || status === "failed" ? "2026-12-10T00:01:00.000Z" : null,
    durationMs: done ? 60_000 : null,
    exitCode: done ? 0 : status === "failed" ? 1 : null,
    stdout: null,
    errorCode: status === "failed" ? "E_GEMINI" : null,
    errorParams: null,
    errorMessage: status === "failed" ? "Gemini trả lời sai định dạng" : null,
    progress: null,
    lastLog: null,
    attempts: null,
  };
}

/** Trạng thái các bước theo trạng thái run: xong hết / lỗi ở bước 6 / đang chạy bước 4 / huỷ ở bước 4. */
function stepsFor(status: RunStatus): RunStepDto[] {
  const at = status === "failed" ? 5 : 3;
  return STEPS.map((s, i) => {
    if (status === "success") return step(s.key, i, "success");
    if (i < at) return step(s.key, i, "success");
    if (i === at) return step(s.key, i, status === "failed" ? "failed" : status === "running" ? "running" : "cancelled");
    return step(s.key, i, status === "running" ? "pending" : "skipped");
  });
}

function setStatus(d: RunDetailDto, status: RunStatus) {
  d.status = status;
  d.steps = stepsFor(status);
  d.finishedAt = status === "running" ? null : NOW;
  d.currentStep = status === "running" ? d.steps.find((s) => s.status === "running")!.key : null;
  d.failedStep = status === "failed" ? d.steps.find((s) => s.status === "failed")!.key : null;
}

function fakeRun(id: number, status: RunStatus, videos: FinalVideoDto[]): FakeRun {
  const finished = status !== "running";
  const detail = {
    id,
    status,
    sourceUrl: `https://www.douyin.com/video/${id}`,
    jobId: `run-${id}`,
    createdAt: "2026-12-10T00:00:00.000Z",
    startedAt: "2026-12-10T00:00:00.000Z",
    finishedAt: finished ? "2026-12-10T00:10:00.000Z" : null,
    durationMs: finished ? 600_000 : null,
    currentStep: null,
    failedStep: null,
    errorCode: status === "failed" ? "E_GEMINI" : null,
    errorParams: null,
    errorMessage: status === "failed" ? "Gemini trả lời sai định dạng" : null,
    videoCount: videos.length || null,
    resumedFrom: null,
    salvageStep: null,
    title: `Lần chạy thử #${id}`,
    profileId: null,
    cleanedAt: null,
    userId: 1,
    billing: {
      keyMode: "acme",
      held: finished ? 0 : 3 * PRICE_ACME,
      charged: finished ? videos.length * PRICE_ACME : null,
      chargedVideos: finished ? videos.length : null,
      freeVideos: 0,
      freeVideosHeld: 0,
      refunded: 0,
      keptUntil: status === "success" ? "2026-12-30T00:00:00.000Z" : null,
      partsKeptUntil: null,
      filesDeletedAt: null,
    },
    params: { REORDER_SOURCE_RUN_MAX_S: LIMIT, REORDER_MAX_SHARED_RUN_S: LIMIT },
    context: { title: `Lần chạy thử #${id}`, durationS: 60 },
    result: null,
    steps: [],
    retry: { limit: 3, runs: {} },
  } as unknown as RunDetailDto;
  setStatus(detail, status);
  if (finished) detail.finishedAt = "2026-12-10T00:10:00.000Z";
  return { detail, videos: { videos, report: videos.length ? "stats.txt" : null } };
}
