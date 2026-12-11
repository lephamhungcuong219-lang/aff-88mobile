import en, { type Dict } from "./en";
import vi from "./vi";
import type { Locale } from "./locale";

const DICTS: Record<Locale, Dict> = { en, vi };

export function dictFor(locale: Locale): Dict {
  return DICTS[locale];
}
