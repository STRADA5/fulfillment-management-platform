"use client";
import { ConfirmationRequired } from "@/components/fulfillment-access/confirmation-required";
import { InvitationConfirmationForm } from "@/components/fulfillment-access/invitation-confirmation-form";
import Link from "next/link";
import { useActionState } from "react";
import { registerInvitedClientOwner, type ClientRegistrationResult } from "./actions";
const initial: ClientRegistrationResult = { status: "idle" };
export function RegisterInvitedClient({ invitation, signIn }: { invitation: string; signIn: string }) {
  const [result, submit, pending] = useActionState(registerInvitedClientOwner, initial);
  if (result.status === "check-email" || result.status === "unavailable") return <ConfirmationRequired invitation={invitation} kind="client" uncertain={result.status === "unavailable"} />;
  return <><Link href={signIn} className="mt-6 inline-flex min-h-12 items-center text-cyan-200 underline">I already have an account - sign in</Link><form action={submit} className="mt-8 grid gap-5"><h2 className="text-xl font-semibold">New owner account</h2><input type="hidden" name="invitation" value={invitation} />
    <label className="grid gap-2">Invited email<input name="email" required type="email" maxLength={254} autoComplete="email" className="min-h-12 rounded border border-slate-600 bg-slate-950 px-3" /></label>
    <label className="grid gap-2">Password<input name="password" required type="password" minLength={12} maxLength={1024} autoComplete="new-password" className="min-h-12 rounded border border-slate-600 bg-slate-950 px-3" /></label>
    {result.status === "invalid" ? <p role="alert">Enter the invited email and a password with at least 12 characters.</p> : null}
    <button type="submit" disabled={pending} className="min-h-12 rounded bg-cyan-300 px-4 font-semibold text-slate-950">{pending ? "Submitting…" : "Create my sign-in account"}</button>
  </form><InvitationConfirmationForm invitation={invitation} kind="client" /></>;
}
