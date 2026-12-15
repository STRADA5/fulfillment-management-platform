"use client";

import { useActionState } from "react";
import { approvePilotOffers, type PilotOfferState } from "./actions";

const initial: PilotOfferState = { status: "ready" };

export function PilotOfferApprovalForm({ request, snapshot }: { request: string; snapshot: string }) {
  const [state, submit, pending] = useActionState(approvePilotOffers, initial);
  if (state.status === "saved") return <p role="status" className="text-emerald-200">Both private offers were recorded for this account.</p>;
  return <form action={submit} className="grid gap-4">
    <input type="hidden" name="request" value={request} />
    <input type="hidden" name="snapshot" value={snapshot} />
    <label className="flex items-start gap-3">
      <input type="checkbox" name="confirm" value="yes" required className="mt-1" />
      I checked the buyer account, warehouse, one-kit order minimum, and both Tier 2 offers.
    </label>
    {state.message && <p role="alert" className="text-amber-200">{state.message}</p>}
    <button type="submit" disabled={pending} className="min-h-11 w-fit rounded-lg bg-cyan-300 px-4 font-semibold text-slate-950 disabled:opacity-60">
      {pending ? "Saving offers…" : "Approve both private offers"}
    </button>
  </form>;
}
