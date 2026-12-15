import type {PackingState} from '@/lib/fulfillment-inventory/packing-confirmation';
import {packingEvidenceUrl} from '@/lib/fulfillment-inventory/packing-evidence-contracts';
import {packLabel} from '@/lib/fulfillment-inventory/packs';
export function PackingSavedView({saved,requestId}:{saved:NonNullable<PackingState['saved']>;requestId:string}){
 const current=`/fulfillment/packing?client=${saved.owner_tenant_id}&order=${saved.order_id}`;
 return <section role="status" aria-label="Packing saved" className="rounded-xl border border-emerald-600 p-5"><h2 className="text-xl font-semibold text-emerald-300">One package confirmed packed</h2>
  <p className="mt-3 break-words">1 × {packLabel(saved.units_per_pack)} · {saved.sku} · Lot {saved.lot_number}</p>
  <p className="mt-3">Saved count: {saved.packed_packages_after} of {saved.allocated_packages}; {saved.remaining_packages_after} packages remaining at confirmation.</p>
  <p className="mt-3 text-sm">Inventory was already reserved by the order. Packing deducted no additional stock. Source availability at confirmation: {saved.source_available_packages_at_confirmation} packages.</p>
  <p className="mt-3 break-words text-sm text-slate-300">Operator {saved.actor_user_id} · {saved.recorded_at}<br/>Evidence {saved.packing_event_id}<br/>Original operation {requestId}</p>
  <p className="mt-3 text-sm text-amber-200">Historical saved evidence, not current permission to ship. Payment, safety and dispatch checks remain separate.</p>
  <div className="mt-3 flex flex-wrap gap-x-5"><a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={packingEvidenceUrl({client:saved.owner_tenant_id,order:saved.order_id,event:saved.packing_event_id,request:requestId})}>Read this saved packing confirmation</a>
   <a href={current} className="inline-block min-h-11 py-3 text-cyan-300 underline">Load current counts for the next package</a></div>
 </section>;
}
