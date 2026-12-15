"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { defaultLocale, isLocale, languageOptions, localeStorageKey, resolveLocale, type Locale } from "@/lib/localization/login-messages";

const LanguageContext = createContext<{ locale: Locale; selectLocale: (locale: Locale) => void }>({
  locale: defaultLocale,
  selectLocale: () => {},
});

const allLocales=languageOptions.map(option=>option.locale);
export function LanguagePreference({ children,allowedLocales=allLocales }: { children: ReactNode;allowedLocales?:readonly Locale[] }) {
  const [locale, setLocale] = useState<Locale>(defaultLocale);

  useEffect(() => {
    try {
      const saved=resolveLocale(window.localStorage.getItem(localeStorageKey));
      setLocale(allowedLocales.includes(saved)?saved:defaultLocale);
    } catch {
      // The selector still works for this visit if browser storage is unavailable.
    }
  }, [allowedLocales]);

  useEffect(()=>{document.documentElement.lang=locale;},[locale]);

  function selectLocale(next: Locale) {
    if(!allowedLocales.includes(next))return;
    setLocale(next);
    try {
      window.localStorage.setItem(localeStorageKey, next);
    } catch {
      // The preference is only presentation state, never a sign-in prerequisite.
    }
  }

  return <LanguageContext.Provider value={{ locale, selectLocale }}>{children}</LanguageContext.Provider>;
}

export function useLanguagePreference() {
  return useContext(LanguageContext);
}

export function LanguageSelector({ label,allowedLocales=allLocales,compact=false }: { label: string;allowedLocales?:readonly Locale[];compact?:boolean }) {
  const { locale, selectLocale } = useLanguagePreference();
  return (
    <label className="flex flex-wrap items-center justify-end gap-2 text-sm text-slate-300">
      <span className={compact?'sr-only sm:not-sr-only':undefined}>{label}</span>
      <select
        className="min-h-11 max-w-full rounded border border-slate-600 bg-slate-900 px-3 text-slate-100 focus-visible:outline focus-visible:outline-cyan-400"
        value={locale}
        onChange={(event) => {
          if (isLocale(event.target.value)) selectLocale(event.target.value);
        }}
      >
        {languageOptions.filter(option=>allowedLocales.includes(option.locale)).map(({ locale: value, name }) => <option key={value} value={value} lang={value}>{name}</option>)}
      </select>
    </label>
  );
}
