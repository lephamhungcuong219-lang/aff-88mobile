"use client";

import { createContext, useContext } from "react";
import en, { type Dict } from "./en";
import { dictFor } from "./dict";
import type { Locale } from "./locale";

const I18nContext = createContext<{ locale: Locale; t: Dict }>({ locale: "en", t: en });

export function I18nProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return <I18nContext.Provider value={{ locale, t: dictFor(locale) }}>{children}</I18nContext.Provider>;
}

/** Chuỗi giao diện theo ngôn ngữ hiện tại. */
export function useT(): Dict {
  return useContext(I18nContext).t;
}

export function useLocale(): Locale {
  return useContext(I18nContext).locale;
}
