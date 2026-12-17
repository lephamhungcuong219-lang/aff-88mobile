import {
  cancelFee,
  isGeminiStep,
  STEPS,
  STORAGE_PLANS,
  transferContent,
  type FeedbackDto,
  type SupportThreadDetailDto,
  type FinalVideoDto,
  type FinalVideosDto,
  type GuideKey,
  type InterviewCandidateDto,
  type InterviewDto,
  type MetricPeriod,
  type MvpMetricsDto,
  WELCOME_GUIDES,
  type MeDto,
  type ProfileDto,
  type RunDetailDto,
  type RunStatus,
  type RunStepDto,
  type StepStatus,
  type SystemEventDto,
  type SystemStatusDto,
  type TopupOrderDto,
  type TxDto,
  type WalletDto,
  type ParamSuggestionDto,
  type VideoLookupDto,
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
  /** Server đã cấu hình đăng nhập Google (mặc định không). */
  google?: boolean;
  /** Đã đồng ý điều khoản trước lần chạy đầu (mặc định có). */
  termsAccepted?: boolean;
  /** Credit đã nạp (mặc định 100,000đ). */
  paid?: number;
  /** Lượt video miễn phí tuần đầu còn lại (mặc định 0: đã qua tuần đầu). */
  freeVideosLeft?: number;
  /** Lượt huỷ miễn phí còn lại tuần này (mặc định 2). */
  freeCancelsLeft?: number;
  /** Tài khoản Dev: tạo được run đo chi phí, thấy chi phí AI của run (mặc định không). */
  dev?: boolean;
  /** Có sẵn vài phản hồi mẫu cho trang admin (server demo). */
  seedFeedback?: boolean;
  /**
   * Tài khoản mới chưa xem hướng dẫn làm quen ở trang chủ. Mặc định không: coi như đã xem, để các spec khác vào trang
   * chủ không bị hướng dẫn chặn (welcome-tour.spec.ts bật lên).
   */
  welcome?: boolean;
  /** Số lần chạy chưa xong (chờ + chạy) tối đa của tài khoản; không đặt = không giới hạn (các spec cũ). */
  maxActiveRuns?: number;
  /** POST /api/runs bị giới hạn request theo IP (429 E_TOO_MANY_REQUESTS). */
  rateLimited?: boolean;
  /** Có sẵn run 109 đang chờ trong hàng đợi (vị trí `queuePosition`). */
  queuedRun?: boolean;
  /** Có sẵn run 110 đang chạy, bước "Cắt cảnh" đang chờ suất CPU (vị trí `queuePosition`). */
  cpuWaitingRun?: boolean;
  /**
   * Gợi ý từ cộng đồng (apps/api videos/): link COMMUNITY_URL là video đã có trên Acme (31 giây, 3 người chạy thành công
   * với COMMUNITY_PARAMS), và run 111 lỗi ở bước "Nấu các cảnh" (E_INVALID_ANSWER) của chính video đó.
   */
  community?: boolean;
}

export const COMMUNITY_URL = "https://www.douyin.com/video/7579180268825784640";
export const COMMUNITY_PARAMS = { REORDER_TARGET_VIDEOS: 2, REORDER_MIN_VIDEOS: 2, TARGET_VIDEO_S: 15, TARGET_VIDEO_MIN_S: 12, TARGET_VIDEO_MAX_S: 18 };
const COMMUNITY_SUGGESTION: ParamSuggestionDto = { params: COMMUNITY_PARAMS, score: 4.3, avgRating: 4.7, ratings: 3, successes: 3, users: 3, videos: 2, outputS: 30 };

type FakeFeedback = FeedbackDto & { userId: number; context: Record<string, unknown> };
type FakeSupportMessage = { id: number; author: "user" | "admin"; body: string; createdAt: string };
/** = support_threads + support_messages */
type FakeThread = {
  id: number;
  feedbackId: number | null;
  subject: string;
  status: "open" | "closed";
  createdAt: string;
  lastMessageAt: string;
  userReadAt: string | null;
  adminReadAt: string | null;
  messages: FakeSupportMessage[];
};
type FakeIncident = { id: number; runId: number; kind: string; detail: Record<string, unknown>; createdAt: string; resolvedAt: string | null };

