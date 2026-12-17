import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request, Response } from "express";
import type { TransactionSql } from "postgres";
import { GUIDE_KEYS, type AuthMethod, type GuideKey, type KeyMode, type OtpStartDto, type UserDto } from "@media/shared";
import { BillingService } from "../billing/billing.service.js";
import { clearCookie, clientIp, readCookie, setCookie } from "../common/http.js";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { ADMIN_COOKIE, AdminSessions } from "../admin/admin.guard.js";
import { DbService } from "../db/db.service.js";
import { GoogleLoginError } from "./google-oauth.js";

export const SESSION_COOKIE = "acme_sid";
const OTP_TTL_MS = 5 * 60_000;
const OTP_RESEND_S = 60;
const OTP_MAX_ATTEMPTS = 5;
/** Ghi last_seen của phiên tối đa mỗi chừng này (đỡ ghi DB mỗi request). */
const TOUCH_EVERY_MS = 5 * 60_000;

export interface UserRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  auth_method: AuthMethod;
  status: "active" | "disabled";
  preferred_keys: KeyMode;
  role: string;
  terms_accepted_at: Date | null;
  guides_seen: string[];
  /** Số lần chạy chưa xong tối đa riêng của tài khoản (null = mặc định của server). */
  max_active_runs: number | null;
  note: string | null;
  /** Tài khoản nội bộ / thử: không tính vào chỉ số MVP. */
  internal: boolean;
  /** Lần đầu không đủ credit miễn phí cho thêm một video. */
  free_exhausted_at: Date | null;
  /** Mã tài khoản Google (claim "sub") đã liên kết; null: chưa đăng nhập Google lần nào. */
  google_sub: string | null;
  created_at: Date;
  last_seen_at: Date | null;
}

export interface SessionRow {
  id: string;
  user_id: string;
  created_at: Date;
  expires_at: Date;
  last_seen_at: Date;
  user_agent: string | null;
  ip: string | null;
  impersonated_by: string | null;
  revoked_at: Date | null;
}

/** Người dùng của request hiện tại (gắn vào req bởi UserGuard). */
export interface AuthedUser {
  id: number;
  row: UserRow;
  sessionId: number;
  impersonated: boolean;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Số điện thoại Việt Nam -> dạng +84xxxxxxxxx, hoặc null nếu không hợp lệ. */
export function normalizeVnPhone(raw: string): string | null {
  const digits = raw.replace(/[\s.-]/g, "");
  const m = /^(?:\+?84|0)([35789]\d{8})$/.exec(digits);
  return m ? `+84${m[1]}` : null;
}

/**
 * Đăng nhập bằng phiên lưu DB (cookie httpOnly `acme_sid`, chỉ lưu hash của token).
 * - Số điện thoại + OTP: staging chưa có nhà cung cấp SMS, mã được trả trong phản hồi (STAGING_TOOLS=1).
 * - Google: OAuth code + PKCE (google-oauth.ts) khi có GOOGLE_CLIENT_ID / SECRET; staging còn đăng nhập dev bằng email.
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
    private readonly billing: BillingService,
    private readonly adminSessions: AdminSessions,
  ) {}

  private get sql() {
    return this.db.sql;
  }

  // ----- Phiên -----

  /**
   * Mở phiên người dùng. Phiên người dùng và phiên admin loại trừ nhau trên một trình duyệt: phiên cũ (người dùng hay
   * admin) trên trình duyệt này bị thu hồi trước. Admin "vào tài khoản người dùng" cũng vậy: thành người dùng đó, muốn
   * quay lại trang admin thì đăng nhập admin lại.
   */
  async createSession(userId: number, req: Request, res: Response, impersonatedBy: string | null = null): Promise<void> {
    await this.endUserSession(req, res);
    await this.adminSessions.revoke(req);
    clearCookie(res, ADMIN_COOKIE);
    const token = randomBytes(32).toString("base64url");
    const expires = new Date(Date.now() + this.config.auth.sessionDays * 86_400_000);
    await this.sql`
      insert into sessions (user_id, token_hash, expires_at, user_agent, ip, impersonated_by)
      values (${userId}, ${sha256(token)}, ${expires}, ${String(req.headers["user-agent"] ?? "").slice(0, 300) || null},
              ${clientIp(req)}, ${impersonatedBy})`;
    await this.sql`update users set last_seen_at = now() where id = ${userId}`;
    setCookie(res, SESSION_COOKIE, token, { maxAgeS: this.config.auth.sessionDays * 86_400, secure: this.config.auth.cookieSecure });
  }

