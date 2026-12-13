import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Inject, Injectable, NotFoundException, UnauthorizedException, type CanActivate, type ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import { readCookie } from "../common/http.js";
import { APP_CONFIG, type AppConfig } from "../config/config.js";
import { DbService } from "../db/db.service.js";

export const ADMIN_COOKIE = "acme_admin";
/** Phiên admin hết hạn sau bấy nhiêu giờ kể từ lúc đăng nhập (server kiểm tra, không chỉ dựa vào hạn cookie). */
export const ADMIN_SESSION_HOURS = 12;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Phiên đăng nhập trang admin, lưu ở bảng admin_sessions. Cookie là token ngẫu nhiên (DB chỉ giữ hash), nên thoát admin,
 * đăng xuất tài khoản hay hết hạn là phiên hết dùng được thật, kể cả khi cookie đã bị chép sang nơi khác.
 */
@Injectable()
export class AdminSessions {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
  ) {}

  /** Dấu của ADMIN_TOKEN hiện tại: phiên tạo bằng token cũ không còn hợp lệ sau khi đổi token. */
  private keyFp(): string | null {
    const token = this.config.adminToken;
    return token ? sha256(`acme-admin:${token}`) : null;
  }

  /** Tạo phiên mới, trả token để đặt vào cookie. */
  async create(req: Request): Promise<string> {
    const fp = this.keyFp();
    if (!fp) throw new NotFoundException();
    const token = randomBytes(32).toString("base64url");
    await this.db.sql`
      insert into admin_sessions (token_hash, key_fp, ip, user_agent, expires_at)
      values (${sha256(token)}, ${fp}, ${clientIpOf(req)}, ${String(req.headers["user-agent"] ?? "").slice(0, 300) || null},
              now() + make_interval(hours => ${ADMIN_SESSION_HOURS}))`;
    // dọn phiên đã hết hạn / thu hồi lâu rồi
    await this.db.sql`delete from admin_sessions where expires_at < now() - interval '30 days'`;
    return token;
  }

  async valid(token: string): Promise<boolean> {
    const fp = this.keyFp();
    if (!fp) return false;
    const [row] = await this.db.sql<{ ok: boolean }[]>`
      select true as ok from admin_sessions
      where token_hash = ${sha256(token)} and key_fp = ${fp} and revoked_at is null and expires_at > now()`;
    return !!row;
  }

  /** Thu hồi phiên của cookie trong request (nếu có). */
  async revoke(req: Request): Promise<void> {
    const token = readCookie(req, ADMIN_COOKIE);
    if (token) await this.db.sql`update admin_sessions set revoked_at = now() where token_hash = ${sha256(token)} and revoked_at is null`;
  }
}

function clientIpOf(req: Request): string | null {
  const fwd = req.headers["x-forwarded-for"];
  const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(",")[0]?.trim();
  return first || req.socket.remoteAddress || null;
}

/**
 * Backdoor cho dev: header `x-admin-token: <ADMIN_TOKEN>` (Postman, curl) hoặc cookie `acme_admin` của một phiên còn
 * hiệu lực (đăng nhập ở trang /acmeemca/kratos). Không đặt ADMIN_TOKEN = tắt hẳn mọi endpoint admin.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly sessions: AdminSessions,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const token = this.config.adminToken;
    if (!token) throw new NotFoundException(); // chưa đặt ADMIN_TOKEN: làm như không có trang này
    const req = context.switchToHttp().getRequest<Request>();
    const header = req.headers["x-admin-token"];
    const given = Array.isArray(header) ? header[0] : header;
    if (given && safeEqual(given, token)) return true;
    const cookie = readCookie(req, ADMIN_COOKIE);
    if (cookie && (await this.sessions.valid(cookie))) return true;
    throw new UnauthorizedException({ statusCode: 401, code: "E_ADMIN", message: "Unauthorized" });
  }
}
