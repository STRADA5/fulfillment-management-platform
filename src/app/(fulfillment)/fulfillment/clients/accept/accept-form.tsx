"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import { acceptClientWorkspace, type OwnerAcceptResult } from "../actions";
const initial: OwnerAcceptResult = { status: "idle" };
export function AcceptClientForm({ invitation, version, request }: { invitation: string; version: number; request: string }) {
  const [result, submit, pending] = useActionState(acceptClientWorkspace, initial);
  const [requestKey] = useState(request);
  return <form action={submit} className="mt-8 grid gap-5">
    <input type="hidden" name="invitation" value={invitation} /><input type="hidden" name="version" value={version} /><input type="hidden" name="request" value={requestKey} />
    {result.status === "active" ? <div role="status"><p>Workspace access is active.</p><Link className="mt-4 inline-flex min-h-11 items-center text-cyan-200 underline" href={`/fulfillment/${result.client}`}>Open workspace</Link></div> : <><label className="flex items-start gap-3"><input type="checkbox" name="authorized" required className="mt-1" />I am authorized to act for this business and accept its workspace and fulfillment relationship.</label>
      {result.status === "invalid" ? <p role="alert">Confirm your authorization before accepting.</p> : result.status === "unavailable" ? <p role="alert">Acceptance could not be confirmed. Retry this same invitation to check or finish it.</p> : null}
      <button type="submit" disabled={pending} className="min-h-12 rounded bg-cyan-300 px-4 font-semibold text-slate-950">{pending ? "Accepting…" : "Accept workspace"}</button></>}
  </form>;
}
