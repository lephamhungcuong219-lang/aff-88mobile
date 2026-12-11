import { NextResponse, type NextRequest } from "next/server";
import { LOCALE_COOKIE, localeFromRequest, isLocale } from "@/i18n/locale";

/**
 * Chọn ngôn ngữ theo vùng của IP: Việt Nam → tiếng Việt, mọi nơi khác → tiếng Anh.
 * Quốc gia đọc từ header của CDN / reverse proxy đứng trước web (Cloudflare `CF-IPCountry`, Vercel
 * `X-Vercel-IP-Country`, hoặc `X-Country-Code` do Caddy/nginx gắn từ GeoIP). Không có header nào
 * (chạy local) thì đoán theo Accept-Language. Kết quả lưu vào cookie để không phải đoán lại.
 */
export function proxy(request: NextRequest) {
  const current = request.cookies.get(LOCALE_COOKIE)?.value;
  if (isLocale(current)) return NextResponse.next();

  const locale = localeFromRequest(request.headers);
  // Cho layout đọc ngay trong request này (cookie trên response chỉ có hiệu lực từ request sau)
  request.cookies.set(LOCALE_COOKIE, locale);
  const response = NextResponse.next({ request });
  response.cookies.set(LOCALE_COOKIE, locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  return response;
}

export const config = {
  // Bỏ qua API (chuyển tiếp sang apps/api), file tĩnh và ảnh tối ưu của Next
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.[a-z0-9]+$).*)"],
};
