"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {recordCompanyAuthHistory} from '@/lib/auth/company-history';
import { applicationOrigin } from "@/lib/auth/origin";
import { clientOwnerAcceptancePath } from "@/lib/fulfillment-access/client-onboarding";

export type ConfirmationResult = { status: "idle" | "invalid" | "unavailable" | "check-email" | "wait" };
/** Explicit recovery for an existing invitation; never creates an account or grants access. */
export async function resendInvitationConfirmation(_: ConfirmationResult, form: FormData): Promise<ConfirmationResult> {
  const names = ["kind", "invitation", "email"];
  if ([...form.keys()].some(key => !names.includes(key) && !key.startsWith("$ACTION_")) || names.some(key => form.getAll(key).length !== 1)) return { status: "invalid" };
  const input = z.strictObject({ kind: z.enum(["client", "staff"]), invitation: z.uuid(), email: z.string().trim().pipe(z.email().max(254)).transform(s => s.toLowerCase()) }).safeParse(Object.fromEntries(names.map(key => [key, form.get(key)])));
  if (!input.success) return { status: "invalid" };
  try {
    const origin = applicationOrigin();
    const client = await createSupabaseServerClient({ cookieWriteMode: "required" });
    const eligibility = await client.rpc(input.data.kind === "client" ? "client_workspace_invitation_eligible" : "staff_invitation_signup_eligible", { p_invitation: input.data.invitation, p_email: input.data.email });
    if (eligibility.error || eligibility.data !== true) return { status: "unavailable" };
    const callback = new URL("/auth/callback", origin);
    callback.searchParams.set("next", input.data.kind === "client" ? clientOwnerAcceptancePath(input.data.invitation) : "/fulfillment/invitations");
    const result = await client.auth.resend({ type: "signup", email: input.data.email, options: { emailRedirectTo: callback.toString() } });
    if (!result || !result.data || result.error) {
      const code = result?.error?.code;
      return { status: code === "over_email_send_rate_limit" || code === "over_request_rate_limit" || result?.error?.status === 429 ? "wait" : "unavailable" };
    }
    return { status: "check-email" };
  } catch { return { status: "unavailable" }; }
}


export async function switchInvitationAccount(_: { error?: string }, form: FormData): Promise<{ error?: string }> {
  const fields = ["kind", "invitation"];
  if ([...form.keys()].some(key => !fields.includes(key) && !key.startsWith("$ACTION_")) || fields.some(key => form.getAll(key).length !== 1)) return { error: "Use the original invitation to switch accounts." };
  const input = z.strictObject({ kind: z.enum(["client", "staff"]), invitation: z.uuid() }).safeParse(Object.fromEntries(fields.map(key => [key, form.get(key)])));
  if (!input.success) return { error: "Use the original invitation to switch accounts." };
  try {
    const client = await createSupabaseServerClient({ cookieWriteMode: "required" });
    let verifiedActor:string|undefined;try{const {data,error}=await client.auth.getUser();if(!error)verifiedActor=data.user?.id;}catch{}
    const result = await client.auth.signOut({ scope: "local" });
    if (result.error) return { error: "Sign out could not be confirmed. Try again before changing accounts." };
    if(verifiedActor)await recordCompanyAuthHistory(verifiedActor,'sign_out');
  } catch { return { error: "Sign out could not be confirmed. Try again before changing accounts." }; }
  redirect(`/join/${input.data.kind}?${new URLSearchParams({ invitation: input.data.invitation })}`);
}
