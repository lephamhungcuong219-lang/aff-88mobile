import { Body, Controller, Get, Headers, HttpCode, Inject, Logger, Param, Post, Query, UnauthorizedException, UseGuards, ServiceUnavailableException, ForbiddenException, BadRequestException } from "@nestjs/common";
import { timingSafeEqual } from "node:crypto";
import { TX_GROUPS, type StoragePlanId } from "@media/shared";
import { vnDayStart } from "../common/time.js";
import { CurrentUser, UserGuard } from "../auth/auth.guard.js";
import type { AuthedUser } from "../auth/auth.service.js";
import { obj } from "../common/http.js";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { DbService } from "../db/db.service.js";
import { BillingService } from "./billing.service.js";

@Controller("api/billing")
@UseGuards(UserGuard)
export class BillingController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly billing: BillingService,
  ) {}

  @Get("transactions")
  transactions(
    @CurrentUser() user: AuthedUser,
    @Query() q: { limit?: string; offset?: string; group?: string; q?: string; from?: string; to?: string },
  ) {
    const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 200);
    const offset = Math.max(Number(q.offset) || 0, 0);
    const group = q.group ? TX_GROUPS.find((g) => g === q.group) : undefined;
    if (q.group && !group) throw new BadRequestException("Nhóm giao dịch không hợp lệ");
    const day = (raw: string | undefined, name: string) => {
      if (!raw) return undefined;
      const at = vnDayStart(raw);
      if (!at) throw new BadRequestException(`${name} phải có dạng YYYY-MM-DD`);
      return at;
    };
    let from = day(q.from, "from");
    let to = day(q.to, "to");
    // chọn ngược (từ sau, tới trước) thì đổi chỗ
    if (from && to && from > to) [from, to] = [to, from];
    const search = typeof q.q === "string" ? q.q.slice(0, 100) : undefined;
    return this.billing.transactions(user.id, { limit, offset, group, search, from, to });
  }

  @Post("topups")
  createTopup(@CurrentUser() user: AuthedUser, @Body() body: unknown) {
    return this.billing.createOrder(user.id, obj(body));
  }

  @Get("topups/:code")
  topup(@CurrentUser() user: AuthedUser, @Param("code") code: string) {
    return this.billing.order(code, user.id);
  }

  /** Staging: giả lập đã nhận tiền / hết hạn (không có tiền thật). */
  @Post("topups/:code/simulate")
  @HttpCode(200)
  async simulate(@CurrentUser() user: AuthedUser, @Param("code") code: string, @Body() body: unknown) {
    if (!this.config.stagingTools) throw new ForbiddenException("Chỉ có ở staging");
    await this.billing.order(code, user.id);
    const result = obj(body).result;
    if (result === "paid") return this.billing.markOrderPaid(code, { actor: "user", note: "Mô phỏng (staging)" });
    if (result === "expired") return this.billing.orderDto(await this.billing.expireOrder(code, "user"));
    throw new BadRequestException("result phải là paid hoặc expired");
  }

  @Post("storage-pack")
  @HttpCode(200)
  storagePack(@CurrentUser() user: AuthedUser, @Body() raw: unknown) {
    const plan = obj(raw).plan;
    // body trống (app cũ): gói 1 GB
    return this.billing.buyStoragePack(user.id, (plan ?? "1gb") as StoragePlanId);
  }
}

interface SepayPayload {
  id?: number | string;
  transferType?: string;
  transferAmount?: number;
  content?: string;
  code?: string | null;
  referenceCode?: string;
}

/** Webhook nhà cung cấp thanh toán (không cần đăng nhập, xác thực bằng khoá riêng). */
@Controller("api/payments")
export class PaymentsController {
  private readonly logger = new Logger(PaymentsController.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly billing: BillingService,
    private readonly db: DbService,
  ) {}

  /**
   * SePay (VietQR): webhook "tiền vào". Xác thực `Authorization: Apikey <SEPAY_WEBHOOK_APIKEY>`.
   * Nội dung chuyển khoản chứa "ACME <mã đơn>". Luôn trả {success:true} khi đã ghi nhận (kể cả không khớp đơn)
   * để SePay không gửi lại; giao dịch không khớp xem ở trang admin.
   */
  @Post("sepay")
  @HttpCode(200)
  async sepay(@Headers("authorization") authorization: string | undefined, @Body() body: unknown) {
    const key = this.config.payments.sepayApiKey;
    if (!key) throw new ServiceUnavailableException("Chưa cấu hình SEPAY_WEBHOOK_APIKEY");
    const given = Buffer.from(/^Apikey\s+(.+)$/i.exec(authorization ?? "")?.[1]?.trim() ?? "");
    const expected = Buffer.from(key);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new UnauthorizedException("Sai khoá webhook");

    const p = obj(body) as SepayPayload;
    const externalId = p.id !== undefined ? String(p.id) : null;
    const code = /ACME\s*([A-Z0-9]{6})/i.exec(`${p.code ?? ""} ${p.content ?? ""}`)?.[1]?.toUpperCase() ?? null;
    const amount = Number(p.transferAmount) || null;
    const inserted = await this.db.sql`
      insert into payment_events (provider, external_id, order_code, amount, status, payload)
      values ('sepay', ${externalId}, ${code}, ${amount}, 'received', ${this.db.sql.json(p as never)})
      on conflict (provider, external_id) do nothing returning id`;
    if (!inserted.length) return { success: true, duplicate: true };
    const eventId = inserted[0]!.id as string;

    let status = "ignored";
    if (p.transferType === "in" && code && amount) {
      try {
        await this.billing.markOrderPaid(code, { actor: "system", providerRef: p.referenceCode ?? externalId, received: amount });
        status = "matched";
      } catch (err) {
        status = "unmatched";
        this.logger.warn(`SePay ${externalId}: không khớp đơn ${code}: ${(err as Error).message}`);
      }
    } else if (p.transferType === "in") {
      status = "unmatched";
    }
    await this.db.sql`update payment_events set status = ${status} where id = ${eventId}`;
    return { success: true };
  }
}