export class FakeApi {
  signedIn: boolean;
  google: boolean;
  termsAccepted: boolean;
  name = "Người dùng thử";
  preferredKeys: "acme" | "own" = "acme";
  paid: number;
  /** = users.guides_seen */
  seen: GuideKey[];
  /** Các lần gọi POST /api/me/guides/:key, theo thứ tự. */
  posts: string[] = [];
  /** Server lỗi khi lưu xác nhận hướng dẫn. */
  failGuides = false;
  secrets: Record<"apifyToken" | "geminiApiKey", string | null> = { apifyToken: null, geminiApiKey: null };
  tx: TxDto[] = [];
  topups = new Map<string, TopupOrderDto>();
  packs: WalletDto["storage"]["packs"] = [];
  runs = new Map<number, FakeRun>();
  unusedScenesPercent = 10;
  freeVideosLeft: number;
  freeCancelsLeft: number;
  dev: boolean;
  /** = bảng feedback */
  feedback: FakeFeedback[] = [];
  /** = bảng run_incidents */
  incidents: FakeIncident[] = [];
  /** = bảng support_threads (hộp thư hỗ trợ, nút chuông) */
  threads: FakeThread[] = [];
  private tick = 0;
  /** Server lỗi khi gửi phản hồi. */
  failFeedback = false;
  /** Mọi request đã nhận: "METHOD /path". */
  log: string[] = [];
  maxActiveRuns: number | undefined;
  rateLimited: boolean;
  /** Vị trí của run đang chờ trong hàng đợi (GET /api/runs/:id/queue). */
  queuePosition = 2;
  /** = cài đặt pipelineConcurrency (null = mặc định của server). */
  concurrency: number | null = null;
  /** Mức riêng của tài khoản 1 (users.max_active_runs). */
  userMaxActiveRuns: number | null = null;
  /** Body của các PUT /settings và PATCH /users/:id của trang admin. */
  adminWrites: { path: string; body: unknown }[] = [];
  /** Admin → Chỉ số MVP: tài khoản đang đánh dấu nội bộ, ghi chép phỏng vấn. */
  userInternal = false;
  interviews: InterviewDto[] = [];
  systemEvents: SystemEventDto[] = [
    { id: 1, level: "error", kind: "run.failed", message: "Run 105 lỗi hệ thống ở bước compose (E_FAILED): ffmpeg thoát mã 1", detail: {}, count: 3, firstAt: NOW, lastAt: NOW, alertedAt: NOW, resolvedAt: null },
    { id: 2, level: "warn", kind: "disk.low", message: "Ổ chứa video còn 8.2 GB trống (ngưỡng 10 GB)", detail: {}, count: 1, firstAt: NOW, lastAt: NOW, alertedAt: NOW, resolvedAt: null },
  ];
  private nextRunId = 200;
  private nextTx = 1;

  /** Hướng dẫn đã xác nhận, trừ hướng dẫn làm quen ở trang chủ (spec của các trang khác so sánh danh sách này). */
  pageGuides(): GuideKey[] {
    return this.seen.filter((k) => !(WELCOME_GUIDES as readonly string[]).includes(k));
  }

  constructor(opts: FakeOptions = {}) {
    this.signedIn = opts.signedIn ?? true;
    this.google = opts.google ?? false;
    this.seen = opts.welcome ? [] : [...WELCOME_GUIDES];
    this.termsAccepted = opts.termsAccepted ?? true;
    this.paid = opts.paid ?? 100_000;
    this.freeVideosLeft = opts.freeVideosLeft ?? 0;
    this.freeCancelsLeft = opts.freeCancelsLeft ?? 2;
    this.dev = opts.dev ?? false;
    this.maxActiveRuns = opts.maxActiveRuns;
    this.rateLimited = opts.rateLimited ?? false;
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
    // Run 108: lỗi do người dùng (key Gemini của họ bị từ chối): không có hướng dẫn mời báo lỗi.
    const own = fakeRun(108, "failed", []);
    own.detail.billing!.keyMode = "own";
    for (const s of own.detail.steps) if (s.status === "failed") Object.assign(s, { errorCode: "E_AUTH", errorParams: { secret: "geminiApiKey" } });
    own.detail.errorCode = "E_AUTH";
    this.runs.set(108, own);
    if (opts.queuedRun) this.runs.set(109, fakeRun(109, "queued", []));
    if (opts.cpuWaitingRun) {
      const r = fakeRun(110, "running", []);
      const split = r.detail.steps.find((s) => s.key === "split_video")!;
      Object.assign(split, { status: "pending", startedAt: null, waitingFor: "cpu" });
      r.detail.currentStep = "split_video";
      this.runs.set(110, r);
    }
    if (opts.community) {
      const r = fakeRun(111, "failed", []);
      r.detail.sourceUrl = COMMUNITY_URL;
      r.detail.params = { ...r.detail.params, REORDER_TARGET_VIDEOS: 5, REORDER_MIN_VIDEOS: 4, TARGET_VIDEO_S: 30, TARGET_VIDEO_MIN_S: 25, TARGET_VIDEO_MAX_S: 35 };
      for (const s of r.detail.steps) if (s.status === "failed") Object.assign(s, { errorCode: "E_INVALID_ANSWER", errorParams: null });
      r.detail.errorCode = "E_INVALID_ANSWER";
      this.runs.set(111, r);
      this.suggestions.set(111, COMMUNITY_SUGGESTION);
      this.videos.set(COMMUNITY_URL, { awemeId: "7579180268825784640", known: true, title: "Video cộng đồng", durationS: 31, stored: true, runs: 4, suggestion: COMMUNITY_SUGGESTION });
    }
    if (opts.seedFeedback) this.seed();
  }

  /** = bảng videos (theo link) và gợi ý cho từng run lỗi (apps/api videos/videos.service.ts). */
  videos = new Map<string, VideoLookupDto>();
  suggestions = new Map<number, ParamSuggestionDto>();

