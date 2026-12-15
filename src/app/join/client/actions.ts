"use server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { applicationOrigin } from "@/lib/auth/origin";
import { clientOwnerAcceptancePath } from "@/lib/fulfillment-access/client-onboarding";

export type ClientRegistrationResult = { status: "idle" | "invalid" | "unavailable" | "check-email" };
export async function registerInvitedClientOwner(_: ClientRegistrationResult, form: FormData): Promise<ClientRegistrationResult> {
  const fields = ["invitation", "email", "password"];
  if (fields.some(n => form.getAll(n).length !== 1)) return { status: "invalid" };
  const parsed = z.object({ invitation: z.uuid(), email: z.email().max(254).transform(s => s.toLowerCase()), password: z.string().min(12).max(1024) }).safeParse(Object.fromEntries(fields.map(n => [n, form.get(n)])));
  if (!parsed.success) return { status: "invalid" };
  try {
    const origin = applicationOrigin();
    const client = await createSupabaseServerClient({ cookieWriteMode: "required" });
    const eligibility = await client.rpc("client_workspace_invitation_eligible", { p_invitation: parsed.data.invitation, p_email: parsed.data.email });
    if (eligibility.error || eligibility.data !== true) return { status: "unavailable" };
    const callback = new URL("/auth/callback", origin);
    callback.searchParams.set("next", clientOwnerAcceptancePath(parsed.data.invitation));
    // Account registration is explicit. No tenant ID, role or approval claim enters user metadata.
    const result = await client.auth.signUp({ email: parsed.data.email, password: parsed.data.password, options: { emailRedirectTo: callback.toString() } });
    if (result.error) return { status: "unavailable" };
    return { status: "check-email" };
  } catch { return { status: "unavailable" }; }
}
