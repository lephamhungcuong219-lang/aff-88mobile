import { cookies, headers } from "next/headers";
import { isLocale, localeFromRequest, LOCALE_COOKIE, type Locale } from "./locale";

/** Ngôn ngữ của request hiện tại (cookie do proxy đặt; thiếu thì tự đoán lại). */
export async function getLocale(): Promise<Locale> {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(value)) return value;
  return localeFromRequest(await headers());
}
