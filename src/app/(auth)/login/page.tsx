import { signIn } from "./actions";
import { safeNext } from "@/lib/auth/redirect";
import { LanguagePreference } from "@/components/localization/language-preference";
import { LoginLanguageRegion, LoginText } from "@/components/localization/login-language";
import { PLATFORM_NAME } from "@/lib/platform-brand";

export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: Promise<{next?: string; error?: string}> }) {
  const query = await searchParams;
  return (
    <LanguagePreference>
      <LoginLanguageRegion>
        <h1 className="text-3xl font-semibold">{PLATFORM_NAME}</h1>
        <p className="mt-3 text-slate-300"><LoginText message="instructions" /></p>
        {query.error && (
          <p role="alert" className="mt-5 rounded border border-red-400 p-4">
            <LoginText message={query.error === "confirmation-required" ? "confirmationRequired" : query.error === "invalid" ? "invalid" : "unavailable"} />
          </p>
        )}
        <form action={signIn} className="mt-8 grid gap-5">
          <input type="hidden" name="next" value={safeNext(query.next)} />
          <label><LoginText message="email" /><input className="mt-2 block w-full rounded border p-3" name="email" type="email" autoComplete="username" required maxLength={254} /></label>
          <label><LoginText message="password" /><input className="mt-2 block w-full rounded border p-3" name="password" type="password" autoComplete="current-password" required maxLength={1024} /></label>
          <button className="min-h-11 rounded bg-cyan-400 px-5 font-semibold text-slate-950"><LoginText message="submit" /></button>
        </form>
      </LoginLanguageRegion>
    </LanguagePreference>
  );
}