  /** Như PipelineService.snapshot (trang admin → Hệ thống). */
  private metrics(period: MetricPeriod): MvpMetricsDto {
    const views = this.interviews.filter((i) => i.views !== null).map((i) => i.views!);
    const orders = this.interviews.filter((i) => i.orders !== null);
    const pen = this.interviews.filter((i) => i.penalized !== null);
    return {
      period,
      signups: period === "30" ? 12 : 40,
      internalUsers: this.userInternal ? 3 : 2,
      activation: { hit: 21, of: 35, rate: 0.6, pending: 5, pendingActivated: 2, medianHoursToFirstVideo: 3.5 },
      retention: { hit: 4, of: 20, rate: 0.2, pending: 3 },
      payment: { hit: 1, of: 12, rate: 1 / 12, paidBeforeLimit: 1, medianDaysToPay: 2, ofSignups: { hit: 2, of: 40, rate: 0.05 } },
      cohorts: [
        { week: "2026-12-14", signups: 5, activation: { hit: 0, of: 0, rate: null }, retention: { hit: 0, of: 0, rate: null }, payment: { hit: 0, of: 1, rate: 0 }, immature: true },
        { week: "2026-11-02", signups: 10, activation: { hit: 6, of: 10, rate: 0.6 }, retention: { hit: 2, of: 6, rate: 1 / 3 }, payment: { hit: 1, of: 5, rate: 0.2 }, immature: false },
      ],
      interviews: {
        people: new Set(this.interviews.map((i) => i.userId)).size,
        medianViews: views.length ? views.sort((a, b) => a - b)[Math.floor(views.length / 2)]! : null,
        withOrders: { hit: orders.filter((i) => i.orders! > 0).length, of: orders.length, rate: orders.length ? orders.filter((i) => i.orders! > 0).length / orders.length : null },
        penalized: { hit: pen.filter((i) => i.penalized).length, of: pen.length, rate: pen.length ? pen.filter((i) => i.penalized).length / pen.length : null },
      },
    };
  }

  private candidates(): InterviewCandidateDto[] {
    return [
      { userId: 7, name: "Chị Lan", email: null, phone: "0901234567", videos: 42, lastRunAt: NOW, paid: true, contactOk: true, avgResult: 4.5, interviews: this.interviews.length, lastInterviewAt: this.interviews[0]?.createdAt ?? null },
      { userId: 9, name: "Anh Minh", email: "minh@example.com", phone: null, videos: 15, lastRunAt: NOW, paid: false, contactOk: false, avgResult: null, interviews: 0, lastInterviewAt: null },
    ];
  }

  private system(): SystemStatusDto {
    const runs = [...this.runs.values()].map((r) => r.detail);
    const dto = (d: RunDetailDto) => ({ id: d.id, userId: 1, status: d.status as "queued" | "running", createdAt: d.createdAt, startedAt: d.startedAt, currentStep: d.currentStep, restarts: d.id === 106 ? 1 : 0 });
    return {
      queue: {
        leader: true,
        worker: true,
        concurrency: this.concurrency ?? 1,
        concurrencyDefault: 1,
        running: runs.filter((d) => d.status === "running").map(dto),
        queued: runs.filter((d) => d.status === "queued").map(dto),
        maxActiveRunsPerUser: 2,
        ffmpegThreads: 8,
        maxRuns: 30,
        pools: [
          {
            resource: "cpu",
            capacity: this.concurrency ?? 1,
            running: [{ runId: 105, userId: 1, step: "split_video", resource: "cpu", since: NOW, position: null }],
            waiting: [
              { runId: 110, userId: 2, step: "split_video", resource: "cpu", since: NOW, position: 1 },
              { runId: 106, userId: 1, step: "render_videos", resource: "cpu", since: NOW, position: 2 },
            ],
          },
          { resource: "gemini", capacity: 8, running: [], waiting: [] },
          { resource: "apify", capacity: 4, running: [], waiting: [] },
          { resource: "download", capacity: 4, running: [], waiting: [] },
        ],
      },
      host: { cpus: 8, loadAvg: [1.2, 0.9, 0.7], memTotalBytes: 16 * 2 ** 30, memFreeBytes: 9 * 2 ** 30, diskFreeBytes: 120 * 2 ** 30, diskTotalBytes: 200 * 2 ** 30, uptimeS: 3 * 86400 + 4 * 3600 },
      recommendedConcurrency: 2,
    };
  }

  /** Phản hồi mẫu cho trang admin (run 301–304 chỉ có ở đây, người dùng không mở). */
  private seed() {
    const at = (h: number) => new Date(Date.parse(NOW) - h * 3_600_000).toISOString();
    const base = { contactOk: false, status: "new" as const, reply: null, resolvedAt: null, stepKey: null, userId: 1 };
    this.feedback.push(
      { ...base, id: 1, runId: 301, videoIndex: null, trigger: "run_failed", stepKey: "compose_videos", ratings: { experience: 2 }, issues: ["should_have_worked"], message: "Link này hôm qua vẫn chạy được, hôm nay lỗi ở bước ghép video.", contactOk: true, createdAt: at(2), context: { runStatus: "failed", failedStep: "compose_videos", errorCode: "E_FFMPEG", errorKind: "system", keyMode: "acme" } },
      { ...base, id: 2, runId: 302, videoIndex: 2, trigger: "missing", ratings: {}, issues: ["missing_video"], message: "Video 2 không có trong thư mục tải về.", createdAt: at(5), context: { runStatus: "success", keyMode: "acme" } },
      { ...base, id: 3, runId: 303, videoIndex: 1, trigger: "overlap", ratings: { result: 3 }, issues: ["overlap_disagree"], message: "Đoạn 3,2 giây là cảnh mở đầu sản phẩm, mình thấy vẫn ổn.", status: "seen", createdAt: at(26), context: { runStatus: "success", keyMode: "acme" } },
      { ...base, id: 4, runId: 304, videoIndex: null, trigger: "success_prompt", ratings: { result: 2 }, issues: ["voiceover"], message: "Giọng đọc hơi nhanh.", createdAt: at(30), context: { runStatus: "success", keyMode: "own" } },
      { ...base, id: 5, runId: 304, videoIndex: null, trigger: "success_prompt", ratings: { result: 5 }, issues: [], message: "", status: "resolved", resolvedAt: at(20), createdAt: at(50), context: { runStatus: "success", keyMode: "acme" } },
    );
    this.incidents.push({ id: 1, runId: 302, kind: "missing_file", detail: { videos: [2], total: 3 }, createdAt: at(6), resolvedAt: null });
  }

