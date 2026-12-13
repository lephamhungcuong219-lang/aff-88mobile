import type { Locale } from "@/i18n/locale";

/** 850 -> "0.9s", 83_000 -> "1m 23s", 3_726_000 -> "1h 02m" (cùng kiểu ở cả hai ngôn ngữ, như thiết kế). */
export function duration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 10_000) return `${(ms / 1000).toFixed(ms < 1000 ? 1 : 0)}s`;
  const total = Math.round(ms / 1000);
  if (total < 60) return `${total}s`;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

const tag = (l: Locale) => (l === "vi" ? "vi-VN" : "en-GB");

export function time(iso: string | null | undefined, locale: Locale): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString(tag(locale), { hour: "2-digit", minute: "2-digit", hour12: false });
}

/** 04/12/2026 14:20 */
export function dateTime(iso: string | null | undefined, locale: Locale): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return `${date(iso, locale)} ${time(d.toISOString(), locale)}`;
}

/** 04/12/2026 */
export function date(iso: string | null | undefined, locale: Locale): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(tag(locale), { day: "2-digit", month: "2-digit", year: "numeric" });
}

/** "today at 22:41" / "hôm nay lúc 22:41" / "on 03/12/2026 at 21:10" */
export function relativeWhen(iso: string | null | undefined, locale: Locale): string {
  if (!iso) return "—";
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  const t = time(iso, locale);
  if (same(d, today)) return locale === "vi" ? `hôm nay lúc ${t}` : `today at ${t}`;
  if (same(d, yesterday)) return locale === "vi" ? `hôm qua lúc ${t}` : `yesterday at ${t}`;
  return locale === "vi" ? `ngày ${date(iso, locale)} lúc ${t}` : `on ${date(iso, locale)} at ${t}`;
}

/** Ô "Started" trong bảng lịch sử: giờ nếu là hôm nay, "Yesterday", hoặc ngày. */
export function shortWhen(iso: string | null | undefined, locale: Locale, yesterday: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (d.toDateString() === new Date().toDateString()) return time(iso, locale);
  if (d.toDateString() === new Date(Date.now() - 86_400_000).toDateString()) return yesterday;
  return date(iso, locale);
}

/** "Dec 10" / "10 thg 12" */
export function dayMonth(iso: string, locale: Locale): string {
  return new Date(iso).toLocaleDateString(locale === "vi" ? "vi-VN" : "en-US", { day: "numeric", month: "short" });
}

/** 1536 -> "1.5 KB", 254000000 -> "242 MB", 1073741824 -> "1 GB" (bỏ ".0") */
export function fileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = bytes;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${v.toFixed(u === 0 || v >= 100 ? 0 : 1).replace(/\.0$/, "")} ${units[u]}`;
}

/** 0:03 */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
