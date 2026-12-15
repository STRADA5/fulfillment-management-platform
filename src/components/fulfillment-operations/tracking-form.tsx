"use client";
import { WorkspaceText } from "@/components/localization/workspace-language";
import { WorkspaceButton, WorkspaceInput } from "@/components/localization/workspace-language";
// Same manual tracking interaction as the existing Bulk warehouse adapter.
import { useActionState, useState } from "react";
import { recordTracking, type TrackingState, } from "@/app/(fulfillment)/fulfillment/actions";
export function TrackingForm({ tenantId, orderId, }: {
    tenantId: string;
    orderId: string;
}) {
    const [state, action, pending] = useActionState(recordTracking, {} as TrackingState);
    const [requestId] = useState(() => crypto.randomUUID());
    return (<form action={action} className="mt-4 grid gap-3 sm:grid-cols-2">
      <WorkspaceInput type="hidden" name="tenantId" value={tenantId}/>
      <WorkspaceInput type="hidden" name="orderId" value={orderId}/>
      <WorkspaceInput type="hidden" name="requestId" value={requestId}/>
      <label><WorkspaceText text="Carrier"/><WorkspaceInput className="mt-1 min-h-11 w-full rounded border p-2" name="carrier" required minLength={2} maxLength={80}/>
      </label>
      <label><WorkspaceText text="Tracking number"/><WorkspaceInput className="mt-1 min-h-11 w-full rounded border p-2" name="tracking" required minLength={4} maxLength={120}/>
      </label>
      <WorkspaceButton disabled={pending || Boolean(state.success)} className="min-h-11 rounded bg-slate-950 px-4 py-2 text-white disabled:opacity-50"><WorkspaceText text="Record manual shipment"/></WorkspaceButton>
      <p className="text-sm text-slate-500"><WorkspaceText text="Use only after handing the packed order to the carrier. This records tracking; it does not buy a label."/></p>
      {state.error && <p role="alert">{state.error}</p>}
      {state.success && <p role="status">{state.success}</p>}
    </form>);
}
