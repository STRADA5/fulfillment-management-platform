"use client";

import { useActionState } from "react";
import { grantPanamaInspection, type InspectionGrantState } from "./actions";

const initialState: InspectionGrantState = { status: "ready" };

export function PanamaInspectionGrantForm() {
  const [state, submit, pending] = useActionState(grantPanamaInspection, initialState);

  if (state.status === "recorded") {
    return <p role="status" className="rounded-lg border border-emerald-600 bg-emerald-950 p-4 text-emerald-100">
      Inspection grant recorded for Heaven, limited to Strada Vitality stock at Panama City.
    </p>;
  }

  return <form action={submit} className="grid gap-4">
    <label className="flex min-h-11 items-center gap-3">
      <input name="confirm" type="checkbox" value="yes" required />
      I approve independent inspection for this exact scope.
    </label>
    {state.message ? <p role="alert" className="text-amber-200">{state.message}</p> : null}
    <button type="submit" disabled={pending} className="min-h-11 w-fit rounded-lg bg-cyan-300 px-4 font-semibold text-slate-950 disabled:opacity-60">
      {pending ? "Recording inspection grant…" : "Grant inspection"}
    </button>
  </form>;
}
