"use client";
import {startTransition,useActionState,useRef,useState} from "react";
import {stageRepackAction} from "@/app/(fulfillment)/fulfillment/repack-stage/actions";
import {parseStageForm,type RepackSelection,type StageState} from "@/lib/fulfillment-inventory/repack-stage-contracts";
import type {RepackPlan} from "@/lib/fulfillment-inventory/repack-work-contracts";
import {packLabel} from "@/lib/fulfillment-inventory/packs";
import {useFormReady} from "@/lib/fulfillment-inventory/use-form-ready";
const field="min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-100";
export function RepackStageForm({plan,selection,initialRequestId}:{plan:RepackPlan|null;selection:RepackSelection|null;initialRequestId:string}) {
 // Cookie refresh may rerender this page after the source becomes held. Keep a
 // previously verified preview/retry even when a later read cannot preview it.
 // A first render without verified source data never creates a mutation form.
 const [snapshot]=useState(plan&&selection?{plan,selection,request:initialRequestId}:null),[values,setValues]=useState<Record<string,string|boolean>>({operationReference:'',notes:''});
 const [review,setReview]=useState(false),[error,setError]=useState(''),original=useRef<FormData|null>(null);
 const [state,action,pending]=useActionState(async(previous:StageState):Promise<StageState>=>{
  if(!original.current)return {error:'Review the hold before confirming.'};
  try{const next=await stageRepackAction({},original.current);return previous.uncertain&&!next.saved?{...next,uncertain:true,stale:false}:next;}
  catch{return {uncertain:true,error:'Connection interrupted. Do not open goods; retry only the same hold.'};}
 },{});
 const ready=useFormReady();
 if(!snapshot)return <p className="text-sm text-slate-300">No verified staging preview. Reload and review an eligible source before preparing a work hold.</p>;
 const p=snapshot.plan,s=snapshot.selection,queue=`/fulfillment/repack-work?client=${s.owner}&location=${s.location}`;
 const preview=`/fulfillment/repack-stage?client=${s.owner}&location=${s.location}&batch=${s.batch}&packages=${s.packages}&target=${s.target}&targets=${s.targets}`;
 if(state.saved)return <section role="status" aria-label="Repack hold saved" className="rounded-xl border border-emerald-600 p-5"><h2 className="text-xl font-semibold text-emerald-300">Work hold recorded</h2>
  <p className="mt-3">All {state.saved.full_batch_packages_held} source packages were held at staging. No packages were deducted and no outputs were created.</p>
  <p className="mt-3 text-sm">This is a historical save, not continuing permission to handle goods. Open the current job and check its status and safety before handling. The hold does not automatically expire.</p>
  <a href={`${queue}&work=${state.saved.work_id}`} className="mt-3 inline-block min-h-11 py-3 text-cyan-300 underline">Open current repack job</a></section>;
 const set=(key:string,value:string|boolean)=>setValues(old=>({...old,[key]:value}));
 return <form aria-label="Review repack hold" method="post" className="grid gap-5" onSubmit={event=>{
  event.preventDefault();setError('');if(!review){const data=new FormData(event.currentTarget);if(!parseStageForm(data)){setError('Enter the work reference and notes, and explicitly confirm all three checks. Do not open goods.');return;}data.set('reviewed','yes');original.current=data;setReview(true);return;}
  startTransition(()=>action());
 }}>
  {Object.entries({ownerTenantId:s.owner,custodianProviderId:s.custodian??'',locationId:s.location,batchId:s.batch,packageCount:String(s.packages),targetSize:String(s.target),targetCount:String(s.targets),requestId:snapshot.request,plan:JSON.stringify(p)}).map(([name,value])=><input key={name} type="hidden" name={name} value={value}/>)}
  <p className="text-amber-200">Do not open or repack goods until a protective hold is saved and the current job is checked. A preview alone does not protect stock.</p>
  <fieldset hidden={review} disabled={!ready||pending||review||state.uncertain||state.stale} className="grid min-w-0 gap-4"><legend className="mb-3 text-lg font-semibold">Prepare the work hold</legend>
   <label className="grid gap-1 text-sm">Unique work document reference<input name="operationReference" required maxLength={120} className={field} value={String(values.operationReference)} onChange={e=>set('operationReference',e.target.value)}/></label>
   <label className="grid gap-1 text-sm">Work notes<textarea name="notes" required maxLength={2000} className={field+' min-h-24 py-2'} value={String(values.notes)} onChange={e=>set('notes',e.target.value)}/></label>
   {([['identityChecked','I checked the product, SKU, supplier lot and physical source'],['physicalWorkNotStarted','No physical repacking has started; every source package is unopened and unchanged'],['wholeBatchAcknowledged',`I understand all ${p.source.source_quantity_available} original source packages will be held, including ${p.remaining_source_packages} not selected for conversion`]] as const).map(([key,label])=><label key={key} className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name={key} value="yes" checked={values[key]===true} onChange={e=>set(key,e.target.checked)} className="mt-1 h-5 w-5 shrink-0"/>{label}</label>)}
  </fieldset>
  {review?<section aria-label="Work hold confirmation" className="rounded-xl border border-cyan-700 bg-slate-950 p-5"><h2 className="text-xl font-semibold">Confirm protective hold</h2>
   <p className="mt-3">Hold all {p.source.source_quantity_available} packages. Select {p.source.package_count} × {packLabel(p.source.units_per_pack)} for this saved plan.</p><ul className="mt-3 list-inside list-disc">{p.outputs.map(o=><li key={o.variant_id}>{o.package_count} × {packLabel(o.units_per_pack)} · {o.sku}</li>)}</ul>
   <p className="mt-3 text-sm">{p.remaining_source_packages} original packages are not being converted but remain held until counted completion or untouched cancellation. No stock deduction, quality release, pricing, publication or payment occurs now.</p>
   <p className="mt-3 whitespace-pre-wrap break-words text-sm">Reference: {String(values.operationReference).trim().toUpperCase()}<br/>{String(values.notes).trim()}</p>
  </section>:null}
  {error||state.error?<p role="alert" className="rounded-lg border border-amber-500 p-4 text-sm text-amber-200">{error||state.error}</p>:null}
  <div className="flex flex-wrap gap-3"><button type="submit" disabled={!ready||pending||state.stale} className="min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50">{pending?'Saving…':state.uncertain?'Retry same hold':review?'Confirm work hold':'Review work hold'}</button>
   {review&&!state.uncertain&&!state.stale?<button type="button" disabled={pending} className="min-h-11 rounded-lg border border-slate-600 px-4" onClick={()=>{original.current=null;setReview(false);}}>Edit hold review</button>:null}</div>
  {state.stale?<a href={preview} className="min-h-11 py-3 text-cyan-300 underline">Reload source and plan</a>:state.uncertain?<p className="text-sm">Original plan, evidence and retry key remain locked. <a href={queue} target="_blank" rel="noopener noreferrer" className="text-cyan-300 underline">Read existing work in another tab</a>. Do not create another hold or start physical work.</p>:null}
 </form>;
}