  /** = FeedbackService.adminStats */
  feedbackStats() {
    const rated = this.feedback.filter((f) => f.ratings.result);
    const byTrigger: Record<string, number> = {};
    for (const f of this.feedback) byTrigger[f.trigger] = (byTrigger[f.trigger] ?? 0) + 1;
    return {
      new: this.feedback.filter((f) => f.status === "new").length,
      last30: this.feedback.length,
      avgResult: rated.length ? Math.round((rated.reduce((a, f) => a + f.ratings.result!, 0) / rated.length) * 10) / 10 : null,
      contactOpen: this.feedback.filter((f) => f.contactOk && f.status !== "resolved").length,
      openIncidents: this.incidents.filter((i) => !i.resolvedAt).length,
      failed7d: [...this.runs.values()].filter((r) => r.detail.status === "failed").length,
      byTrigger,
    };
  }

  /** Giờ tăng dần (mỗi lần gọi một giây) để tin chưa đọc so sánh được với mốc đã đọc. */
  private stamp(): string {
    return new Date(Date.parse(NOW) + ++this.tick * 1000).toISOString();
  }

  /** Thêm tin vào chủ đề (= SupportService.addMessage). */
  supportMessage(th: FakeThread, author: "user" | "admin", body: string) {
    const at = this.stamp();
    th.messages.push({ id: th.messages.length + 1 + th.id * 1000, author, body, createdAt: at });
    th.lastMessageAt = at;
    if (author === "user") {
      th.userReadAt = at;
      th.status = "open";
    } else th.adminReadAt = at;
  }

  /** Chủ đề mới (người dùng tự mở, hoặc admin trả lời phản hồi). */
  supportThread(subject: string, feedbackId: number | null = null): FakeThread {
    const at = this.stamp();
    const th: FakeThread = { id: this.threads.length + 1, feedbackId, subject, status: "open", createdAt: at, lastMessageAt: at, userReadAt: null, adminReadAt: null, messages: [] };
    this.threads.push(th);
    return th;
  }

  private threadDto(th: FakeThread, viewer: "user" | "admin"): SupportThreadDetailDto {
    const readAt = (viewer === "user" ? th.userReadAt : th.adminReadAt) ?? "";
    const other = viewer === "user" ? "admin" : "user";
    const f = th.feedbackId === null ? undefined : this.feedback.find((x) => x.id === th.feedbackId);
    const last = th.messages.at(-1);
    return {
      id: th.id,
      subject: th.subject,
      status: th.status,
      feedback: f ? { id: f.id, runId: f.runId, videoIndex: f.videoIndex, trigger: f.trigger, ratings: f.ratings, message: f.message, createdAt: f.createdAt } : null,
      createdAt: th.createdAt,
      lastMessageAt: th.lastMessageAt,
      lastMessage: last ? { author: last.author, body: last.body } : null,
      unread: th.messages.filter((m) => m.author === other && m.createdAt > readAt).length,
      messages: th.messages,
    };
  }

  private threadList(viewer: "user" | "admin") {
    return this.threads.toSorted((a, c) => c.lastMessageAt.localeCompare(a.lastMessageAt)).map((th) => this.threadDto(th, viewer));
  }

