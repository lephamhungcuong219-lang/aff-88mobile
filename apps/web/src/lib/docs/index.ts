import type { Locale } from "@/i18n/locale";
import { docsEn } from "./en";
import type { DocPage, DocSlug } from "./types";
import { docsVi } from "./vi";

export function docsFor(locale: Locale): DocPage[] {
  return locale === "vi" ? docsVi : docsEn;
}

export function docFor(locale: Locale, slug: string): DocPage | undefined {
  return docsFor(locale).find((p) => p.slug === (slug as DocSlug));
}
