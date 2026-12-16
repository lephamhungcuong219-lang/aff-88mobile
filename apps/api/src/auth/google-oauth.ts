import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { GoogleOAuthConfig } from "../config/config.js";

/**
 * Đăng nhập Google theo OAuth 2.0 authorization code + PKCE, làm hoàn toàn ở server:
 * 1. /api/auth/google/start: tạo state + code_verifier, giữ trong cookie ngắn hạn, chuyển trình duyệt sang Google.
 * 2. /api/auth/google/callback: so state, đổi code lấy id_token ở token endpoint của Google (HTTPS, kèm client secret),
 *    kiểm tra các claim rồi tạo phiên như các cách đăng nhập khác.
 * id_token nhận thẳng từ token endpoint qua TLS nên không cần kiểm chữ ký (OpenID Connect Core 3.1.3.7, mục 6);
 * vẫn kiểm iss, aud, exp và email_verified.
 */

export const OAUTH_COOKIE = "acme_oauth";
export const OAUTH_COOKIE_PATH = "/api/auth/google";
export const OAUTH_TTL_S = 600;

export type OAuthMode = "signin" | "signup";

export interface OAuthState {
  state: string;
  verifier: string;
  mode: OAuthMode;
  /** Trang quay về sau khi đăng nhập (đường dẫn tương đối của web). */
  next: string;
}

export interface GoogleProfile {
  sub: string;
  email: string;
  name: string;
}

/** Lỗi trả về trang /signin/google?error=<code>. */
export class GoogleLoginError extends Error {
  constructor(
    readonly code: "state" | "denied" | "failed" | "unverified" | "taken" | "locked",
    message: string,
  ) {
    super(message);
  }
}

const b64url = (buf: Buffer) => buf.toString("base64url");

/** Chỉ nhận đường dẫn trong web (chặn chuyển hướng sang trang khác: //evil.com, https://...). */
export function safeNext(raw: unknown): string {
  return typeof raw === "string" && /^\/(?![/\\])/.test(raw) && raw.length <= 300 ? raw : "/";
}

export function newState(mode: unknown, next: unknown): OAuthState {
  return {
    state: b64url(randomBytes(24)),
    verifier: b64url(randomBytes(48)),
    mode: mode === "signup" ? "signup" : "signin",
    next: safeNext(next),
  };
}

export function encodeState(s: OAuthState): string {
  return b64url(Buffer.from(JSON.stringify(s)));
}

export function decodeState(raw: string | null): OAuthState | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<OAuthState>;
    if (typeof s.state !== "string" || typeof s.verifier !== "string") return null;
    return { state: s.state, verifier: s.verifier, mode: s.mode === "signup" ? "signup" : "signin", next: safeNext(s.next) };
  } catch {
    return null;
  }
}

export function sameState(a: string, b: unknown): boolean {
  if (typeof b !== "string") return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function authorizeUrl(config: GoogleOAuthConfig, s: OAuthState): string {
  const url = new URL(config.authUrl);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state: s.state,
    code_challenge: b64url(createHash("sha256").update(s.verifier).digest()),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return url.toString();
}

/** Đổi code lấy id_token và đọc hồ sơ đã kiểm tra. */
export async function exchangeCode(config: GoogleOAuthConfig, code: string, verifier: string): Promise<GoogleProfile> {
  let res: Response;
  try {
    res = await fetch(config.tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri,
        grant_type: "authorization_code",
        code_verifier: verifier,
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new GoogleLoginError("failed", `Không kết nối được Google: ${(err as Error).message}`);
  }
  const body = (await res.json().catch(() => null)) as { id_token?: unknown; error?: unknown; error_description?: unknown } | null;
  if (!res.ok || typeof body?.id_token !== "string") {
    throw new GoogleLoginError("failed", `Google từ chối đổi mã (HTTP ${res.status}): ${String(body?.error_description ?? body?.error ?? "không rõ")}`);
  }
  return readIdToken(config, body.id_token);
}

export function readIdToken(config: GoogleOAuthConfig, idToken: string, now = Date.now()): GoogleProfile {
  const part = idToken.split(".")[1];
  let c: Record<string, unknown>;
  try {
    c = JSON.parse(Buffer.from(part ?? "", "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new GoogleLoginError("failed", "id_token không đọc được");
  }
  if (c.iss !== "https://accounts.google.com" && c.iss !== "accounts.google.com") throw new GoogleLoginError("failed", "id_token sai iss");
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.includes(config.clientId)) throw new GoogleLoginError("failed", "id_token sai aud");
  if (typeof c.exp !== "number" || c.exp * 1000 < now - 60_000) throw new GoogleLoginError("failed", "id_token đã hết hạn");
  if (typeof c.sub !== "string" || !c.sub) throw new GoogleLoginError("failed", "id_token thiếu sub");
  if (typeof c.email !== "string" || !c.email) throw new GoogleLoginError("unverified", "Tài khoản Google không có email");
  if (c.email_verified !== true && c.email_verified !== "true") throw new GoogleLoginError("unverified", "Email Google chưa được xác minh");
  const name = typeof c.name === "string" && c.name.trim() ? c.name : c.email.split("@")[0]!;
  return { sub: c.sub, email: c.email, name };
}
