import "server-only";
import { cache } from "react";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// React cache is scoped to a server render. Never persist identities across requests.
export const readAuthSession = cache(async () => {
  const client = await createSupabaseServerClient();
  const { data, error } = await client.auth.getUser();
  return { client, user: error ? null : data.user, error };
});
