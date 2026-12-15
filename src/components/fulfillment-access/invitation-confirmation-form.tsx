"use client";
import { useActionState } from "react";
import { resendInvitationConfirmation, type ConfirmationResult } from "@/app/join/confirmation-actions";

export function InvitationConfirmationForm({ invitation, kind }: { invitation: string; kind: "client" | "staff" }) {
  const [result, submit, pending] = useActionState(resendInvitationConfirmation, { status: "idle" } as ConfirmationResult);
  return <section className="mt-8 rounded-xl border border-slate-600 p-5">
    <h2 className="text-xl font-semibold">Already registered, but cannot sign in?</h2>
    <p className="mt-3 text-sm text-slate-300">Confirm your invited email before signing in. Check your inbox and spam folder for the newest confirmation link. Creating a password alone does not confirm your email.</p>
    {result.status === "check-email" ? <p role="status" className="mt-4">If your account still needs confirmation, check your email. Open the newest link in this browser, then return to your invitation. This request does not change your password or grant workspace access.</p> : <form action={submit} className="mt-4 grid gap-4">
      <input type="hidden" name="invitation" value={invitation} /><input type="hidden" name="kind" value={kind} />
      <label className="grid gap-2">Invited email for confirmation<input name="email" type="email" required maxLength={254} autoComplete="email" className="min-h-12 w-full min-w-0 rounded border border-slate-600 bg-slate-950 px-3" /></label>
      {result.status === "invalid" ? <p role="alert">Enter the email address that received this invitation.</p> : null}
      {result.status === "unavailable" ? <p role="alert">The confirmation request could not be verified. Check your email first; if nothing arrives, contact your administrator before trying again.</p> : null}
      {result.status === "wait" ? <p role="alert">Too many confirmation requests. Wait a few minutes and check your inbox before trying again.</p> : null}
      <button type="submit" disabled={pending} className="min-h-12 rounded border border-cyan-300 px-4 font-semibold text-cyan-200">{pending ? "Requesting confirmation..." : "Resend confirmation email"}</button>
    </form>}
  </section>;
}
