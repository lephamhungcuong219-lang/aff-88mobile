import { HttpException, HttpStatus, Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import type { Request, Response } from "express";
import { clientIp } from "../common/http.js";
import { APP_CONFIG, type AppConfig } from "../config/config.js";

/** Một nhóm đường dẫn và giới hạn số request trong cửa sổ thời gian, đếm theo IP. */
export interface RateRule {
  name: string;
  /** Khớp "METHOD /api/path" (đường dẫn không có query). */
  match: RegExp;
  limit: number;
  windowMs: number;
}

const MINUTE = 60_000;

/**
 * Giới hạn cơ bản, đủ chặn dò mật khẩu / mã OTP, spam tạo run hay đơn nạp, và script gọi API liên tục.
 * Một request chỉ tính vào luật đầu tiên khớp, cộng luật chung "all". Số lần chạy cùng lúc mỗi tài khoản đã có giới hạn
 * riêng (MAX_ACTIVE_RUNS_PER_USER), luật ở đây chỉ chặn gửi dồn.
 */
export const RATE_RULES: RateRule[] = [
  { name: "admin-login", match: /^POST \/api\/acmeemca\/kratos\/login$/, limit: 10, windowMs: 15 * MINUTE },
  { name: "otp-start", match: /^POST \/api\/auth\/otp\/start$/, limit: 5, windowMs: 10 * MINUTE },
  { name: "auth", match: /^POST \/api\/auth\/(otp\/verify|dev)$/, limit: 20, windowMs: 10 * MINUTE },
  { name: "google", match: /^GET \/api\/auth\/google\/(start|callback)/, limit: 30, windowMs: 10 * MINUTE },
  { name: "run-create", match: /^POST \/api\/runs(\/\d+\/(resume|rerun))?$/, limit: 20, windowMs: 10 * MINUTE },
  { name: "topup", match: /^POST \/api\/billing\/(topups|storage-pack)/, limit: 20, windowMs: 10 * MINUTE },
  { name: "feedback", match: /^POST \/api\/runs\/\d+\/feedback$/, limit: 30, windowMs: 10 * MINUTE },
  { name: "support", match: /^POST \/api\/support\/threads(\/\d+\/messages)?$/, limit: 30, windowMs: 10 * MINUTE },
];
/** Mọi request (trừ webhook thanh toán và health): rộng, chỉ chặn script gọi dồn. */
export const RATE_ALL: RateRule = { name: "all", match: /^/, limit: 600, windowMs: MINUTE };
/** Không giới hạn: webhook từ cổng thanh toán (IP cố định của SePay), health check của dịch vụ theo dõi. */
const EXEMPT = /^(POST \/api\/payments\/|GET \/api\/health)/;

/** Bộ đếm cửa sổ cố định trong bộ nhớ (một server API; nhiều server thì mỗi server đếm riêng). */
export class RateCounter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  /** Tính một request; trả về số giây cần đợi nếu vượt giới hạn, null nếu được qua. */
  take(key: string, rule: RateRule, now = Date.now()): number | null {
    let entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + rule.windowMs };
      this.hits.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > rule.limit) return Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    if (this.hits.size > 50_000) this.sweep(now);
    return null;
  }

  private sweep(now: number): void {
    for (const [key, entry] of this.hits) if (entry.resetAt <= now) this.hits.delete(key);
  }
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly counter = new RateCounter();

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(context: ExecutionContext): boolean {
    if (!this.config.rateLimit || context.getType() !== "http") return true;
    const req = context.switchToHttp().getRequest<Request>();
    const line = `${req.method} ${req.path}`;
    if (EXEMPT.test(line)) return true;
    const ip = clientIp(req) ?? "unknown";
    const rules = [RATE_RULES.find((r) => r.match.test(line)), RATE_ALL].filter((r): r is RateRule => !!r);
    for (const rule of rules) {
      const wait = this.counter.take(`${rule.name}:${ip}`, rule);
      if (wait !== null) {
        context.switchToHttp().getResponse<Response>().setHeader("Retry-After", String(wait));
        throw new HttpException(
          { statusCode: 429, code: "E_TOO_MANY_REQUESTS", message: `Bạn thao tác quá nhanh, hãy thử lại sau ${formatWait(wait)}`, retryAfterS: wait },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }
    return true;
  }
}

function formatWait(s: number): string {
  return s < 90 ? `${s} giây` : `${Math.ceil(s / 60)} phút`;
}
