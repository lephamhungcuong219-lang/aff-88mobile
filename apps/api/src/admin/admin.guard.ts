import { createHash, timingSafeEqual } from "node:crypto";
import { Inject, Injectable, NotFoundException, UnauthorizedException, type CanActivate, type ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import { readCookie } from "../common/http.js";
import { APP_CONFIG, type AppConfig } from "../config/config.js";

export const ADMIN_COOKIE = "acme_admin";

/** Giá trị cookie admin: hash của ADMIN_TOKEN (không để token gốc trong cookie). */
export function adminCookieValue(token: string): string {
  return createHash("sha256").update(`acme-admin:${token}`).digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Backdoor cho dev: header `x-admin-token: <ADMIN_TOKEN>` (Postman, curl) hoặc cookie `acme_admin`
 * (đăng nhập ở trang /acmeemca/kratos). Không đặt ADMIN_TOKEN = tắt hẳn mọi endpoint admin.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const token = this.config.adminToken;
    if (!token) throw new NotFoundException(); // chưa đặt ADMIN_TOKEN: làm như không có trang này
    const req = context.switchToHttp().getRequest<Request>();
    const header = req.headers["x-admin-token"];
    const given = Array.isArray(header) ? header[0] : header;
    if (given && safeEqual(given, token)) return true;
    const cookie = readCookie(req, ADMIN_COOKIE);
    if (cookie && safeEqual(cookie, adminCookieValue(token))) return true;
    throw new UnauthorizedException({ statusCode: 401, code: "E_ADMIN", message: "Unauthorized" });
  }
}
