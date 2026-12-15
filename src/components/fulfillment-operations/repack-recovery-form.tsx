"use client";
import {startTransition,useActionState,useRef,useState} from "react";
import {previewRecoveryAction,saveRecoveryAction} from "@/app/(fulfillment)/fulfillment/repack-work/recovery-actions";
import {parseRecoveryForm,recoverySizes,type RecoveryState} from "@/lib/fulfillment-inventory/repack-recovery-contracts";
import {RepackWorkSchema,type RepackWork} from "@/lib/fulfillment-inventory/repack-work-contracts";
import {packLabel} from "@/lib/fulfillment-inventory/packs";
import {useFormReady} from "@/lib/fulfillment-inventory/use-form-ready";
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-100';
export function RepackRecoveryForm({work,initialRequestId}:{work:RepackWork;initialRequestId:string}) {
 const [snapshot]=useState(()=>{const parsed=RepackWorkSchema.safeParse(work);return parsed.success&&work.status==='staged'&&work.requires_reconciliation?parsed.data:null;});
 const [request]=useState(initialRequestId),[values,setValues]=useState<Record<string,string|boolean>>({inspectionReference:'',notes:''}),[editing,setEditing]=useState(true),[error,setError]=useState('');
 const prepared=useRef<FormData|null>(null),save=useRef<FormData|null>(null);
 const [state,action,pending]=useActionState(async(previous:RecoveryState,step:'preview'|'save'):Promise<RecoveryState>=>{
  if(!prepared.current)return {error:'Enter the complete recovery review first.'};
  if(step==='preview') {
   try{const next=await previewRecoveryAction({},prepared.current);if(next.preview)setEditing(false);return next;}
   catch{return {error:'The read-only preview failed. Keep all goods held; no recovery was confirmed.'};}
  }
  if(!save.current){if(!previous.preview)return {error:'Review the verified counts before confirming.'};const data=new FormData();prepared.current.forEach((value,key)=>data.append(key,value));data.set('preview',JSON.stringify(previous.preview));data.set('reviewed','yes');save.current=data;}
  try{const next=await saveRecoveryAction({},save.current);return {...next,preview:previous.preview,...(previous.uncertain&&!next.saved?{uncertain:true,stale:false}:{})};}
  catch{return {preview:previous.preview,uncertain:true,error:'Connection interrupted. Keep goods unavailable and retry only this same recovery.'};}
 },{});
 const ready=useFormReady();
 if(!snapshot)return <p role="alert" className="text-amber-200">No verified staged incident. Ordinary completion and untouched cancellation remain blocked for reported work.</p>;
 const current=`/fulfillment/repack-work?client=${snapshot.owner_tenant_id}&location=${snapshot.location_id}&work=${snapshot.work_id}`;
 if(state.saved)return <section role="status" aria-label="Recovery saved" className="rounded-xl border border-emerald-600 p-5"><h2 className="text-xl font-semibold text-emerald-300">Count recovery saved — goods remain unavailable</h2>
  <p className="mt-3">The whole original source was consumed once into traced outputs. The incident remains in history; its count-accounting task is reconciled.</p><ul className="mt-3 grid gap-2">{state.saved.conversion.outputs.map(o=><li key={o.batch_id}>{o.package_count} × {packLabel(o.units_per_pack)} · {o.sku} · {o.status_at_repack}, zero sellable packages</li>)}</ul>
  <p className="mt-3 text-sm">Source at recovery: {state.saved.source_batch_status_at_reconciliation}, quantity zero. These saved counts are historical, not current stock. No quality release, hold clearance, publication, payment or packing was performed.</p><a href={current} className="mt-3 inline-block min-h-11 py-3 text-cyan-300 underline">Refresh recovered job and history</a></section>;
 const set=(key:string,value:string|boolean)=>setValues(old=>({...old,[key]:value}));
 return <form method="post" aria-label="Review incident recovery" className="grid gap-5" onSubmit={event=>{
  event.preventDefault();setError('');if(editing){const data=new FormData(event.currentTarget);if(!parseRecoveryForm(data)){setError('Enter every pack count, including zero, and all required evidence/checks. Count the entire source; if contents are missing or extra, keep the incident held for separate disposition.');return;}prepared.current=data;save.current=null;startTransition(()=>action('preview'));return;}startTransition(()=>action('save'));
 }}>
  <input name="snapshot" type="hidden" value={JSON.stringify(snapshot)}/><input name="requestId" type="hidden" value={request}/>
  <p role="alert" className="rounded-lg border border-amber-500 p-4 text-sm text-amber-200">Ordinary completion and untouched cancellation are blocked. This recovery accounts for the whole held source, not just the original planned portion. It cannot approve loss, surplus or a safety release.</p>
  <p className="text-sm">Account for {snapshot.full_batch_packages_held_at_stage} original {packLabel(snapshot.plan_at_stage.source.units_per_pack)} packages: {snapshot.full_batch_packages_held_at_stage*snapshot.plan_at_stage.source.units_per_pack} total contents. Include unopened original packages and leftover singles. Do not combine lots or products.</p>
  <fieldset hidden={!editing} disabled={!ready||pending||!editing||state.uncertain||state.stale} className="grid min-w-0 gap-4"><legend className="mb-3 text-lg font-semibold">Count every package in this incident</legend>
   <div className="grid gap-4 sm:grid-cols-2">{recoverySizes.map(s=><label key={s} className="grid gap-1 text-sm">{packLabel(s)} packages counted<input className={field} required inputMode="numeric" pattern="(0|[1-9][0-9]{0,9})" name={`count${s}`} value={String(values[`count${s}`]??'')} onChange={e=>set(`count${s}`,e.target.value)}/></label>)}</div>
   <label className="grid gap-1 text-sm">Recovery inspection reference<input className={field} required maxLength={120} name="inspectionReference" value={String(values.inspectionReference)} onChange={e=>set('inspectionReference',e.target.value)}/></label>
   <label className="grid gap-1 text-sm">Recovery notes<textarea className={field+' min-h-24 py-2'} required maxLength={2000} name="notes" value={String(values.notes)} onChange={e=>set('notes',e.target.value)}/></label>
   {([['allContentsCounted','I counted all contents of the entire held source, including unopened packages'],['identityChecked','I verified the product and every pack SKU'],['lotIdentityChecked','I verified supplier lot, manufacture/expiry and the original source identity'],['restrictionsAcknowledged','I understand all outputs remain held, recalled or expired with zero sellable stock']] as const).map(([key,label])=><label key={key} className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" name={key} value="yes" checked={values[key]===true} onChange={e=>set(key,e.target.checked)}/>{label}</label>)}
  </fieldset>
  {!editing&&state.preview?<section aria-label="Incident recovery preview" className="rounded-xl border border-cyan-700 bg-slate-950 p-5"><h2 className="text-xl font-semibold">Review count recovery — not saved</h2><ul className="mt-3 grid gap-2">{state.preview.proposed_outputs.map(o=><li key={o.variant_id}>{o.package_count} × {packLabel(o.units_per_pack)} · {o.sku} · must stay {o.required_hold_status}, available zero</li>)}</ul>
   <p className="mt-3 text-sm">All {state.preview.counted_item_count} contents accounted for. Confirmation consumes the whole original source once and records unavailable output lots with the same dates and ownership. Independent restrictions remain; this does not release goods or authorize loss/surplus.</p><p className="mt-3 whitespace-pre-wrap break-words text-sm">Reference: {String(values.inspectionReference).trim()}<br/>{String(values.notes).trim()}</p></section>:null}
  {error||state.error?<p role="alert" className="rounded-lg border border-amber-500 p-4 text-sm text-amber-200">{error||state.error}</p>:null}
  <div className="flex flex-wrap gap-3"><button type="submit" disabled={!ready||pending||state.stale} className="min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50">{pending?'Checking…':state.uncertain?'Retry same recovery':editing?'Review recovery counts':'Confirm unavailable recovery'}</button>
   {!editing&&!state.uncertain&&!state.stale?<button type="button" className="min-h-11 rounded-lg border border-slate-600 px-4" disabled={pending} onClick={()=>{setEditing(true);prepared.current=null;save.current=null;}}>Edit recovery review</button>:null}</div>
  {state.stale?<a href={current} className="min-h-11 py-3 text-cyan-300 underline">Reload incident before reviewing again</a>:state.uncertain?<p className="text-sm">Original counts, evidence and retry key remain locked. <a href={current} target="_blank" rel="noopener noreferrer" className="text-cyan-300 underline">Read incident history in another tab</a>; do not create another recovery or release goods.</p>:null}
 </form>;
}
