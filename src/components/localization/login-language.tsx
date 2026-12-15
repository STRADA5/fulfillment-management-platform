"use client";

import type { ReactNode } from "react";
import { loginMessages, type LoginMessage } from "@/lib/localization/login-messages";
import { LanguageSelector, useLanguagePreference } from "./language-preference";

export function LoginLanguageRegion({ children }: { children: ReactNode }) {
  const { locale } = useLanguagePreference();
  return (
    <main lang={locale} className="mx-auto max-w-md px-6 py-20">
      <div className="mb-5">
        <LanguageSelector label={loginMessages[locale].language} />
      </div>
      {children}
    </main>
  );
}

export function LoginText({ message }: { message: LoginMessage }) {
  const { locale } = useLanguagePreference();
  return loginMessages[locale][message];
}
