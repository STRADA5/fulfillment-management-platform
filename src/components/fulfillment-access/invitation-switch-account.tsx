"use client";
import { useActionState } from "react";
import { switchInvitationAccount } from "@/app/join/confirmation-actions";
export function InvitationSwitchAccount({ invitation }: { invitation: string }) {
  const [result, submit, pending] = useActionState(switchInvitationAccount, {});
  return <form action={submit} className="mt-5"><input type="hidden" name="kind" value="client" /><input type="hidden" name="invitation" value={invitation} />
    {result.error ? <p role="alert" className="mb-3">{result.error}</p> : null}
    <button type="submit" disabled={pending} className="min-h-12 rounded border border-cyan-300 px-5 text-cyan-200">{pending ? "Signing out..." : "Use another account"}</button>
  </form>;
}
