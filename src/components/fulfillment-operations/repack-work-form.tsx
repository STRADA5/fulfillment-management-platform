"use client";
import {startTransition,useActionState,useRef,useState} from "react";
import {reviewRepackWorkAction} from "@/app/(fulfillment)/fulfillment/repack-work/actions";
import {parseWorkForm,unchangedWork,type RepackWork,type WorkState} from "@/lib/fulfillment-inventory/repack-work-contracts";
import {packLabel} from "@/lib/fulfillment-inventory/packs";
import {RepackRecoveryForm} from "./repack-recovery-form";
import {useFormReady} from "@/lib/fulfillment-inventory/use-form-ready";
const field="min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-100";
const button="min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50";
export function RepackWorkForm({work,initialRequestId,today}:{work:RepackWork|null;initialRequestId:string;today:string}) {
 const [snapshot]=useState(work),[request]=useState(initialRequestId),[values,setValues]=useState<Record<string,string|boolean>>({operation:"",sourceCount:"",remainingCount:"",inspectionReference:"",notes:"",reason:"",physicalWorkStarted:""});
 const [review,setReview]=useState<ReturnType<typeof parseWorkForm>>(null),[error,setError]=useState("");const original=useRef<FormData|null>(null);
 const [state,action,pending]=useActionState(async(previous:WorkState,_unused:FormData):Promise<WorkState>=>{
  if(!original.current)return {error:"Review the operation before confirming."};
  try {const next=await reviewRepackWorkAction({},original.current);return previous.uncertain&&!next.saved?{...next,uncertain:true,stale:false}:next;}
  catch{return {uncertain:true,error:"Connection interrupted. Keep the goods protected and retry only this same operation."};}
 },{});
 const ready=useFormReady();
 if(!snapshot)return <p className="text-sm text-slate-300">No verified work snapshot. Reload the current job before preparing an operation.</p>;
 const current=`/fulfillment/repack-work?client=${snapshot.owner_tenant_id}&location=${snapshot.location_id}&work=${snapshot.work_id}`;
 if(state.saved) {
  const saved=state.saved;
  return <section role="status" aria-label="Repack work saved" className="rounded-xl border border-emerald-600 p-5">
   <h2 className="text-xl font-semibold text-emerald-300">{saved.operation==="complete"?"Completion saved":saved.operation==="cancel"?"Untouched cancellation saved":"Problem recorded — keep goods held"}</h2>
   {saved.operation==="complete"?<><p className="mt-3">{saved.result.conversion.source_package_count} × {packLabel(saved.result.conversion.source_units_per_pack)} converted once.</p>
    <ul className="mt-3 grid gap-2">{saved.result.conversion.outputs.map(o=><li key={o.batch_id} className="break-words">{o.package_count} × {packLabel(o.units_per_pack)} · {o.sku} · quarantined, zero sellable packages</li>)}</ul>
    <p className="mt-3 text-sm">Untouched source packages at completion: {saved.result.conversion.source_quantity_available_at_repack}. These are historical saved counts, not current stock.</p>
    <a href={`/fulfillment/output-quality?client=${snapshot.owner_tenant_id}&location=${snapshot.location_id}`} className="mt-3 inline-block min-h-11 py-3 text-cyan-300 underline">Review output quality separately</a></>:
    saved.operation==="cancel"?<p className="mt-3">The untouched hold was cancelled. No packages were added or deducted. Source count at cancellation: {saved.result.source_quantity_at_cancel}; this is historical, not current stock.</p>:
    <p className="mt-3">The incident and reconciliation requirement were recorded together. This report changed no stock quantities. Do not complete or cancel the job as untouched.</p>}
   <p className="mt-3 text-sm text-slate-300">No output quality release, catalog publication, pricing approval, payment or order packing was performed.</p>
   <a href={current} className="mt-3 inline-block min-h-11 py-3 text-cyan-300 underline">Refresh current job and history</a>
  </section>;
 }
 if(snapshot.status!=="staged")return <p className="rounded-xl border border-slate-600 p-5">This job is {snapshot.status}. Its history is read-only; do not repeat the conversion or try to undo physical handling here.</p>;
 if(snapshot.requires_reconciliation)return <RepackRecoveryForm work={snapshot} initialRequestId={request}/>;
 const ordinary=unchangedWork(snapshot)&&snapshot.plan_at_stage.source.expires_at>today;
 const operation=String(values.operation),set=(key:string,value:string|boolean)=>setValues(old=>({...old,[key]:value}));
 const checkbox=(key:string,label:string)=><label key={key} className="flex min-h-11 items-start gap-3 text-sm"><input name={key} value="yes" type="checkbox" checked={values[key]===true} onChange={e=>set(key,e.target.checked)} className="mt-1 h-5 w-5 shrink-0"/>{label}</label>;
 const input=(key:string,label:string,zero=false)=><label key={key} className="grid gap-1 text-sm">{label}<input name={key} required inputMode="numeric" pattern={zero?"(0|[1-9][0-9]{0,9})":"[1-9][0-9]{0,9}"} value={String(values[key]??"")} onChange={e=>set(key,e.target.value)} className={field}/></label>;
 return <form aria-label="Review held repack work" method="post" className="grid gap-5" onSubmit={event=>{
  event.preventDefault();setError("");if(!review){
   const data=new FormData(event.currentTarget),parsed=parseWorkForm(data);
   if(!parsed||parsed.operation!=="report"&&!ordinary){setError("Enter every exact package count and required check. If the goods or counts differ, choose Report a problem instead of forcing completion.");return;}
   data.set("reviewed","yes");original.current=data;setReview(parsed);return;
  }startTransition(()=>action(new FormData()));
 }}>
  {Object.entries({ownerTenantId:snapshot.owner_tenant_id,custodianProviderId:snapshot.custodian_provider_id??"",locationId:snapshot.location_id,workId:snapshot.work_id,
    requestId:request,expectedVersion:String(snapshot.version),snapshot:JSON.stringify(snapshot)}).map(([name,value])=><input key={name} name={name} type="hidden" value={value}/>)}
  <p className="text-sm text-slate-300">Only use this for an existing saved work hold. A preview is not permission to open goods. Database rollback cannot undo physical handling. No checks or counts are assumed.</p>
  {!ordinary?<p role="alert" className="rounded-lg border border-amber-500 p-4 text-sm text-amber-200">The current source no longer matches the original unchanged hold, or its recorded expiry is no longer future. Keep the goods protected and report the problem; do not cancel or force completion.</p>:null}
  <fieldset hidden={Boolean(review)} disabled={!ready||pending||Boolean(review)||state.uncertain||state.stale} className="grid min-w-0 gap-4">
   <legend className="mb-3 text-lg font-semibold">Choose what actually happened</legend>
   <label className="grid gap-1 text-sm">Work operation<select name="operation" value={operation} onChange={e=>set("operation",e.target.value)} required className={field}>
    <option value="">Choose an operation</option><option value="complete" disabled={!ordinary}>Complete — count finished packages</option><option value="cancel" disabled={!ordinary}>Cancel — only if every original package is untouched</option><option value="report">Report a problem — keep goods held</option>
   </select></label>
   {operation==="complete"?<>
    <p className="text-sm">Count the actual finished packages and every untouched original package. Do not enter item contents as package counts.</p>
    {snapshot.plan_at_stage.outputs.map((o,n)=>input(`outputCount${n}`,`Finished ${o.sku} packages (${packLabel(o.units_per_pack)})`))}
    {input("remainingCount",`Untouched original ${snapshot.plan_at_stage.source.sku} packages remaining`,true)}
    {checkbox("physicallyRepacked","I physically completed this exact saved repacking plan")}
    {checkbox("remainingUntouched","All remaining original packages are untouched and counted")}
    {checkbox("identityChecked","I checked the product, SKU and lot identities")}{checkbox("conditionChecked","I checked physical condition and supporting records")}{checkbox("expiryChecked","I checked the recorded expiry is correct and in the future")}
   </>:operation==="cancel"?<>
    <p className="text-sm text-amber-200">This is not an undo button. If anything was opened, changed, damaged or is uncertain, report a problem instead.</p>
    {input("sourceCount",`Entire untouched source batch counted (${snapshot.plan_at_stage.source.sku} packages)`)}
    {checkbox("goodsUntouched","Every original package is unopened and unchanged; no repacking started")}{checkbox("identityChecked","I checked the product, SKU and lot identities")}{checkbox("conditionChecked","I checked physical condition and supporting records")}
   </>:operation==="report"?<>
    <label className="grid gap-1 text-sm">Problem reason<select name="reason" value={String(values.reason)} onChange={e=>set("reason",e.target.value)} required className={field}><option value="">Choose a reason</option>
     <option value="interrupted">Work interrupted</option><option value="count_discrepancy">Counts do not match</option><option value="identity_uncertain">SKU or lot identity uncertain</option><option value="condition_damage">Condition issue or damage</option><option value="expiry_uncertain">Expiry uncertain</option></select></label>
    <label className="grid gap-1 text-sm">Has physical repacking started?<select name="physicalWorkStarted" value={String(values.physicalWorkStarted)} onChange={e=>set("physicalWorkStarted",e.target.value)} required className={field}><option value="">Choose yes or no</option><option value="yes">Yes</option><option value="no">No</option></select></label>
    <p className="text-sm text-amber-200">This records a blocking incident without changing stock. It does not approve corrected counts, clear a recall or release goods.</p>
   </>:null}
   {operation?<><label className="grid gap-1 text-sm">Inspection or incident reference<input name="inspectionReference" required maxLength={120} className={field} value={String(values.inspectionReference)} onChange={e=>set("inspectionReference",e.target.value)}/></label>
    <label className="grid gap-1 text-sm">Work notes<textarea name="notes" required maxLength={2000} className={field+" min-h-24 py-2"} value={String(values.notes)} onChange={e=>set("notes",e.target.value)}/></label></>:null}
  </fieldset>
  {review?<section aria-label="Repack operation preview" className="rounded-xl border border-cyan-700 bg-slate-950 p-5"><h2 className="text-xl font-semibold">Confirm the reviewed operation</h2>
   <p className="mt-3 font-semibold">{review.operation==="complete"?"Complete the saved plan":review.operation==="cancel"?"Cancel untouched work":"Report a problem and keep goods held"}</p>
   {review.operation==="complete"?<><ul className="mt-3 list-inside list-disc">{snapshot.plan_at_stage.outputs.map(o=><li key={o.variant_id}>{o.package_count} × {packLabel(o.units_per_pack)} · {o.sku}</li>)}</ul><p className="mt-2 text-sm">Untouched source remainder: {snapshot.plan_at_stage.remaining_source_packages} packages. Outputs remain quarantined with zero sellable stock.</p></>:
    review.operation==="cancel"?<p className="mt-3 text-sm">All {snapshot.full_batch_packages_held_at_stage} original packages must be untouched. This releases only the unchanged work hold, with no stock addition.</p>:
    <p className="mt-3 text-sm">Problem: {String(review.data.reason).replaceAll("_"," ")}. Physical work started: {review.data.physical_work_started?"yes":"no"}. No stock counts will change.</p>}
   <p className="mt-3 break-words text-sm">Reference: {review.reference}<br/>{review.notes}</p><p className="mt-3 text-sm text-amber-200">The server rechecks current permissions, versions and safety. No quality approval, catalog publication, payment or packing confirmation is implied.</p>
  </section>:null}
  {error||state.error?<p role="alert" className="rounded-lg border border-amber-500 p-4 text-sm text-amber-200">{error||state.error}</p>:null}
  <div className="flex flex-wrap gap-3"><button type="submit" className={button} disabled={!ready||pending||state.stale||!operation}>{pending?"Saving…":state.uncertain?"Retry same operation":review?"Confirm operation":"Review operation"}</button>
   {review&&!state.uncertain&&!state.stale?<button type="button" disabled={pending} className="min-h-11 rounded-lg border border-slate-600 px-4" onClick={()=>{original.current=null;setReview(null);}}>Edit review</button>:null}</div>
  {state.stale?<a href={current} className="min-h-11 py-3 text-cyan-300 underline">Reload current job before starting again</a>:state.uncertain?<p className="text-sm">The original operation, counts and retry key stay locked. <a href={current} target="_blank" rel="noopener noreferrer" className="text-cyan-300 underline">Read job history in another tab</a> before starting anything new.</p>:null}
 </form>;
}
