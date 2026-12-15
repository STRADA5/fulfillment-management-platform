import type { CookieOptions } from "@supabase/ssr";

type CookieToSet = {
  name: string;
  value: string;
  options: CookieOptions;
};

type CookieWriter = {
  set(name: string, value: string, options: CookieOptions): void;
};

export type SupabaseCookieWriteMode = "best-effort" | "required";

export class AuthCookiePersistenceError extends Error {
  constructor(cause: unknown) {
    super("Unable to persist the authentication session.", { cause });
    this.name = "AuthCookiePersistenceError";
  }
}

export function isAuthCookiePersistenceError(
  error: unknown,
): error is AuthCookiePersistenceError {
  return error instanceof AuthCookiePersistenceError;
}

export function writeSupabaseCookies(
  cookieWriter: CookieWriter,
  cookiesToSet: CookieToSet[],
  mode: SupabaseCookieWriteMode,
) {
  try {
    cookiesToSet.forEach(({ name, value, options }) => {
      cookieWriter.set(name, value, options);
    });
  } catch (error) {
    if (mode === "required") {
      throw new AuthCookiePersistenceError(error);
    }
    // Server Components can read auth cookies but cannot always set them.
  }
}

const SUPABASE_AUTH_RESPONSE_HEADERS = new Set([
  "cache-control",
  "expires",
  "pragma",
]);

export function applySupabaseAuthResponseHeaders(
  target: Headers,
  responseHeaders: Record<string, string>,
) {
  Object.entries(responseHeaders).forEach(([name, value]) => {
    if (SUPABASE_AUTH_RESPONSE_HEADERS.has(name.toLowerCase())) {
      target.set(name, value);
    }
  });
}

export function copySupabaseAuthResponseHeaders(target: Headers, source: Headers) {
  const responseHeaders = Object.fromEntries(
    [...SUPABASE_AUTH_RESPONSE_HEADERS]
      .map((name) => [name, source.get(name)] as const)
      .filter((entry): entry is readonly [string, string] => entry[1] !== null),
  );
  applySupabaseAuthResponseHeaders(target, responseHeaders);
}
