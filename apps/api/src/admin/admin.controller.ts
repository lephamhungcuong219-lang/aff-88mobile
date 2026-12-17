import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { isGeminiPriceStep, storagePlan, type GeminiPrices, type GeminiPriceStep, type RunStatus, type StoragePlanId } from "@media/shared";
import { AuthService } from "../auth/auth.service.js";
import { BillingService } from "../billing/billing.service.js";
import { MAX_PIPELINE_CONCURRENCY, SettingsService } from "../billing/settings.service.js";
import { GeminiUsageService } from "../billing/gemini-usage.service.js";
import { clearCookie, clientIp, intOrNull, obj, setCookie } from "../common/http.js";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { AcmeKeysService } from "../profiles/acme-keys.service.js";
import { ProfilesService } from "../profiles/profiles.service.js";
import { RetentionService } from "../retention/retention.service.js";
import { FeedbackService } from "../runs/feedback.service.js";
import { RunsRepository } from "../runs/runs.repository.js";
import { RunsService } from "../runs/runs.service.js";
import { PipelineService } from "../pipeline/pipeline.service.js";
import { AlertsService } from "../system/alerts.service.js";
import { VideosService } from "../videos/videos.service.js";
import { MonitorService } from "../system/monitor.service.js";
import { ADMIN_COOKIE, ADMIN_SESSION_HOURS, AdminGuard, AdminSessions, safeEqual } from "./admin.guard.js";
import { AdminService } from "./admin.service.js";
import { MetricsService } from "./metrics.service.js";

const RUN_STATUSES: RunStatus[] = ["queued", "running", "success", "failed", "cancelled", "interrupted"];

function page(q: { limit?: string; offset?: string }, max = 200) {
  return { limit: Math.min(Math.max(Number(q.limit) || 50, 1), max), offset: Math.max(Number(q.offset) || 0, 0) };
}

function note(body: Record<string, unknown>): string | null {
  return typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 500) : null;
}

function dateOrNull(raw: unknown, field: string): Date | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const d = new Date(String(raw));
  if (Number.isNaN(d.getTime())) throw new BadRequestException(`${field} không hợp lệ`);
  return d;
}

/** Đăng nhập trang admin (không qua AdminGuard). */
@Controller("api/acmeemca/kratos")
export class AdminSessionController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly admin: AdminService,
    private readonly sessions: AdminSessions,
    private readonly auth: AuthService,
  ) {}

  @Post("login")
  @HttpCode(200)
  async login(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = this.config.adminToken;
    if (!token) throw new NotFoundException(); // chưa đặt ADMIN_TOKEN: làm như không có trang này
    const given = obj(body).token;
    if (typeof given !== "string" || !safeEqual(given.trim(), token)) {
      await this.admin.audit("login_failed", null, {}, clientIp(req));
      throw new UnauthorizedException("Sai mã truy cập");
    }
    // phiên admin và phiên người dùng loại trừ nhau: thu hồi phiên cũ (cả hai loại) trên trình duyệt này trước
    await this.sessions.revoke(req);
    await this.auth.endUserSession(req, res);
    const session = await this.sessions.create(req);
    setCookie(res, ADMIN_COOKIE, session, { maxAgeS: ADMIN_SESSION_HOURS * 3600, secure: this.config.auth.cookieSecure });
    await this.admin.audit("login", null, {}, clientIp(req));
    return { ok: true };
  }

  @Post("logout")
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.sessions.revoke(req);
    clearCookie(res, ADMIN_COOKIE);
    return { ok: true };
  }
}

/**
 * Backdoor cho dev: xem / sửa mọi dữ liệu người dùng. Mọi thao tác thay đổi dữ liệu ghi vào admin_audit.
 */
