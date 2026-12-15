"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import type { z } from "zod";
import type { FulfillmentInventoryConfigurationSchema, FulfillmentStockWorkspaceSchema } from "@/lib/fulfillment-inventory/contracts";
import { requestFulfillmentTransferAction } from "@/app/(fulfillment)/fulfillment/inventory/actions";

type Locations = z.infer<typeof FulfillmentInventoryConfigurationSchema>["locations"];
type Balances = z.infer<typeof FulfillmentStockWorkspaceSchema>["balances"];

export function StockTransferForm({ locations, balances, returnTo }: { locations: Locations; balances: Balances; returnTo: string }) {
  const [balanceId, setBalanceId] = useState("");
  const sources = balances.filter(balance => balance.quantity_on_hand > 0 && balance.quantity_on_hand === balance.authoritative_on_hand && locations.some(location => location.id === balance.location_id && location.status === "active"));
  const source = sources.find(balance => balance.id === balanceId);
  const destinations = locations.filter(location => location.status === "active" && location.id !== source?.location_id && (location.scope_kind === "provider" || location.client_tenant_id === source?.stock_owner_tenant_id));
  const fieldClass = "min-h-11 min-w-0 w-full rounded-md border border-slate-300 bg-white px-3 text-sm";
  return <form action={requestFulfillmentTransferAction} className="grid gap-3 rounded-lg bg-slate-50 p-4">
    <h3 className="font-semibold">Move stock between locations</h3>
    <p className="text-sm text-slate-600">Choose a lot, destination, and quantity. Ownership stays with the same business. Stock is checked again before dispatch.</p>
    <input type="hidden" name="returnTo" value={returnTo} />
    <input type="hidden" name="sourceLocationId" value={source?.location_id ?? ""} />
    <input type="hidden" name="batchId" value={source?.batch_id ?? ""} />
    <input type="hidden" name="destinationBatchId" value="" />
    <label className="grid min-w-0 gap-1 text-sm font-medium">Source lot<select className={fieldClass} required value={balanceId} onChange={event => setBalanceId(event.target.value)}><option value="">Choose stock to move</option>{sources.map(balance => <option key={balance.id} value={balance.id}>{balance.location_name} · {balance.lot_number} · {balance.quantity_on_hand} on hand</option>)}</select></label>
    <label className="grid min-w-0 gap-1 text-sm font-medium">Destination<select key={balanceId} className={fieldClass} name="destinationLocationId" required defaultValue="" disabled={!source}><option value="">Choose destination</option>{destinations.map(location => <option key={location.id} value={location.id}>{location.name} · {location.code}</option>)}</select></label>
    <label className="grid min-w-0 gap-1 text-sm font-medium">Units to move<input key={balanceId} className={fieldClass} name="quantity" type="number" required min={1} max={source?.quantity_on_hand} step={1} disabled={!source} /></label>
    {!sources.length ? <p className="text-sm text-slate-600">No reconciled stock is available to select. Initialize stock or resolve a stock mismatch first.</p> : source && !destinations.length ? <p className="text-sm text-slate-600">Add another active location for this business before requesting a move.</p> : null}
    <TransferSubmit disabled={!source || !destinations.length} />
  </form>;
}

function TransferSubmit({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={disabled || pending} className="min-h-11 rounded-md bg-slate-950 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{pending ? "Requesting transfer…" : "Request stock move"}</button>;
}
