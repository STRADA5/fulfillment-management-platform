"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { postMessage, type MessagePostResult } from "./actions";

const initial: MessagePostResult = { status: "idle" };

export function RefreshMessages() {
  const router = useRouter();
  return (
    <button type="button" onClick={() => router.refresh()} className="min-h-11 text-sm text-cyan-200 underline">
      Refresh messages
    </button>
  );
}

export function MessageComposer({ actor, tenant, relationship, request }: {
  actor: string;
  tenant: string;
  relationship: string | null;
  request: string;
}) {
  const [draft, setDraft] = useState("");
  // Refreshing history must not replace an unconfirmed message's retry key.
  const [initialRequest] = useState(request);
  const [result, submit, pending] = useActionState(postMessage, initial);
  const [acknowledged, setAcknowledged] = useState<string>();
  if (result.status === "sent" && acknowledged !== result.nextRequest) {
    setAcknowledged(result.nextRequest);
    setDraft("");
  }
  const locked = pending || result.status === "unavailable";

  return (
    <form action={submit} className="mt-6 grid gap-3">
      <input type="hidden" name="actor" value={actor} />
      <input type="hidden" name="tenant" value={tenant} />
      <input type="hidden" name="relationship" value={relationship ?? ""} />
      <input type="hidden" name="request" value={acknowledged ?? initialRequest} />
      <label className="grid gap-2 text-sm font-medium">
        Message
        <textarea name="body" rows={3} required maxLength={2000} readOnly={locked}
          className="rounded-lg border border-slate-600 bg-slate-950 p-3 text-slate-100"
          value={draft} onChange={(event) => setDraft(event.target.value)} />
      </label>
      {result.status === "invalid" && <p role="alert">Enter a message of up to 2,000 characters.</p>}
      {result.status === "unavailable" && (
        <p role="alert">We couldn’t confirm the message. Retry to check or finish sending the same message.</p>
      )}
      {result.status === "sent" && !draft && <p role="status">Message sent.</p>}
      <button type="submit" disabled={pending || !draft.trim()} className="min-h-11 w-fit rounded-lg bg-cyan-300 px-4 font-semibold text-slate-950 disabled:opacity-60">
        {pending ? "Sending…" : result.status === "unavailable" ? "Retry message" : "Send message"}
      </button>
    </form>
  );
}
