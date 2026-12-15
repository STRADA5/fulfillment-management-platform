import {randomUUID} from 'node:crypto';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {ReceiptTraceabilityReview,ReceiptTraceabilityResult} from '@/lib/fulfillment-inventory/receipt-traceability';
import {correctReceiptTraceability} from '@/app/(fulfillment)/fulfillment/quality/traceability-actions';
export async function ReceiptTraceabilityForm({owner,location,custodian,receipt,request,check}:{owner:string;location:string;custodian:string|null;receipt:string;request?:string;check?:string}){
 const{client,user}=await getFulfillmentAccessSession();
 const scope={p_owner:owner,p_custodian:custodian,p_location:location,p_receipt:receipt};
 const r=await client.rpc('read_fulfillment_receipt_traceability',scope),p=ReceiptTraceabilityReview.safeParse(r.data);
 if(r.error||!p.success||p.data.actor_id!==user.id||p.data.owner_id!==owner||p.data.receipt_id!==receipt)return null;
 const review=p.data;
 let saved=false;
 if(request){const r=await client.rpc('read_fulfillment_receipt_traceability_result',{...scope,p_request:request}),v=ReceiptTraceabilityResult.safeParse(r.data);
  saved=!r.error&&v.success&&v.data.receipt_id===receipt&&v.data.actor_id===user.id&&v.data.request_id===request&&v.data.version===review.version;}
 const field='min-h-11 min-w-0 rounded border border-slate-600 bg-slate-950 px-3 text-slate-100';
 return <section aria-label="Receipt lot traceability" className="mt-6 grid gap-3 rounded-xl border border-slate-700 bg-slate-900 p-5">
  <h2 className="text-xl font-semibold">Supplier lot and receipt history</h2><p className="break-words">Current supplier lot: {review.supplier_lot}</p>
  <p className="break-all text-sm text-slate-400">Internal batch reference: {review.internal_batch_reference}</p>
  {review.version>0?<p className="break-words text-sm text-slate-300">Original entry: {review.original_supplier_lot}. Correction {review.version} preserves the original receipt and audit history.</p>:null}
  {saved?<p role="status" className="text-cyan-200">The original supplier-lot correction is saved and verified. Quantities, expiry and availability were not changed by this correction.</p>:check?<p role="alert" className="text-amber-200">The correction could not be independently verified. Keep this receipt and original request; do not create a duplicate delivery.</p>:null}
  {review.eligible?<details><summary className="min-h-11 cursor-pointer text-cyan-200">Correct the supplier lot before release</summary>
   <p className="my-3 text-sm">Use the physical label or supporting supplier records. The internal batch reference is separate from the supplier lot. This does not release stock.</p>
   <form action={correctReceiptTraceability} className="grid gap-4"><input type="hidden" name="snapshot" value={JSON.stringify(review)}/><input type="hidden" name="request" value={request??randomUUID()}/>
    <label className="grid gap-2">Correct supplier lot<input name="supplierLot" className={field} maxLength={120} required/></label>
    <label className="grid gap-2">Supporting evidence reference<input name="reference" className={field} maxLength={120} required/></label>
    <label className="grid gap-2">Reason for correction<textarea name="reason" className={field+' min-h-24 py-2'} maxLength={2000} required/></label>
    <label className="flex min-h-11 items-start gap-3"><input type="checkbox" name="reviewed" value="yes" required/>I reviewed this receipt and supporting records. Only the supplier-lot annotation is being corrected.</label>
    <button className="min-h-11 justify-self-start rounded bg-cyan-300 px-4 py-3 font-semibold text-slate-950">Save reviewed lot correction</button>
   </form></details>:null}
 </section>;
}
