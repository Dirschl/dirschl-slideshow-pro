"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import {
  DEFAULT_LOCALE,
  t,
  type AppLocale,
  type MessageKey
} from "@/lib/i18n";

type LocaleContextValue = {
  locale: AppLocale;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
};

const LocaleContext = createContext<LocaleContextValue>({
  locale: DEFAULT_LOCALE,
  t: (key, vars) => t(DEFAULT_LOCALE, key, vars)
});

export function LocaleProvider({
  locale,
  children
}: {
  locale: AppLocale;
  children: ReactNode;
}) {
  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      t: (key, vars) => t(locale, key, vars)
    }),
    [locale]
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  return useContext(LocaleContext);
}
