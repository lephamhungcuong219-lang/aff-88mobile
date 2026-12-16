import { Body, Controller, Get, HttpCode, Inject, Logger, Param, Patch, Post, Query, Req, Res, UseGuards } from "@nestjs/common";
import type { Request, Response } from "express";
import type { AuthConfigDto, MeDto } from "@media/shared";
import { BillingService } from "../billing/billing.service.js";
import { clearCookie, obj, readCookie, setCookie } from "../common/http.js";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { CurrentUser, UserGuard } from "./auth.guard.js";
import { AuthService, type AuthedUser } from "./auth.service.js";
import {
  authorizeUrl, decodeState, encodeState, exchangeCode, GoogleLoginError, newState,
  OAUTH_COOKIE, OAUTH_COOKIE_PATH, OAUTH_TTL_S, sameState,
} from "./google-oauth.js";

@Controller("api")
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly auth: AuthService,
    private readonly billing: BillingService,
  ) {}

  @Get("auth/config")
  authConfig(): AuthConfigDto {
    return { devLogin: this.config.stagingTools, otpDev: this.config.stagingTools, google: !!this.config.auth.google };
  }

  /** Bắt đầu đăng nhập Google: chuyển trình duyệt sang trang chọn tài khoản của Google. */
  @Get("auth/google/start")
  googleStart(@Query("mode") mode: unknown, @Query("next") next: unknown, @Res() res: Response) {
    const google = this.config.auth.google;
    if (!google) return res.redirect(302, "/signin/google?error=unavailable");
    const s = newState(mode, next);
    setCookie(res, OAUTH_COOKIE, encodeState(s), { maxAgeS: OAUTH_TTL_S, secure: this.config.auth.cookieSecure, path: OAUTH_COOKIE_PATH });
    return res.redirect(302, authorizeUrl(google, s));
  }

  /** Google quay về: kiểm tra state, đổi code lấy hồ sơ, tạo phiên rồi về trang trước đó. Lỗi: về /signin/google?error=. */
  @Get("auth/google/callback")
  async googleCallback(@Query() q: Record<string, unknown>, @Req() req: Request, @Res() res: Response) {
    const google = this.config.auth.google;
    const s = decodeState(readCookie(req, OAUTH_COOKIE));
    clearCookie(res, OAUTH_COOKIE, OAUTH_COOKIE_PATH);
    const fail = (code: string) =>
      res.redirect(302, `/signin/google?mode=${s?.mode ?? "signin"}&error=${code}`);
    if (!google) return fail("unavailable");
    // người dùng bấm Huỷ ở Google
    if (typeof q.error === "string") return fail("denied");
    if (!s || !sameState(s.state, q.state) || typeof q.code !== "string") return fail("state");
    try {
      const profile = await exchangeCode(google, q.code, s.verifier);
      await this.auth.googleLogin(profile, req, res);
      return res.redirect(302, s.next);
    } catch (err) {
      if (err instanceof GoogleLoginError) {
        this.logger.warn(`Đăng nhập Google không thành công (${err.code}): ${err.message}`);
        return fail(err.code);
      }
      this.logger.error(`Đăng nhập Google lỗi: ${(err as Error).message}`);
      return fail("failed");
    }
  }

  @Post("auth/otp/start")
  @HttpCode(200)
  otpStart(@Body() body: unknown) {
    return this.auth.otpStart(obj(body).phone);
  }

  @Post("auth/otp/verify")
  @HttpCode(200)
  async otpVerify(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const user = await this.auth.otpVerify(obj(body).phone, obj(body).code, req, res);
    return this.me(Number(user.id), false);
  }

  /** Staging: đăng nhập bằng email (thay cho Google khi chưa có OAuth). */
  @Post("auth/dev")
  @HttpCode(200)
  async devLogin(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const user = await this.auth.devLogin(obj(body), req, res);
    return this.me(Number(user.id), false);
  }

  @Post("auth/signout")
  @HttpCode(200)
  async signOut(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.signOut(req, res);
    return { ok: true };
  }

  /** Tài khoản + ví; `{ user: null }` khi chưa đăng nhập (không trả 401 để web biết trạng thái). */
  @Get("me")
  async getMe(@Req() req: Request): Promise<MeDto | { user: null; wallet: null }> {
    const user = await this.auth.fromRequest(req);
    // đã có dòng user từ phiên đăng nhập: không đọc lại, chỉ tải ví
    return user ? { user: AuthService.dto(user.row, user.impersonated), wallet: await this.billing.wallet(user.id) } : { user: null, wallet: null };
  }

  @Patch("me")
  @UseGuards(UserGuard)
  async update(@CurrentUser() user: AuthedUser, @Body() body: unknown) {
    await this.auth.update(user.id, obj(body));
    return this.me(user.id, user.impersonated);
  }

  @Post("me/accept-terms")
  @HttpCode(200)
  @UseGuards(UserGuard)
  async acceptTerms(@CurrentUser() user: AuthedUser) {
    await this.auth.acceptTerms(user.id);
    return this.me(user.id, user.impersonated);
  }

  @Post("me/guides/:key")
  @HttpCode(200)
  @UseGuards(UserGuard)
  async guideSeen(@CurrentUser() user: AuthedUser, @Param("key") key: string) {
    await this.auth.markGuideSeen(user.id, key);
    return this.me(user.id, user.impersonated);
  }

  private async me(userId: number, impersonated: boolean): Promise<MeDto> {
    const row = await this.auth.userRow(userId);
    return { user: AuthService.dto(row!, impersonated), wallet: await this.billing.wallet(userId) };
  }
}