  async fromRequest(req: Request): Promise<AuthedUser | null> {
    const token = readCookie(req, SESSION_COOKIE);
    if (!token) return null;
    const [row] = await this.sql<(SessionRow & { u: UserRow })[]>`
      select s.*, to_jsonb(u) as u from sessions s join users u on u.id = s.user_id
      where s.token_hash = ${sha256(token)} and s.revoked_at is null and s.expires_at > now() and u.status = 'active'`;
    if (!row) return null;
    if (Date.now() - row.last_seen_at.getTime() > TOUCH_EVERY_MS) {
      await this.sql`update sessions set last_seen_at = now() where id = ${row.id}`;
      await this.sql`update users set last_seen_at = now() where id = ${row.user_id}`;
    }
    const u = row.u;
    const user: UserRow = {
      ...u,
      created_at: new Date(u.created_at),
      terms_accepted_at: u.terms_accepted_at ? new Date(u.terms_accepted_at) : null,
      last_seen_at: u.last_seen_at ? new Date(u.last_seen_at) : null,
    };
    return { id: Number(row.user_id), row: user, sessionId: Number(row.id), impersonated: !!row.impersonated_by };
  }

  /** Thu hồi phiên người dùng của trình duyệt này (nếu có) và xoá cookie. */
  async endUserSession(req: Request, res: Response): Promise<void> {
    const token = readCookie(req, SESSION_COOKIE);
    if (token) await this.sql`update sessions set revoked_at = now() where token_hash = ${sha256(token)} and revoked_at is null`;
    clearCookie(res, SESSION_COOKIE);
  }

  async signOut(req: Request, res: Response): Promise<void> {
    await this.endUserSession(req, res);
    // đăng xuất là thoát hết: phiên admin trên trình duyệt này cũng bị thu hồi
    await this.adminSessions.revoke(req);
    clearCookie(res, ADMIN_COOKIE);
  }

  // ----- OTP -----

  async otpStart(rawPhone: unknown): Promise<OtpStartDto> {
    const phone = typeof rawPhone === "string" ? normalizeVnPhone(rawPhone) : null;
    if (!phone) throw new BadRequestException("Số điện thoại Việt Nam không hợp lệ");
    if (!this.config.stagingTools) {
      throw new ServiceUnavailableException("Chưa cấu hình gửi SMS: đăng nhập bằng số điện thoại chưa dùng được");
    }
    // tính bằng đồng hồ của DB (đồng hồ máy chạy API có thể lệch)
    const [last] = await this.sql<{ age: number }[]>`
      select extract(epoch from now() - created_at)::float as age from otp_codes
      where phone = ${phone} order by created_at desc limit 1`;
    const wait = last ? OTP_RESEND_S - Math.floor(last.age) : 0;
    if (wait > 0) {
      throw new HttpException({ statusCode: 429, message: `Đợi ${wait} giây rồi gửi lại mã`, resendAfterS: wait }, HttpStatus.TOO_MANY_REQUESTS);
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    await this.sql`
      insert into otp_codes (phone, code_hash, expires_at)
      values (${phone}, ${this.otpHash(phone, code)}, now() + ${OTP_TTL_MS / 1000} * interval '1 second')`;
    this.logger.log(`[staging] OTP cho ${phone}: ${code}`);
    return { phone, resendAfterS: OTP_RESEND_S, devCode: code };
  }

  async otpVerify(rawPhone: unknown, rawCode: unknown, req: Request, res: Response): Promise<UserRow> {
    const phone = typeof rawPhone === "string" ? normalizeVnPhone(rawPhone) : null;
    const code = typeof rawCode === "string" ? rawCode.trim() : "";
    if (!phone || !/^\d{6}$/.test(code)) throw new BadRequestException("Mã gồm 6 chữ số");
    const [otp] = await this.sql<{ id: string; code_hash: string; attempts: number }[]>`
      select id, code_hash, attempts from otp_codes
      where phone = ${phone} and used_at is null and expires_at > now() order by created_at desc limit 1`;
    if (!otp) throw new BadRequestException("Mã đã hết hạn, hãy gửi lại mã");
    if (otp.attempts >= OTP_MAX_ATTEMPTS) throw new BadRequestException("Nhập sai quá nhiều lần, hãy gửi lại mã");
    await this.sql`update otp_codes set attempts = attempts + 1 where id = ${otp.id}`;
    const expected = Buffer.from(otp.code_hash);
    const actual = Buffer.from(this.otpHash(phone, code));
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw new BadRequestException("Mã không đúng");
    await this.sql`update otp_codes set used_at = now() where id = ${otp.id}`;
    const user = await this.findOrCreate({ phone, method: "phone", name: phone.replace(/^\+84/, "0") });
    await this.createSession(Number(user.id), req, res);
    return user;
  }

  private otpHash(phone: string, code: string): string {
    return sha256(`otp:${phone}:${code}:${this.config.appSecret ?? ""}`);
  }

  // ----- Đăng nhập dev (staging, thay cho Google) -----

  async devLogin(body: { email?: unknown; name?: unknown }, req: Request, res: Response): Promise<UserRow> {
    if (!this.config.stagingTools) throw new ForbiddenException("Đăng nhập dev chỉ có ở staging");
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new BadRequestException("Email không hợp lệ");
    const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 80) : email.split("@")[0]!;
    const user = await this.findOrCreate({ email, method: "dev", name });
    await this.createSession(Number(user.id), req, res);
    return user;
  }

