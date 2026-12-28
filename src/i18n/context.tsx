"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { DEFAULT_LOCALE, normalizeLocale, translate, type LocaleCode } from "./index";

interface I18nContextValue {
  locale: LocaleCode;
  setLocale: (next: LocaleCode) => void;
  t: (key: string, fallback?: string) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: DEFAULT_LOCALE,
  setLocale: () => {},
  t: (key, fallback) => translate(DEFAULT_LOCALE, key, fallback),
});

export function I18nProvider({
  initialLocale = DEFAULT_LOCALE,
  children,
}: {
  initialLocale?: LocaleCode;
  children: React.ReactNode;
}) {
  const [locale, setLocaleState] = useState<LocaleCode>(normalizeLocale(initialLocale));

  const setLocale = useCallback((next: LocaleCode) => {
    const clean = normalizeLocale(next);
    setLocaleState(clean);
    try {
      document.cookie = `mhost_locale=${encodeURIComponent(clean)}; path=/; max-age=31536000; samesite=lax`;
      document.documentElement.lang = clean;
      window.localStorage.setItem("mhost_locale", clean);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    try {
      const m = document.cookie.match(/(?:^|;\s*)mhost_locale=([^;]+)/);
      const fromCookie = m ? decodeURIComponent(m[1]) : null;
      const fromStorage = window.localStorage.getItem("mhost_locale");
      const chosen = fromCookie || fromStorage;
      if (chosen) {
        const clean = normalizeLocale(chosen);
        setLocaleState(clean);
        document.documentElement.lang = clean;
      }
    } catch {
      // ignore
    }
  }, []);

  const t = useCallback((key: string, fallback?: string) => translate(locale, key, fallback), [locale]);

  return <I18nContext.Provider value={{ locale, setLocale, t }}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
