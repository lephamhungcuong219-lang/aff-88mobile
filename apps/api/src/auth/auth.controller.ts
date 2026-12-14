import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Req, Res, UseGuards } from "@nestjs/common";
import type { Request, Response } from "express";
import type { AuthConfigDto, MeDto } from "@media/shared";
import { BillingService } from "../billing/billing.service.js";
import { obj } from "../common/http.js";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { CurrentUser, UserGuard } from "./auth.guard.js";
import { AuthService, type AuthedUser } from "./auth.service.js";

@Controller("api")
export class AuthController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly auth: AuthService,
    private readonly billing: BillingService,
  ) {}

  @Get("auth/config")
  authConfig(): AuthConfigDto {
    return { devLogin: this.config.stagingTools, otpDev: this.config.stagingTools };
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
