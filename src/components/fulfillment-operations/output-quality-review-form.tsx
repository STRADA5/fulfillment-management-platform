"use client";
import {startTransition,useActionState,useRef,useState} from "react";
import {reviewOutputQualityAction} from "@/app/(fulfillment)/fulfillment/output-quality/actions";
import {parseOutputQualityForm,type OutputQualityPreview,type OutputQualityState} from "@/lib/fulfillment-inventory/output-quality-contracts";
import {packLabel} from "@/lib/fulfillment-inventory/packs";
import {useFormReady} from "@/lib/fulfillment-inventory/use-form-ready";
const field="min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-100";
const button="min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50";

export function OutputQualityReviewForm({preview,initialRequestId,today}:{preview:OutputQualityPreview;initialRequestId:string;today:string}) {
  // Revalidation must not swap a pending/uncertain review for a new snapshot,
  // timestamp or key. A full explicit reload is required for a stale preview.
  const [snapshot]=useState(()=>({...preview,...preview.output,receipt_id:preview.repack_event_id,batch_updated_at:preview.output.current_updated_at,
    current_batch_status:preview.output.current_status,current_batch_quantity_available:preview.output.current_quantity_available,current_source_quantity:preview.output.current_quantity_available,
    supplier_lot_number:preview.parent.supplier_lot_number,review:preview.review?{...preview.review,...preview.review.result}:null})),[request]=useState(initialRequestId);
  const [values,setValues]=useState({decision:"",reviewedCount:"",inspectionReference:"",reviewNotes:"",identityChecked:false,conditionChecked:false,expiryChecked:false});
  const [review,setReview]=useState<ReturnType<typeof parseOutputQualityForm>>(null),[localError,setLocalError]=useState("");
  const original=useRef<FormData|null>(null);
  const [state,action,pending]=useActionState(async (previous:OutputQualityState,_unused:FormData):Promise<OutputQualityState>=>{
    if(!original.current)return {error:"Review the decision before confirming."};
    try {
      const result=await reviewOutputQualityAction({},original.current);
      return previous.uncertain&&!result.saved?{...result,uncertain:true,stale:false}:result;
    } catch {return {error:"Connection interrupted. Keep this review and retry the same save; do not create another release.",uncertain:true};}
  },{});
  const ready=useFormReady();
  const currentHref=`/fulfillment/output-quality?client=${snapshot.owner_tenant_id}&location=${snapshot.location_id}&batch=${snapshot.batch_id}`;
  if(state.saved)return <section role="status" aria-label="Quality decision saved" className="rounded-xl border border-emerald-600 bg-slate-900 p-5">
    <h2 className="text-xl font-semibold text-emerald-300">Quality decision saved</h2>
    <p className="mt-3">{state.saved.decision==="release"?"Released after your review":"Held after your review"} · {state.saved.package_count} × {packLabel(state.saved.units_per_pack)}</p>
    <p className="mt-2 break-words font-mono text-sm">{state.saved.sku}</p>
    <p className="mt-3 text-sm">At review: batch {state.saved.batch_status_at_review}; {state.saved.quantity_available_at_review} packages available; source quantity {state.saved.source_quantity_at_review}.</p>
    <p className="mt-2 text-sm text-slate-300">These are saved historical quantities, not current stock. No products were published, pricing approved, payment collected or orders packed.</p>
    <p className="mt-2 break-all text-xs text-slate-400">Event {state.saved.quality_event_id}</p>
    <a href={currentHref} className="mt-4 inline-block min-h-11 py-3 text-cyan-300 underline">Refresh current review</a>
  </section>;
  if(snapshot.review)return <section aria-label="Recorded quality decision" className="rounded-xl border border-slate-600 bg-slate-900 p-5">
    <h2 className="text-xl font-semibold">Recorded decision: {snapshot.review.decision}</h2>
    <p className="mt-3 break-words text-sm">Reference: {snapshot.review.inspection_reference}<br/>{snapshot.review.review_notes}</p>
    <p className="mt-3 break-all text-xs text-slate-400">Operator {snapshot.review.actor_user_id} · {snapshot.review.reviewed_at} · Event {snapshot.review.quality_event_id}</p>
    <p className="mt-3 text-sm">This decision is historical. Current quantities are shown above. Initial review cannot clear a saved hold, release twice or resolve a recall.</p>
  </section>;
  if(snapshot.current_batch_status!=="quarantined"||snapshot.current_batch_quantity_available!==0||snapshot.current_source_quantity!==0)return <p role="alert" className="rounded-xl border border-amber-500 p-5 text-amber-200">This is not an initial quarantined repack output. Initial review cannot change existing holds or stock. No release form is available.</p>;
  const releaseCandidate=snapshot.blockers.length===0&&snapshot.expires_at!==null&&snapshot.expires_at>today;
  return <form aria-label="Manager repack output review" method="post" className="grid gap-5" onSubmit={event=>{
    event.preventDefault();setLocalError("");
    if(!review) {
      const data=new FormData(event.currentTarget),parsed=parseOutputQualityForm(data);
      if(!parsed||(parsed.data.decision==="release"&&!releaseCandidate)) {setLocalError("Enter the full package count and review evidence. Release also needs all three checks and a known future expiry.");return;}
      data.set("reviewed","yes");original.current=data;setReview(parsed);return;
    }
    startTransition(()=>action(new FormData()));
  }}>
    {Object.entries({ownerTenantId:snapshot.owner_tenant_id,custodianProviderId:snapshot.custodian_provider_id??"",locationId:snapshot.location_id,
      repackEventId:snapshot.repack_event_id,parentGeneration:snapshot.parent_generation,batchId:snapshot.batch_id,variantId:snapshot.variant_id,sku:snapshot.sku,unitsPerPack:String(snapshot.units_per_pack),
      packageCount:String(snapshot.package_count),expectedUpdatedAt:snapshot.batch_updated_at,requestId:request}).map(([name,value])=><input key={name} type="hidden" name={name} value={value}/>)}
    <p className="text-sm text-slate-300">Your operational review is not automated laboratory or compliance certification. Review the physical goods and supporting records before choosing a decision.</p>
    {!releaseCandidate?<p className="rounded-lg border border-amber-600 p-4 text-sm text-amber-200">Release is blocked by the current parent safety, completed-work, expiry or stock checks. A hold can still be recorded. Recovery-held, standalone and historical conversions need separate workflows.</p>:null}
    <fieldset hidden={Boolean(review)} disabled={!ready||pending||Boolean(review)||state.uncertain||state.stale} className="grid min-w-0 gap-4">
      <legend className="mb-3 text-lg font-semibold">3. Inspect and record your decision</legend>
      <div className="grid gap-1 text-sm"><label htmlFor="quality-decision">Quality decision</label><select id="quality-decision" name="decision" required className={field} value={values.decision} onChange={e=>setValues(current=>({...current,decision:e.target.value}))}><option value="">Choose hold or release</option><option value="hold">Hold — keep unavailable</option><option value="release" disabled={!releaseCandidate}>Release — open reviewed stock</option></select></div>
      <label className="grid gap-1 text-sm">Packages physically reviewed<input name="reviewedCount" className={field} required inputMode="numeric" pattern="[1-9][0-9]{0,9}" value={values.reviewedCount} onChange={e=>setValues(current=>({...current,reviewedCount:e.target.value}))}/></label>
      <p className="text-xs text-slate-400">Review all {snapshot.package_count} packages. Partial release is not supported.</p>
      <label className="grid gap-1 text-sm">Inspection or evidence reference<input className={field} name="inspectionReference" required maxLength={120} value={values.inspectionReference} onChange={e=>setValues(current=>({...current,inspectionReference:e.target.value}))}/></label>
      <label className="grid gap-1 text-sm">Review notes<textarea name="reviewNotes" className={field+" min-h-24 py-2"} required maxLength={2000} value={values.reviewNotes} onChange={e=>setValues(current=>({...current,reviewNotes:e.target.value}))}/></label>
      {([['identityChecked','I checked the product, SKU, lot and package count'],['conditionChecked','I checked physical condition and supporting records'],['expiryChecked','I verified the recorded expiry is correct and in the future']] as const).map(([name,label])=><label key={name} className="flex min-h-11 items-start gap-3 text-sm"><input name={name} value="yes" type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={values[name]} onChange={e=>setValues(current=>({...current,[name]:e.target.checked}))}/>{label}</label>)}
      <p className="text-xs text-slate-400">All three attestations are required for release. Unchecked items can document why you chose a hold.</p>
    </fieldset>
    {review?<section aria-label="Quality decision preview" className="rounded-xl border border-cyan-700 bg-slate-950 p-5">
      <h2 className="text-xl font-semibold">4. Confirm the reviewed decision</h2><p className="mt-3">{review.data.decision==="release"?"Release":"Hold"}: {snapshot.package_count} × {packLabel(snapshot.units_per_pack)} · {snapshot.item_count} items</p>
      <p className="mt-2 break-words text-sm">{snapshot.sku} · Supplier lot {snapshot.supplier_lot_number}</p>
      <p className="mt-2 break-words text-sm">Reference: {review.data.inspection_reference}<br/>{review.data.review_notes}</p>
      <p className="mt-3 text-sm text-amber-200">{review.data.decision==="release"?"This will open the full repack output at its original owner, custodian and location. The server rechecks parent safety, completed work, expiry, stock history and reservations.":"This will record a hold with zero available stock. This initial workflow cannot clear that hold."}</p>
      <p className="mt-2 text-sm text-slate-300">This does not publish products, approve pricing, collect payment or pack orders.</p>
    </section>:null}
    {localError||state.error?<p role="alert" className="rounded-lg border border-amber-500 p-4 text-sm text-amber-200">{localError||state.error}</p>:null}
    <div className="flex flex-wrap gap-3"><button type="submit" className={button} disabled={!ready||pending||state.stale}>{pending?"Saving…":state.uncertain?"Retry same quality decision":review?review.data.decision==="release"?"Confirm release":"Confirm hold":"Review decision"}</button>
      {review&&!state.uncertain&&!state.stale?<button type="button" className="min-h-11 rounded-lg border border-slate-600 px-4" disabled={pending} onClick={()=>{setReview(null);original.current=null;}}>Edit decision</button>:null}</div>
    {state.stale?<a className="text-sm text-cyan-300 underline" href={currentHref}>Reload current review before starting again</a>:state.uncertain?<p className="text-sm text-slate-300">The original preview, decision and retry key are locked. <a className="text-cyan-300 underline" target="_blank" rel="noopener noreferrer" href={currentHref}>Read the recorded decision in another tab</a> before starting anything new.</p>:null}
  </form>;
}


