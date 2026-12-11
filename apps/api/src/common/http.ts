import type { Request, Response } from "express";

/** Đọc cookie từ header (không cần cookie-parser). */
export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function setCookie(
  res: Response,
  name: string,
  value: string,
  options: { maxAgeS: number; secure: boolean; path?: string },
): void {
  res.cookie(name, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: options.secure,
    path: options.path ?? "/",
    maxAge: options.maxAgeS * 1000,
  });
}

export function clearCookie(res: Response, name: string, path = "/"): void {
  res.clearCookie(name, { path });
}

/** IP người gọi (qua Next rewrite / Caddy: lấy x-forwarded-for đầu tiên). */
export function clientIp(req: Request): string | null {
  const forwarded = req.headers["x-forwarded-for"];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim();
  return first || req.socket.remoteAddress || null;
}

/** Body JSON dạng object (hoặc {} nếu không phải). */
export function obj(body: unknown): Record<string, unknown> {
  return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}

/** Số nguyên an toàn từ body / query, hoặc null. */
export function intOrNull(raw: unknown): number | null {
  const n = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
  return typeof n === "number" && Number.isSafeInteger(n) ? n : null;
}

export function iso(d: Date | null | undefined): string | null {
  return d ? d.toISOString() : null;
}
