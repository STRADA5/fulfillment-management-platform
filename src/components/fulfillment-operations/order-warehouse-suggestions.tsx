import type {OrderWarehouseSuggestions} from '@/lib/fulfillment-inventory/order-routing';

export function OrderWarehouseSuggestionsCard({suggestions}:{suggestions:OrderWarehouseSuggestions|null}){
 const first=suggestions?.warehouses[0];
 return <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5 sm:p-7" aria-labelledby="warehouse-heading">
  <h1 id="warehouse-heading" className="text-2xl font-semibold text-slate-100">Shipping warehouse</h1>
  {!suggestions?<p className="mt-4 text-slate-300" role="status">Warehouse suggestions are unavailable. Reload this page to try again.</p>
   :suggestions.reason==='already-assigned'?<p className="mt-4 text-slate-300">This order already has a stock assignment. Keep its current shipping plan.</p>
   :suggestions.reason==='destination-unresolved'?<p className="mt-4 text-slate-300">Check the delivery ZIP code before choosing a warehouse.</p>
   :!first?<p className="mt-4 text-slate-300">No approved warehouse currently has the full order available. The order needs a stock review.</p>
   :<><p className="mt-5 text-sm text-slate-400">Suggested warehouse</p><p className="mt-1 text-xl font-semibold text-cyan-200">{first.name}</p>
    <p className="mt-3 text-sm text-slate-300">This is the closest available option based on the delivery ZIP code. Stock is not reserved yet.</p>
    {suggestions.warehouses.length>1?<details className="mt-5 border-t border-slate-700 pt-4"><summary className="min-h-11 cursor-pointer text-sm text-slate-300">Other available warehouses</summary><ul className="mt-2 space-y-2 text-sm text-slate-300">{suggestions.warehouses.slice(1).map(w=><li key={w.locationId}>{w.name}</li>)}</ul></details>:null}
   </>}
 </section>;
}
