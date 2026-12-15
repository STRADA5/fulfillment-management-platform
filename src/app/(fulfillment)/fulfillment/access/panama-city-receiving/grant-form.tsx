"use client";

import { useActionState } from "react";
import Link from "next/link";
import { grantPanamaQualityManager, grantPanamaReceiving, type QualityManagerGrantState, type ReceivingGrantState } from "./actions";

const initialState: ReceivingGrantState = { status: "ready" };

export function PanamaReceivingGrantForm() {
  const [state, submit, pending] = useActionState(grantPanamaReceiving, initialState);
  if (state.status === "active") {
    return <p role="status" className="rounded-lg border border-emerald-600 bg-emerald-950 p-4 text-emerald-100">
      Receiver access is active for your owner sign-in at Panama City.
    </p>;
  }

  return <form action={submit} className="grid gap-4">
    <label className="flex min-h-11 items-center gap-3">
      <input name="confirm" type="checkbox" value="yes" required />
      I approve adding Receiver access to my existing sign-in at Panama City.
    </label>
    {state.message ? <p role="alert" className="text-amber-200">{state.message}</p> : null}
    <button type="submit" disabled={pending} className="min-h-11 w-fit rounded-lg bg-cyan-300 px-4 font-semibold text-slate-950 disabled:opacity-60">
      {pending ? "Saving Receiver access…" : "Add Receiver access"}
    </button>
  </form>;
}

export function PanamaQualityManagerGrantForm() {
  const [state, submit, pending] = useActionState(grantPanamaQualityManager, { status: "ready" } as QualityManagerGrantState);
  if (state.status === "active") return <PanamaQualityManagerActive qualityUrl={state.qualityUrl} />;

  return <form action={submit} className="grid gap-4 border-t border-slate-700 pt-5">
    <label className="flex min-h-11 items-center gap-3">
      <input name="confirmManager" type="checkbox" value="yes" required />
      Change my existing Panama City assignment from Receiver to Manager. Manager access also permits other warehouse operations.
    </label>
    {state.message ? <p role="alert" className="text-amber-200">{state.message}</p> : null}
    <button type="submit" disabled={pending} className="min-h-11 w-fit rounded-lg bg-cyan-300 px-4 font-semibold text-slate-950 disabled:opacity-60">
      {pending ? "Saving Manager access…" : "Change to Manager"}
    </button>
  </form>;
}

export function PanamaQualityManagerActive({ qualityUrl }: { qualityUrl: string }) {
  return <div className="grid gap-3">
    <p role="status" className="text-emerald-200">Manager access is active for your owner sign-in at Panama City.</p>
    <Link href={qualityUrl} className="w-fit text-cyan-200 underline">Open the two-kit quality review</Link>
  </div>;
}
