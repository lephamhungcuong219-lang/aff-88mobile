export const LOCALES = ["en", "vi"] as const;
export type Locale = (typeof LOCALES)[number];
export const LOCALE_COOKIE = "acme_locale";

export function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "vi";
}

/** Header quốc gia (ISO 3166-1 alpha-2) do CDN / reverse proxy gắn, theo thứ tự ưu tiên. */
const COUNTRY_HEADERS = ["cf-ipcountry", "x-vercel-ip-country", "cloudfront-viewer-country", "x-country-code"];

/** Chỉ tiếng Việt ở Việt Nam, tiếng Anh cho mọi khu vực khác. */
export function localeFromRequest(headers: Headers): Locale {
  for (const name of COUNTRY_HEADERS) {
    const country = headers.get(name)?.trim().toUpperCase();
    // "XX" / "T1" (Cloudflare: không rõ / Tor) thì bỏ qua, đoán theo Accept-Language
    if (country && /^[A-Z]{2}$/.test(country) && country !== "XX" && country !== "T1") {
      return country === "VN" ? "vi" : "en";
    }
  }
  const lang = headers.get("accept-language")?.toLowerCase() ?? "";
  // ngôn ngữ ưu tiên đầu tiên của trình duyệt
  return lang.trim().startsWith("vi") ? "vi" : "en";
}