@Controller("api/acmeemca/kratos")
@UseGuards(AdminGuard)
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly auth: AuthService,
    private readonly billing: BillingService,
    private readonly settings: SettingsService,
    private readonly profiles: ProfilesService,
    private readonly acmeKeys: AcmeKeysService,
    private readonly geminiUsage: GeminiUsageService,
    private readonly runs: RunsService,
    private readonly runsRepo: RunsRepository,
    private readonly retention: RetentionService,
    private readonly feedback: FeedbackService,
    private readonly pipeline: PipelineService,
    private readonly alerts: AlertsService,
    private readonly monitor: MonitorService,
    private readonly metrics: MetricsService,
    private readonly videoInsights: VideosService,
  ) {}

  private log(req: Request, action: string, target: string | null, detail: Record<string, unknown> = {}) {
    return this.admin.audit(action, target, detail, clientIp(req));
  }

  @Get("session")
  session() {
    return { ok: true };
  }

  @Get("overview")
  overview() {
    return this.admin.overview();
  }

  // ----- Chỉ số MVP -----

  /** ?period=30 | 90 | all (theo ngày đăng ký). */
  @Get("metrics")
  mvpMetrics(@Query("period") period?: string) {
    return this.metrics.mvp(MetricsService.period(period));
  }

  @Get("metrics/candidates")
  candidates() {
    return this.metrics.candidates();
  }

  @Get("metrics/interviews")
  async interviews(@Query("userId") userId?: string) {
    return { items: await this.metrics.interviews(userId ? Number(userId) || -1 : undefined) };
  }

  @Post("metrics/interviews")
  async addInterview(@Body() body: unknown, @Req() req: Request) {
    const item = await this.metrics.addInterview(body);
    await this.log(req, "interview.add", `user:${item.userId}`, { id: item.id });
    return item;
  }

  @Delete("metrics/interviews/:id")
  async deleteInterview(@Param("id", ParseIntPipe) id: number, @Req() req: Request) {
    await this.metrics.deleteInterview(id);
    await this.log(req, "interview.delete", `interview:${id}`);
    return { ok: true };
  }

  // ----- Người dùng -----

  @Get("users")
  users(@Query() q: { q?: string; limit?: string; offset?: string }) {
    return this.admin.users({ q: q.q, ...page(q) });
  }

  @Get("users/:id")
  user(@Param("id", ParseIntPipe) id: number) {
    return this.admin.user(id);
  }

  /** Body: name, status (active|disabled), note, preferredKeys, termsAccepted, createdAt, maxActiveRuns (null = mặc định). */
  @Patch("users/:id")
  async updateUser(@Param("id", ParseIntPipe) id: number, @Body() body: unknown, @Req() req: Request) {
    await this.admin.updateUser(id, obj(body));
    await this.log(req, "user.update", `user:${id}`, obj(body));
    return this.admin.user(id);
  }

  /** Cấp (+) / thu hồi (−) credit. Body: { pool: "paid" | "free", amount, note }. */
  @Post("users/:id/credits")
  @HttpCode(200)
  async credits(@Param("id", ParseIntPipe) id: number, @Body() raw: unknown, @Req() req: Request) {
    const body = obj(raw);
    const pool = body.pool === "free" ? "free" : body.pool === "paid" ? "paid" : null;
    const amount = intOrNull(body.amount);
    if (!pool || amount === null) throw new BadRequestException("Cần pool (paid | free) và amount (số nguyên, âm = thu hồi)");
    const reason = note(body);
    if (!reason) throw new BadRequestException("Cần ghi chú lý do");
    await this.admin.userRow(id);
    const wallet = await this.billing.adjust(id, pool, amount, reason);
    await this.log(req, amount > 0 ? "credits.grant" : "credits.revoke", `user:${id}`, { pool, amount, note: reason });
    return wallet;
  }

  /** Đặt số lượt miễn phí tuần đầu đã dùng. Body: { used }. */
  @Post("users/:id/free-videos")
  @HttpCode(200)
  async freeVideos(@Param("id", ParseIntPipe) id: number, @Body() raw: unknown, @Req() req: Request) {
    const used = intOrNull(obj(raw).used);
    if (used === null) throw new BadRequestException("Cần used");
    const wallet = await this.billing.setFreeVideosUsed(id, used);
    await this.log(req, "free_videos.set", `user:${id}`, { used });
    return wallet;
  }

  /** Cấp lại 50.000đ credit miễn phí tuần này ngay. */
  @Post("users/:id/weekly-reset")
  @HttpCode(200)
  async weeklyReset(@Param("id", ParseIntPipe) id: number, @Req() req: Request) {
    const wallet = await this.billing.forceWeeklyReset(id);
    await this.log(req, "weekly.reset", `user:${id}`);
    return wallet;
  }

  /** Gói dung lượng: { plan, days } cấp thêm một gói hạn `days` ngày từ bây giờ; { expire: true } cho mọi gói hết hạn ngay. Không trừ / hoàn credit. */
  @Post("users/:id/storage-pack")
  @HttpCode(200)
  async storagePack(@Param("id", ParseIntPipe) id: number, @Body() raw: unknown, @Req() req: Request) {
    const body = obj(raw);
    if (body.expire === true) {
      const wallet = await this.billing.expirePacks(id);
      await this.log(req, "storage_pack.expire", `user:${id}`, {});
      return wallet;
    }
    const plan = (typeof body.plan === "string" ? body.plan : "1gb") as StoragePlanId;
    const days = intOrNull(body.days) ?? storagePlan(plan)?.days ?? 0;
    const wallet = await this.billing.grantPack(id, plan, days);
    await this.log(req, "storage_pack.grant", `user:${id}`, { plan, days });
    return wallet;
  }

  /** Vào tài khoản người dùng: mở phiên của người đó trên trình duyệt đang dùng (cookie acme_sid). */
  @Post("users/:id/impersonate")
  @HttpCode(200)
  async impersonate(@Param("id", ParseIntPipe) id: number, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const user = await this.admin.userRow(id);
    if (user.status !== "active") throw new BadRequestException("Tài khoản đang bị khoá");
    await this.auth.createSession(id, req, res, "admin");
    await this.log(req, "user.impersonate", `user:${id}`);
    return { ok: true };
  }

  @Post("users/:id/sessions/revoke")
  @HttpCode(200)
  async revokeAll(@Param("id", ParseIntPipe) id: number, @Req() req: Request) {
    const revoked = await this.admin.revokeSessions(id);
    await this.log(req, "sessions.revoke_all", `user:${id}`, { revoked });
    return { revoked };
  }

  @Delete("sessions/:id")
  async revokeSession(@Param("id", ParseIntPipe) id: number, @Req() req: Request) {
    await this.admin.revokeSession(id);
    await this.log(req, "session.revoke", `session:${id}`);
    return { ok: true };
  }

  // ----- Key / token -----

  @Put("users/:id/keys/:key")
  async setUserKey(@Param("id", ParseIntPipe) id: number, @Param("key") key: string, @Body() body: unknown, @Req() req: Request) {
    await this.admin.userRow(id);
    const profile = await this.profiles.setKey(id, key, body);
    await this.log(req, "user_key.set", `user:${id}`, { key });
    return profile;
  }

  @Delete("users/:id/keys/:key")
  async deleteUserKey(@Param("id", ParseIntPipe) id: number, @Param("key") key: string, @Req() req: Request) {
    await this.admin.userRow(id);
    const profile = await this.profiles.deleteKey(id, key);
    await this.log(req, "user_key.delete", `user:${id}`, { key });
    return profile;
  }

  // ----- Kho key của Acme (nhiều key mỗi loại, xoay vòng) -----

  @Get("acme-keys")
  async acmeKeyList() {
    return { items: await this.acmeKeys.list(), ready: await this.acmeKeys.ready() };
  }

  /** Body: { kind: "apifyToken" | "geminiApiKey", value, label? }. */
  @Post("acme-keys")
  async addAcmeKey(@Body() body: unknown, @Req() req: Request) {
    const b = obj(body);
    const key = await this.acmeKeys.add(b);
    await this.log(req, "acme_key.add", `acme_key:${key.id}`, { kind: key.kind, hint: key.hint, label: key.label });
    return key;
  }

  /** Body: { label?, enabled?, reset? } — reset: bỏ trạng thái hỏng / nghỉ để dùng lại ngay. */
  @Patch("acme-keys/:id")
  async updateAcmeKey(@Param("id", ParseIntPipe) id: number, @Body() body: unknown, @Req() req: Request) {
    const b = obj(body);
    const key = await this.acmeKeys.update(id, b);
    await this.log(req, "acme_key.update", `acme_key:${id}`, { label: b.label, enabled: b.enabled, reset: b.reset });
    return key;
  }

  @Delete("acme-keys/:id")
  async deleteAcmeKey(@Param("id", ParseIntPipe) id: number, @Req() req: Request) {
    await this.acmeKeys.remove(id);
    await this.log(req, "acme_key.delete", `acme_key:${id}`, {});
    return { ok: true };
  }

  // ----- Run / video thành phẩm -----

  /** `userId`: id người dùng, hoặc "legacy" cho run cũ không gắn tài khoản. */
  @Get("runs")
  listRuns(@Query() q: { userId?: string; status?: string; limit?: string; offset?: string }) {
    const userId = q.userId === "legacy" ? "legacy" : (intOrNull(q.userId) ?? undefined);
    const status = RUN_STATUSES.find((s) => s === q.status);
    return this.runsRepo.list({ ...page(q), status, userId });
  }

  @Get("runs/:id")
  run(@Param("id", ParseIntPipe) id: number) {
    return this.runs.get(id, null);
  }

  @Get("runs/:id/videos")
  videos(@Param("id", ParseIntPipe) id: number) {
    return this.runs.videos(id, null);
  }

  @Get("runs/:id/storage")
  storage(@Param("id", ParseIntPipe) id: number) {
    return this.runs.storage(id, null);
  }

  /** Gán run (cả chuỗi dùng chung thư mục job) cho người dùng. Body: { userId | null }. */
  @Post("runs/:id/assign")
  @HttpCode(200)
  async assign(@Param("id", ParseIntPipe) id: number, @Body() raw: unknown, @Req() req: Request) {
    const body = obj(raw);
    const userId = body.userId === null ? null : intOrNull(body.userId);
    if (userId === null && body.userId !== null) throw new BadRequestException("Cần userId (hoặc null)");
    await this.admin.assignRun(id, userId);
    await this.log(req, "run.assign", `run:${id}`, { userId });
    return this.runs.get(id, null);
  }

  /** Đặt hạn lưu video. Body: { until | null } (null = theo mặc định 7 / 30 ngày). */
  @Post("runs/:id/keep-until")
  @HttpCode(200)
  async keepUntil(@Param("id", ParseIntPipe) id: number, @Body() raw: unknown, @Req() req: Request) {
    const until = dateOrNull(obj(raw).until, "until");
    await this.admin.setKeepUntil(id, until);
    await this.log(req, "run.keep_until", `run:${id}`, { until: until?.toISOString() ?? null });
    return this.runs.get(id, null);
  }

  @Post("runs/:id/refund")
  @HttpCode(200)
  async refund(@Param("id", ParseIntPipe) id: number, @Body() raw: unknown, @Req() req: Request) {
    const reason = note(obj(raw));
    await this.billing.refundRun(id, reason);
    await this.log(req, "run.refund", `run:${id}`, { note: reason });
    return this.runs.get(id, null);
  }

  @Post("runs/:id/cancel")
  @HttpCode(200)
  async cancel(@Param("id", ParseIntPipe) id: number, @Req() req: Request) {
    const run = await this.runs.cancel(id, null);
    await this.log(req, "run.cancel", `run:${id}`);
    return run;
  }

  @Post("runs/:id/clean")
  @HttpCode(200)
  async clean(@Param("id", ParseIntPipe) id: number, @Req() req: Request) {
    const result = await this.runs.clean(id, null);
    await this.log(req, "run.clean", `run:${id}`, { ...result });
    return result;
  }

  /** Xoá file (cả video final) nhưng giữ bản ghi run và giao dịch. */
  @Post("runs/:id/delete-files")
  @HttpCode(200)
  async deleteFiles(@Param("id", ParseIntPipe) id: number, @Req() req: Request) {
    const result = await this.runs.deleteFiles(id);
    await this.log(req, "run.delete_files", `run:${id}`, { ...result });
    return result;
  }

  @Delete("runs/:id")
  async removeRun(@Param("id", ParseIntPipe) id: number, @Req() req: Request) {
    const result = await this.runs.remove(id, null);
    await this.log(req, "run.delete", `run:${id}`, { ...result });
    return result;
  }

  // ----- Phản hồi của người dùng, sự cố tự phát hiện -----

  @Get("feedback")
  feedbackList(@Query() q: { status?: string; trigger?: string; limit?: string; offset?: string }) {
    return this.feedback.adminList({ status: q.status || undefined, trigger: q.trigger || undefined, ...page(q) });
  }

  @Get("feedback/stats")
  feedbackStats() {
    return this.feedback.adminStats();
  }

  /** Body: { status?: "new" | "seen" | "resolved", reply?: string | null } (reply: lời nhắn người dùng thấy). */
  @Patch("feedback/:id")
  async updateFeedback(@Param("id", ParseIntPipe) id: number, @Body() raw: unknown, @Req() req: Request) {
    const out = await this.feedback.adminUpdate(id, raw);
    const body = obj(raw);
    await this.log(req, "feedback.update", `feedback:${id}`, { status: body.status ?? null, reply: typeof body.reply === "string" ? body.reply.slice(0, 200) : null });
    return out;
  }

  @Get("incidents")
  incidents(@Query() q: { open?: string; limit?: string; offset?: string }) {
    return this.feedback.incidents({ open: q.open === "1", ...page(q) });
  }

  /** Body: { resolved: boolean }. */
  @Post("incidents/:id/resolve")
  @HttpCode(200)
  async resolveIncident(@Param("id", ParseIntPipe) id: number, @Body() raw: unknown, @Req() req: Request) {
    const resolved = obj(raw).resolved !== false;
    await this.feedback.resolveIncident(id, resolved);
    await this.log(req, resolved ? "incident.resolve" : "incident.reopen", `incident:${id}`);
    return { ok: true };
  }

  // ----- Kho video gốc và các bộ tham số người dùng đã thử (videos/) -----

  @Get("videos")
  videoList(@Query() q: { q?: string; limit?: string; offset?: string }) {
    return this.videoInsights.adminList({ query: q.q || undefined, ...page(q) });
  }

  @Get("videos/:awemeId")
  videoDetail(@Param("awemeId") awemeId: string) {
    return this.videoInsights.adminGet(awemeId);
  }

  /** Xoá file khỏi kho (lần sau phải tải lại); lịch sử run và điểm các bộ tham số vẫn giữ. */
  @Delete("videos/:awemeId/file")
  async evictVideo(@Param("awemeId") awemeId: string, @Req() req: Request) {
    await this.videoInsights.adminEvict(awemeId);
    await this.log(req, "video.evict", `video:${awemeId}`);
    return { ok: true };
  }

  // ----- Nạp tiền / giao dịch -----

  @Get("orders")
  orders(@Query() q: { userId?: string; status?: string; limit?: string; offset?: string }) {
    return this.billing.listOrders({ userId: intOrNull(q.userId) ?? undefined, status: q.status || undefined, ...page(q) });
  }

  /** Ghi nhận đã nhận tiền (đối soát tay). Body: { amount? } số tiền thật nhận được, { note? }. */
  @Post("orders/:code/mark-paid")
  @HttpCode(200)
  async markPaid(@Param("code") code: string, @Body() raw: unknown, @Req() req: Request) {
    const body = obj(raw);
    const order = await this.billing.markOrderPaid(code, { actor: "admin", received: intOrNull(body.amount), note: note(body) ?? "Admin xác nhận" });
    await this.log(req, "order.mark_paid", `order:${order.code}`, { amount: order.amount, bonus: order.bonus });
    return order;
  }

  @Post("orders/:code/expire")
  @HttpCode(200)
  async expire(@Param("code") code: string, @Req() req: Request) {
    const row = await this.billing.expireOrder(code, "admin");
    await this.log(req, "order.expire", `order:${row.code}`);
    return this.billing.orderDto(row);
  }

  @Get("ledger")
  ledger(@Query() q: { userId?: string; kind?: string; limit?: string; offset?: string }) {
    return this.billing.ledgerAll({ userId: intOrNull(q.userId) ?? undefined, kind: q.kind || undefined, ...page(q) });
  }

  @Get("payment-events")
  paymentEvents(@Query() q: { status?: string; limit?: string; offset?: string }) {
    const { limit, offset } = page(q);
    return this.admin.paymentEvents(limit, offset, q.status || undefined);
  }

  // ----- Hệ thống -----

  @Get("settings")
  getSettings() {
    return this.settings.get();
  }

  /**
   * Body: { acmeMonthlyCap?, acmeKeysPaused?, pipelineConcurrency? (số, 0 = tạm dừng; null = theo server),
   * unusedScenesPercent? (0–100: % thời lượng video gốc kế hoạch được bỏ sót khi "Dùng hết mọi cảnh"; null = mặc định),
   *   geminiPrices? ({ model: [{ from, input, output, cachedInput? }] } USD / 1 triệu token: thay cả bảng), usdVnd? }.
   */
  @Put("settings")
  async putSettings(@Body() raw: unknown, @Req() req: Request) {
    const body = obj(raw);
    const patch: { acmeMonthlyCap?: number; acmeKeysPaused?: boolean; pipelineConcurrency?: number | null; unusedScenesPercent?: number | null; geminiPrices?: GeminiPrices; usdVnd?: number } = {};
    if (body.unusedScenesPercent !== undefined) {
      const v = body.unusedScenesPercent;
      if (v !== null && (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 100)) {
        throw new BadRequestException("unusedScenesPercent phải là số 0–100, hoặc null");
      }
      patch.unusedScenesPercent = v === null ? null : Math.round(v * 10) / 10;
    }
    if (body.usdVnd !== undefined) {
      const rate = intOrNull(body.usdVnd);
      if (rate === null || rate <= 0) throw new BadRequestException("usdVnd phải là số nguyên > 0");
      patch.usdVnd = rate;
    }
    if (body.geminiPrices !== undefined) {
      const raw = body.geminiPrices;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new BadRequestException("geminiPrices phải là object { model: [mốc giá] }");
      const prices: GeminiPrices = {};
      for (const [model, steps] of Object.entries(raw)) {
        const name = model.trim();
        const list: unknown[] = Array.isArray(steps) ? steps : [];
        if (!/^[\w.\-]{1,100}$/.test(name) || list.length === 0 || list.length > 20 || !list.every(isGeminiPriceStep)) {
          throw new BadRequestException(`Giá của model "${model}" không hợp lệ`);
        }
        const valid = list as GeminiPriceStep[];
        if (new Set(valid.map((p) => p.from ?? "")).size !== valid.length) throw new BadRequestException(`Model "${model}" có hai mốc giá cùng ngày`);
        prices[name] = valid
          .map((p) => ({ from: p.from ?? null, input: p.input, output: p.output, ...(p.cachedInput !== undefined ? { cachedInput: p.cachedInput } : {}) }))
          .sort((a, b) => (a.from ?? "").localeCompare(b.from ?? ""));
      }
      patch.geminiPrices = prices;
    }
    if (body.pipelineConcurrency !== undefined) {
      const n = body.pipelineConcurrency === null ? null : intOrNull(body.pipelineConcurrency);
      if (body.pipelineConcurrency !== null && (n === null || n < 0 || n > MAX_PIPELINE_CONCURRENCY)) {
        throw new BadRequestException(`pipelineConcurrency phải là số nguyên 0–${MAX_PIPELINE_CONCURRENCY}, hoặc null`);
      }
      patch.pipelineConcurrency = n;
    }
    if (body.acmeMonthlyCap !== undefined) {
      const cap = intOrNull(body.acmeMonthlyCap);
      if (cap === null || cap < 0) throw new BadRequestException("acmeMonthlyCap phải là số nguyên >= 0");
      patch.acmeMonthlyCap = cap;
    }
    if (body.acmeKeysPaused !== undefined) patch.acmeKeysPaused = !!body.acmeKeysPaused;
    const settings = await this.settings.set(patch);
    await this.log(req, "settings.update", "settings", patch);
    // có thể vừa tăng số run chạy cùng lúc: chạy thêm run đang chờ ngay
    if (patch.pipelineConcurrency !== undefined) this.pipeline.enqueue();
    return settings;
  }

  /** Thu chi theo chuỗi chạy tiếp và chi phí theo lần chạy lại: `?days=30` (1–366). */
  @Get("economics")
  economicsReport(@Query("days") days?: string) {
    const n = intOrNull(days ?? "30");
    return this.geminiUsage.economics(n === null ? 30 : Math.min(Math.max(n, 1), 366));
  }

  /** Lượt dùng Gemini đo thật: `?days=30` (1–366). */
  @Get("gemini-usage")
  geminiUsageReport(@Query("days") days?: string) {
    const n = intOrNull(days ?? "30");
    return this.geminiUsage.report(n === null ? 30 : Math.min(Math.max(n, 1), 366));
  }

  // ----- Vận hành: hàng đợi, máy chủ, sự kiện hệ thống -----

  @Get("system")
  system() {
    return this.monitor.status();
  }

  @Get("system/events")
  systemEvents(@Query() q: { open?: string; limit?: string; offset?: string }) {
    return this.alerts.list({ open: q.open === "1", ...page(q) });
  }

  /** Body: { resolved: boolean }. */
  @Post("system/events/:id/resolve")
  @HttpCode(200)
  async resolveEvent(@Param("id", ParseIntPipe) id: number, @Body() raw: unknown, @Req() req: Request) {
    const resolved = obj(raw).resolved !== false;
    await this.alerts.resolveById(id, resolved);
    await this.log(req, resolved ? "system_event.resolve" : "system_event.reopen", `system_event:${id}`);
    return { ok: true };
  }

  /** Kiểm tra ngay (ổ đĩa, hàng đợi, trần chi phí) thay vì đợi lượt 5 phút. */
  @Post("system/check")
  @HttpCode(200)
  async systemCheck() {
    return { problems: await this.monitor.check() };
  }

  /** Gửi một tin thử tới các kênh cảnh báo. */
  @Post("system/alerts/test")
  @HttpCode(200)
  async testAlert(@Req() req: Request) {
    const channels = this.alerts.channels();
    if (!channels.length) throw new BadRequestException("Chưa cấu hình kênh cảnh báo: đặt TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID hoặc ALERT_WEBHOOK_URL");
    const out = await this.alerts.test();
    await this.log(req, "system.alert_test", null, out);
    return out;
  }

  /** Dọn video hết hạn lưu + đơn nạp quá hạn. Body: { dryRun? } (mặc định chạy thử). */
  @Post("retention/sweep")
  @HttpCode(200)
  async sweep(@Body() raw: unknown, @Req() req: Request) {
    const dryRun = obj(raw).dryRun !== false;
    const result = await this.retention.sweep(dryRun);
    if (!dryRun) await this.log(req, "retention.sweep", null, {
      jobs: result.jobs.length,
      freedBytes: result.freedBytes,
      partsJobs: result.parts.length,
      partsFreedBytes: result.partsFreedBytes,
    });
    return result;
  }

  @Get("audit")
  auditLog(@Query() q: { limit?: string; offset?: string }) {
    const { limit, offset } = page(q);
    return this.admin.auditLog(limit, offset);
  }
}
