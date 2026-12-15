import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { requireSupabasePublicConfig } from "@/lib/supabase/env";
import {
  type AuthCookiePersistenceError,
  isAuthCookiePersistenceError,
  type SupabaseCookieWriteMode,
  writeSupabaseCookies,
} from "@/lib/supabase/cookie-writes";

type SupabaseServerClientOptions = {
  cookieWriteMode?: SupabaseCookieWriteMode;
};

export async function createSupabaseServerClient(
  options: SupabaseServerClientOptions = {},
) {
  const { url, key } = requireSupabasePublicConfig();

  const cookieStore = await cookies();

  let persistenceFailure: AuthCookiePersistenceError | undefined;
  const client = createServerClient(url, key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          writeSupabaseCookies(
            cookieStore,
            cookiesToSet,
            options.cookieWriteMode ?? "best-effort",
          );
        } catch (error) {
          if (isAuthCookiePersistenceError(error)) {
            persistenceFailure ??= error;
          }
          throw error;
        }
      },
    },
  });

  if (options.cookieWriteMode === "required") {
    // SSR registers async initial-session subscribers during construction.
    // Join their refresh before the writable action/route returns or redirects.
    // This is a lifecycle barrier; getUser remains the authority for identity.
    try {
      await client.auth.getSession();
    } catch (error) {
      throw persistenceFailure ?? error;
    }
    // A subscriber can finish before getSession joins its refresh. Preserve
    // its failed write even if a later reader sees the refreshed memory state.
    if (persistenceFailure) throw persistenceFailure;
    // Ordinary stale-session AuthErrors must still allow a new sign-in.
  }

  return client;
}