  /** Phản hồi trả cho người dùng: không có userId / context (giống FeedbackService.dto). */
  private publicFeedback(f: FakeFeedback): FeedbackDto {
    const { userId: _u, context: _c, ...dto } = f;
    return dto;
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
      inFirstWeek: this.freeVideosLeft > 0,
      firstWeekEndsAt: "2026-12-08T00:00:00.000Z",
      freeVideosLeft: this.freeVideosLeft,
      freeVideosTotal: this.freeVideosLeft > 0 ? 10 : 0,
      nextWeeklyResetAt: "2026-12-21T00:00:00.000Z",
      toppedUp: this.tx.filter((t) => t.kind === "topup").reduce((s, t) => s + t.amount, 0),
      bonusLeft: 0,
      bonusTotal: 0,
      bonuses: [],
      storage: { usedBytes: 60 * 1024 * 1024, quotaBytes: quota, packs: this.packs, keepDays: this.packs.length ? 30 : 7 },
      acmeKeysBusy: false,
      freeCancelsLeft: this.freeCancelsLeft,
      freeCancelsTotal: 2,
    };
  }

  /** Như RunsService.get: chi phí AI của run chỉ gửi cho tài khoản Dev (và admin). */
  withCost(d: RunDetailDto): RunDetailDto {
    if (!this.dev) return d;
    return {
      ...d,
      aiCost: {
        vnd: 9_100,
        calls: 4,
        unpriced: [],
        steps: [
          { step: "gemini_reorder", attempt: 1, calls: 1, vnd: 3_200 },
          { step: "gemini_reorder", attempt: 2, calls: 1, vnd: 4_100 },
          { step: "gemini_voiceover", attempt: 1, calls: 2, vnd: 1_800 },
        ],
      },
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
        role: this.dev ? "dev" : "user",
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
    if (pathname === "/api/auth/config") return json({ devLogin: false, otpDev: true, google: this.google });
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

    // hộp thư hỗ trợ của người dùng (nút chuông)
    if (pathname.startsWith("/api/support/")) {
      if (!authed()) return fail(401, "Chưa đăng nhập");
      const text = typeof b.body === "string" ? b.body.trim() : "";
      if (pathname === "/api/support/threads" && method === "GET") {
        const threads = this.threadList("user").map(({ messages: _m, ...th }) => th);
        return json({ threads, unread: threads.reduce((sum, th) => sum + th.unread, 0) });
      }
      if (pathname === "/api/support/threads" && method === "POST") {
        if (!text) return fail(400, "Tin nhắn trống");
        const th = this.supportThread(text.length > 120 ? `${text.slice(0, 119)}…` : text);
        this.supportMessage(th, "user", text);
        return json(this.threadDto(th, "user"), 201);
      }
      if ((m = pathname.match(/^\/api\/support\/threads\/(\d+)(\/messages)?$/))) {
        const th = this.threads.find((x) => x.id === Number(m![1]));
        if (!th) return fail(404, "Không tìm thấy chủ đề");
        if (m[2] && method === "POST") {
          if (!text) return fail(400, "Tin nhắn trống");
          this.supportMessage(th, "user", text);
        }
        th.userReadAt = this.stamp();
        return json({ ...this.threadDto(th, "user"), unread: 0 });
      }
    }

    // admin (trang /acmeemca/kratos): luôn coi như đã đăng nhập admin
    if (pathname.startsWith("/api/acmeemca/kratos/")) {
      const sub = pathname.slice("/api/acmeemca/kratos".length);
      const q = new URLSearchParams(search);
      if (sub === "/session" || sub === "/login" || sub === "/logout") return json({ ok: true });
      if (sub === "/overview") {
        return json({
          counts: { users: 1, runs: this.runs.size, active_runs: 1, paid_balances: 100_000, paid_left_user: 60_000, paid_left_bonus: 0, paid_left_admin: 40_000, feedback_new: this.feedbackStats().new, open_incidents: this.feedbackStats().openIncidents },
          acme: { costThisMonth: { total: 120_000, gemini: 100_000, apify: 2_000, legacy: 18_000, unpriced: [] }, busy: false, acmeMonthlyCap: 2_000_000, acmeKeysPaused: false, geminiPrices: { "gemini-3.8-flash": { input: 0.75, output: 3.75, cachedInput: 0.075 } }, usdVnd: 26_000 },
        });
      }
      if (sub === "/feedback/stats") return json(this.feedbackStats());
      if (sub === "/metrics") return json(this.metrics((q.get("period") ?? "90") as MetricPeriod));
      if (sub === "/metrics/candidates") return json(this.candidates());
      if (sub === "/metrics/interviews" && method === "GET") return json({ items: this.interviews });
      if (sub === "/metrics/interviews" && method === "POST") {
        this.adminWrites.push({ path: sub, body: b });
        const c = this.candidates().find((x) => x.userId === b.userId)!;
        const item: InterviewDto = {
          id: this.interviews.length + 1,
          userId: c.userId,
          userName: c.name,
          channel: b.channel as InterviewDto["channel"],
          views: b.views === null ? null : Number(b.views),
          orders: b.orders === null ? null : Number(b.orders),
          penalized: b.penalized as boolean | null,
          note: String(b.note ?? ""),
          createdAt: NOW,
        };
        this.interviews.unshift(item);
        return json(item, 201);
      }
      if ((m = sub.match(/^\/metrics\/interviews\/(\d+)$/)) && method === "DELETE") {
        this.interviews = this.interviews.filter((i) => i.id !== Number(m![1]));
        return json({ ok: true });
      }
      if (sub === "/system") return json(this.system());
      if (sub === "/system/events") {
        const items = this.systemEvents.filter((e) => q.get("open") !== "1" || !e.resolvedAt);
        return json({ items, total: this.systemEvents.length, open: this.systemEvents.filter((e) => !e.resolvedAt).length, channels: ["telegram"] });
      }
      if ((m = sub.match(/^\/system\/events\/(\d+)\/resolve$/))) {
        const e = this.systemEvents.find((x) => x.id === Number(m![1]));
        if (e) e.resolvedAt = b.resolved === false ? null : new Date().toISOString();
        return json({ ok: true });
      }
      if (sub === "/system/check") return json({ problems: [] });
      if (sub === "/system/alerts/test") return json({ sent: ["telegram"], failed: [] });
      if (sub === "/economics") {
        const group = (chains: number, succeeded: number, videos: number, revenueVnd: number, costVnd: number, lostVnd: number, own = false) => {
          const marginVnd = revenueVnd - (own ? 0 : costVnd);
          return { chains, succeeded, videos, revenueVnd, costVnd, marginVnd, lostVnd, costPerVideo: videos ? Math.round(costVnd / videos) : null, marginPerVideo: videos ? Math.round(marginVnd / videos) : null };
        };
        return json({
          from: "2026-11-17T17:00:00.000Z",
          days: Number(q.get("days") ?? 30),
          usdVnd: 26_000,
          unpriced: [],
          price: { acme: 7_000, own: 5_000 },
          groups: { acme: group(12, 9, 40, 280_000, 96_000, 21_000), own: group(4, 4, 15, 75_000, 30_000, 0, true), probe: group(2, 1, 4, 0, 18_000, 9_000) },
          attempts: [
            { step: "gemini_reorder", attempt: 1, calls: 16, ok: 7, failed: 9, costVnd: 51_200, avgVnd: 3_200 },
            { step: "gemini_reorder", attempt: 2, calls: 9, ok: 6, failed: 3, costVnd: 36_900, avgVnd: 4_100 },
            { step: "gemini_reorder", attempt: 3, calls: 3, ok: 1, failed: 2, costVnd: 15_600, avgVnd: 5_200 },
          ],
          worstChains: [
            { rootId: 6, runIds: [6, 7], keyMode: "acme", status: "failed", videos: 0, revenueVnd: 0, costVnd: 21_000, marginVnd: -21_000, calls: 3 },
            { rootId: 8, runIds: [8], keyMode: "acme", status: "success", videos: 5, revenueVnd: 35_000, costVnd: 12_500, marginVnd: 22_500, calls: 6 },
          ],
          upcoming: { from: "2027-01-01", costPerVideo: 4_800, marginPerVideo: 2_200 },
        });
      }
      if (sub === "/gemini-usage") {
        const row = (calls: number, input: number, output: number, thoughts: number, costUsd: number | null) => ({ calls, input, cached: 0, output, thoughts, costUsd });
        return json({
          from: "2026-11-17T17:00:00.000Z",
          days: Number(q.get("days") ?? 30),
          usdVnd: 26_000,
          prices: {
            "gemini-3.8-flash": [
              { from: null, input: 0.75, output: 3.75, cachedInput: 0.075 },
              { from: "2027-01-01", input: 1.5, output: 7.5, cachedInput: 0.15 },
            ],
          },
          unpriced: ["gemini-3.8-flash-tts"],
          total: { acme: row(42, 3_100_000, 210_000, 95_000, null), own: row(12, 900_000, 60_000, 20_000, 0.9525), probe: row(3, 300_000, 20_000, 9_000, 0.33) },
          byModel: [
            { model: "gemini-3.8-flash", keyMode: "acme", ...row(30, 3_000_000, 150_000, 95_000, 3.16875) },
            { model: "gemini-3.8-flash-tts", keyMode: "acme", ...row(12, 100_000, 60_000, 0, null) },
          ],
          byStep: [{ step: "gemini_reorder", keyMode: "acme", ...row(10, 2_600_000, 60_000, 80_000, 2.475) }],
          byAcmeKey: [{ acmeKeyId: 1, hint: "…a1b2", label: "tài khoản 1", ...row(42, 3_100_000, 210_000, 95_000, null) }],
          byDay: [{ day: "2026-12-16", acme: row(42, 3_100_000, 210_000, 95_000, null), own: row(12, 900_000, 60_000, 20_000, 0.9525), probe: row(3, 300_000, 20_000, 9_000, 0.33) }],
          topRuns: [{ runId: 106, keyMode: "acme", status: "success", videos: 4, ...row(5, 400_000, 20_000, 9_000, 0.4) }],
        });
      }
      if (sub === "/settings" && method === "GET") return json({ acmeMonthlyCap: 500_000, acmeKeysPaused: false, pipelineConcurrency: this.concurrency, unusedScenesPercent: this.unusedScenesPercent });
      if (sub === "/settings" && method === "PUT") {
        this.adminWrites.push({ path: sub, body: b });
        if (b.pipelineConcurrency !== undefined) this.concurrency = b.pipelineConcurrency as number | null;
        if (b.unusedScenesPercent !== undefined) this.unusedScenesPercent = (b.unusedScenesPercent as number | null) ?? 10;
        return json({ ok: true, unusedScenesPercent: this.unusedScenesPercent });
      }
      if ((m = sub.match(/^\/users\/(\d+)$/))) {
        if (method === "PATCH") {
          this.adminWrites.push({ path: sub, body: b });
          if (b.maxActiveRuns !== undefined) this.userMaxActiveRuns = b.maxActiveRuns as number | null;
          if (b.internal !== undefined) this.userInternal = b.internal as boolean;
          if (b.role !== undefined) this.dev = b.role === "dev";
        }
        const me = this.me();
        return json({
          user: { ...me.user, status: "active", note: null, lastSeenAt: NOW, termsAcceptedAt: NOW, maxActiveRuns: this.userMaxActiveRuns, maxActiveRunsDefault: 2, internal: this.userInternal, freeExhaustedAt: null },
          wallet: me.wallet,
          adminCredits: { granted: 50_000, revoked: 10_000 },
          paidLeft: { user: 60_000, bonus: 0, admin: 40_000 },
          keys: this.profile(),
          sessions: [],
          ledger: [],
          orders: [],
          runs: [],
        });
      }
      if (sub === "/feedback") {
        const items = this.feedback
          .filter((f) => (!q.get("status") || f.status === q.get("status")) && (!q.get("trigger") || f.trigger === q.get("trigger")))
          .toSorted((a, c) => c.createdAt.localeCompare(a.createdAt))
          .map((f) => {
            const run = f.runId ? this.runs.get(f.runId)?.detail : undefined;
            return {
              ...f,
              threadId: this.threads.find((th) => th.feedbackId === f.id)?.id ?? null,
              user: { id: f.userId, name: this.name, phone: PHONE, email: null },
              run: { title: run?.title ?? `Lần chạy thử #${f.runId}`, status: String(f.context.runStatus ?? run?.status ?? "success") },
            };
          });
        return json({ items, total: items.length });
      }
      if ((m = sub.match(/^\/feedback\/(\d+)$/)) && method === "PATCH") {
        const f = this.feedback.find((x) => x.id === Number(m![1]));
        if (!f) return fail(404, "Không tìm thấy phản hồi");
        if (typeof b.status === "string") {
          f.status = b.status as FakeFeedback["status"];
          f.resolvedAt = f.status === "resolved" ? (f.resolvedAt ?? new Date().toISOString()) : null;
        }
        if (b.reply !== undefined) {
          const reply = typeof b.reply === "string" && b.reply.trim() ? b.reply.trim() : null;
          // lời trả lời mới thành tin trong chủ đề của phản hồi (= SupportService.replyToFeedback)
          if (reply && reply !== f.reply) {
            const th = this.threads.find((x) => x.feedbackId === f.id) ?? this.supportThread(`Phản hồi về lần chạy #${f.runId}`, f.id);
            this.supportMessage(th, "admin", reply);
          }
          f.reply = reply;
        }
        return json(this.publicFeedback(f));
      }
      if (sub === "/support/unread") {
        return json({ unread: this.threadList("admin").filter((th) => th.unread > 0).length });
      }
      if (sub === "/support/threads") {
        const status = q.get("status");
        const threads = this.threadList("admin")
          .filter((th) => !status || th.status === status)
          .map(({ messages: _m, ...th }) => ({ ...th, user: { id: 1, name: this.name, phone: PHONE, email: null } }));
        return json({ threads, unread: this.threadList("admin").filter((th) => th.unread > 0).length });
      }
      if ((m = sub.match(/^\/support\/threads\/(\d+)(\/messages)?$/))) {
        const th = this.threads.find((x) => x.id === Number(m![1]));
        if (!th) return fail(404, "Không tìm thấy chủ đề");
        if (m[2] && method === "POST") {
          if (typeof b.body !== "string" || !b.body.trim()) return fail(400, "Tin nhắn trống");
          this.supportMessage(th, "admin", b.body.trim());
          const f = th.feedbackId === null ? undefined : this.feedback.find((x) => x.id === th.feedbackId);
          if (f) f.reply = b.body.trim();
        } else if (method === "PATCH") th.status = b.status === "closed" ? "closed" : "open";
        th.adminReadAt = this.stamp();
        return json({ ...this.threadDto(th, "admin"), user: { id: 1, name: this.name, phone: PHONE, email: null } });
      }
      if (sub === "/incidents") return json(this.incidents.filter((i) => q.get("open") !== "1" || !i.resolvedAt).map((i) => ({ ...i, userId: 1, feedbackCount: this.feedback.filter((f) => f.runId === i.runId).length })));
      if ((m = sub.match(/^\/incidents\/(\d+)\/resolve$/))) {
        const i = this.incidents.find((x) => x.id === Number(m![1]));
        if (i) i.resolvedAt = b.resolved === false ? null : new Date().toISOString();
        return json({ ok: true });
      }
      return json({ items: [], total: 0 });
    }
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
      // như RateLimitGuard và giới hạn trong RunsService.startRun
      if (this.rateLimited) return fail(429, "Quá nhiều yêu cầu", { code: "E_TOO_MANY_REQUESTS", retryAfterS: 90 });
      const active = [...this.runs.values()].filter((r) => r.detail.status === "queued" || r.detail.status === "running").length;
      if (this.maxActiveRuns !== undefined && active >= this.maxActiveRuns) {
        return fail(429, `Bạn đang có ${active} lần chạy chưa xong`, { code: "E_TOO_MANY_RUNS", active, limit: this.maxActiveRuns });
      }
      if (b.probe === true && !this.dev) return fail(403, "Chỉ tài khoản Dev được tạo run đo chi phí");
      const id = this.nextRunId++;
      const run = fakeRun(id, "running", []);
      run.detail.sourceUrl = b.sourceUrl;
      run.detail.probe = b.probe === true;
      if (b.params && typeof b.params === "object") run.detail.params = b.params as RunDetailDto["params"];
      this.runs.set(id, run);
      return json(run.detail);
    }
    if (pathname === "/api/videos/lookup") {
      if (!this.signedIn) return fail(401, "Chưa đăng nhập");
      const url = new URLSearchParams(search).get("url") ?? "";
      return json(this.videos.get(url) ?? { awemeId: null, known: false, title: null, durationS: null, stored: false, runs: 0, suggestion: null });
    }
    if ((m = pathname.match(/^\/api\/runs\/(\d+)\/suggestion$/))) {
      if (!this.runs.has(Number(m[1]))) return fail(404, "Không tìm thấy lần chạy");
      return json({ suggestion: this.suggestions.get(Number(m[1])) ?? null });
    }
    if ((m = pathname.match(/^\/api\/runs\/(\d+)(?:\/(events|videos|queue|cancel|resume|rerun|clean|storage|feedback)|\/steps\/(\w+)\/log)?$/))) {
      const id = Number(m[1]);
      const found = this.runs.get(id);
      if (!found) return fail(404, "Không tìm thấy lần chạy");
      const d = found.detail;
      switch (m[2]) {
        case "queue":
          const waiting = d.steps.find((s) => s.waitingFor);
          return json({
            queue:
              d.status === "queued"
                ? { kind: "run", position: this.queuePosition }
                : waiting
                  ? { kind: "step", step: waiting.key, resource: waiting.waitingFor, position: this.queuePosition }
                  : null,
          });
        case "events":
          return { status: 200, contentType: "text/event-stream", body: `data: ${JSON.stringify({ type: "snapshot", run: this.withCost(d) })}\n\n` };
        case "videos":
          // giống RunsService.videos: video thiếu file → tự ghi sự cố (mỗi run một lần)
          if (found.videos.videos.some((v) => v.missing) && !this.incidents.some((i) => i.runId === id)) {
            const missing = found.videos.videos.filter((v) => v.missing).map((v) => v.index);
            this.incidents.push({ id: this.incidents.length + 1, runId: id, kind: "missing_file", detail: { videos: missing, total: found.videos.videos.length }, createdAt: new Date().toISOString(), resolvedAt: null });
          }
          return json(found.videos);
        case "feedback": {
          if (method === "GET") return json(this.feedback.filter((f) => f.runId === id).toReversed().map((f) => this.publicFeedback(f)));
          if (this.failFeedback) return fail(500, "lỗi giả lập");
          const ratings = (b.ratings ?? {}) as FeedbackDto["ratings"];
          const issues = (Array.isArray(b.issues) ? b.issues : []) as FeedbackDto["issues"];
          const message = typeof b.message === "string" ? b.message.trim() : "";
          if (!Object.keys(ratings).length && !issues.length && !message) return fail(400, "Chọn ít nhất một mức đánh giá, một vấn đề, hoặc viết vài dòng");
          const failedStep = d.steps.find((s) => s.status === "failed");
          const fb: FakeFeedback = {
            id: this.feedback.length + 1,
            runId: id,
            userId: 1,
            videoIndex: typeof b.videoIndex === "number" ? b.videoIndex : null,
            ratings,
            issues,
            message,
            contactOk: b.contactOk === true,
            trigger: (typeof b.trigger === "string" ? b.trigger : "manual") as FakeFeedback["trigger"],
            stepKey: (typeof b.stepKey === "string" ? b.stepKey : null) as FakeFeedback["stepKey"],
            status: "new",
            reply: null,
            resolvedAt: null,
            context: { runStatus: d.status, failedStep: failedStep?.key ?? null, errorCode: failedStep?.errorCode ?? null, keyMode: d.billing?.keyMode ?? null },
            createdAt: new Date().toISOString(),
          };
          this.feedback.push(fb);
          return json(this.publicFeedback(fb));
        }
        case "cancel": {
          // như BillingService.settleCancel: bước Gemini đã xong lúc bấm, lượt miễn phí của tuần rồi mới tính phí
          const gemini = d.billing?.keyMode === "acme" ? d.steps.filter((x) => x.status === "success" && isGeminiStep(x.key)).length : 0;
          setStatus(d, "cancelled");
          if (d.billing) {
            const free = gemini > 0 && this.freeCancelsLeft > 0;
            const fee = gemini > 0 && !free ? cancelFee(gemini) : 0;
            if (free) this.freeCancelsLeft--;
            if (fee) this.paid -= fee;
            d.billing = { ...d.billing, held: 0, charged: fee, chargedVideos: 0, cancelGeminiSteps: gemini, cancelFree: free };
          }
          return json(d);
        }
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
      return json(this.withCost(d));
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
    voice: index === 2 ? "Zephyr" : "Charon",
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
    waitingFor: null,
    fromCache: false,
  };
}

/** Trạng thái các bước theo trạng thái run: xong hết / lỗi ở bước 6 / đang chạy bước 4 / huỷ ở bước 4. */
function stepsFor(status: RunStatus): RunStepDto[] {
  const at = status === "failed" ? 5 : 3;
  return STEPS.map((s, i) => {
    if (status === "success") return step(s.key, i, "success");
    if (i < at) return step(s.key, i, "success");
    if (status === "queued") return step(s.key, i, "pending");
    if (i === at) return step(s.key, i, status === "failed" ? "failed" : status === "running" ? "running" : "cancelled");
    return step(s.key, i, status === "running" ? "pending" : "skipped");
  });
}

function setStatus(d: RunDetailDto, status: RunStatus) {
  d.status = status;
  d.steps = stepsFor(status);
  d.finishedAt = status === "running" || status === "queued" ? null : NOW;
  d.currentStep = status === "running" ? d.steps.find((s) => s.status === "running")!.key : null;
  d.failedStep = status === "failed" ? d.steps.find((s) => s.status === "failed")!.key : null;
}

function fakeRun(id: number, status: RunStatus, videos: FinalVideoDto[]): FakeRun {
  const finished = status !== "running" && status !== "queued";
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
      plannedVideos: null,
      refunded: 0,
      cancelGeminiSteps: null,
      cancelFree: false,
      keptUntil: status === "success" ? "2026-12-30T00:00:00.000Z" : null,
      partsKeptUntil: null,
      filesDeletedAt: null,
    },
    params: { REORDER_SOURCE_RUN_MAX_S: LIMIT, REORDER_MAX_SHARED_RUN_S: LIMIT },
    context: { title: `Lần chạy thử #${id}`, durationS: 60 },
    result: null,
    steps: [],
    retry: { limit: 3, runs: {}, prior: {} },
  } as unknown as RunDetailDto;
  setStatus(detail, status);
  if (finished) detail.finishedAt = "2026-12-10T00:10:00.000Z";
  return { detail, videos: { videos, report: videos.length ? "stats.txt" : null } };
}