  // ----- Google -----

  /**
   * Đăng nhập bằng tài khoản Google đã xác minh: tìm theo google_sub, rồi theo email (liên kết tài khoản có sẵn cùng
   * email, ví dụ tài khoản tạo bằng đăng nhập dev ở staging), không có thì tạo mới kèm ví.
   */
  async googleLogin(profile: { sub: string; email: string; name: string }, req: Request, res: Response): Promise<UserRow> {
    const email = profile.email.trim().toLowerCase();
    let [user] = await this.sql<UserRow[]>`select * from users where google_sub = ${profile.sub}`;
    if (!user) {
      [user] = await this.sql<UserRow[]>`
        update users set google_sub = ${profile.sub} where email = ${email} and google_sub is null returning *`;
    }
    if (!user) {
      // email đã thuộc một tài khoản gắn Google khác (email được cấp lại cho người khác): không cho vào tài khoản đó
      const [taken] = await this.sql<{ id: string }[]>`select id from users where email = ${email}`;
      if (taken) throw new GoogleLoginError("taken", "Email này đã gắn với một tài khoản Google khác");
      user = await this.findOrCreate({ email, method: "google", name: profile.name.trim().slice(0, 80) || email.split("@")[0]!, googleSub: profile.sub });
    }
    if (user.status !== "active") throw new GoogleLoginError("locked", "Tài khoản đã bị khoá");
    await this.createSession(Number(user.id), req, res);
    return user;
  }

  /** Tài khoản theo số điện thoại / email; tạo mới kèm ví (50.000đ credit miễn phí tuần này). */
  private async findOrCreate(input: { phone?: string; email?: string; method: AuthMethod; name: string; googleSub?: string }): Promise<UserRow> {
    const [existing] = input.phone
      ? await this.sql<UserRow[]>`select * from users where phone = ${input.phone}`
      : await this.sql<UserRow[]>`select * from users where email = ${input.email!}`;
    if (existing) {
      if (existing.status !== "active") throw new UnauthorizedException("Tài khoản đã bị khoá");
      return existing;
    }
    return this.sql.begin(async (raw) => {
      const tx = raw as unknown as TransactionSql<Record<string, never>>;
      const [user] = await tx<UserRow[]>`
        insert into users (name, email, phone, auth_method, google_sub)
        values (${input.name}, ${input.email ?? null}, ${input.phone ?? null}, ${input.method}, ${input.googleSub ?? null}) returning *`;
      await this.billing.createWallet(tx, Number(user!.id));
      this.logger.log(`Tài khoản mới #${user!.id} (${input.method})`);
      return user!;
    }) as Promise<UserRow>;
  }

  // ----- Hồ sơ -----

  async update(userId: number, body: { name?: unknown; preferredKeys?: unknown }): Promise<void> {
    if (body.name !== undefined) {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (!name || name.length > 80) throw new BadRequestException("Tên từ 1 đến 80 ký tự");
      await this.sql`update users set name = ${name} where id = ${userId}`;
    }
    if (body.preferredKeys !== undefined) {
      if (body.preferredKeys !== "acme" && body.preferredKeys !== "own") throw new BadRequestException("Lựa chọn key không hợp lệ");
      await this.sql`update users set preferred_keys = ${body.preferredKeys} where id = ${userId}`;
    }
  }

  async acceptTerms(userId: number): Promise<void> {
    await this.sql`update users set terms_accepted_at = coalesce(terms_accepted_at, now()) where id = ${userId}`;
  }

  /** Ghi nhận người dùng đã bấm xác nhận một hướng dẫn (lặp lại không sao). */
  async markGuideSeen(userId: number, key: string): Promise<void> {
    if (!(GUIDE_KEYS as readonly string[]).includes(key)) throw new BadRequestException("Hướng dẫn không hợp lệ");
    await this.sql`
      update users set guides_seen = array_append(guides_seen, ${key}::text)
      where id = ${userId} and not (${key}::text = any(guides_seen))`;
  }

  async userRow(userId: number): Promise<UserRow | null> {
    const [row] = await this.sql<UserRow[]>`select * from users where id = ${userId}`;
    return row ?? null;
  }

  static dto(row: UserRow, impersonated = false): UserDto {
    return {
      id: Number(row.id),
      name: row.name,
      email: row.email,
      phone: row.phone,
      authMethod: row.auth_method,
      preferredKeys: row.preferred_keys,
      role: row.role === "dev" ? "dev" : "user",
      termsAccepted: !!row.terms_accepted_at,
      guidesSeen: (row.guides_seen ?? []).filter((k): k is GuideKey => (GUIDE_KEYS as readonly string[]).includes(k)),
      createdAt: row.created_at.toISOString(),
      impersonated,
    };
  }
}
