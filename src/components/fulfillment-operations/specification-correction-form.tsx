'use client';
import {startTransition,useActionState,useRef,useState} from 'react';
import {z} from 'zod';
import {useRouter} from 'next/navigation';
import {correctDraftSpecificationAction,inspectDraftSpecificationCorrectionAction} from '@/app/(fulfillment)/fulfillment/products/specification/actions';
import {DraftSpecificationSnapshotSchema,SpecificationCorrectionResultSchema,parseSpecificationCorrectionForm,retainSpecificationCorrectionUncertainty,specificationCorrectionUrl,type DraftSpecificationSnapshot,type SpecificationCorrectionResult,type SpecificationCorrectionState} from '@/lib/fulfillment-inventory/specification-correction-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100';
const button='min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50';
const same=(a:string,b:string)=>a.toLowerCase()===b.toLowerCase();
const formText=(s:string)=>s.replaceAll('\r\n','\n');
export function correctionMatchesReview(saved:SpecificationCorrectionResult,input:NonNullable<ReturnType<typeof parseSpecificationCorrectionForm>>){
 // Browser multipart encodes textarea line endings as CRLF. Server authority
 // still compares exact received text; this UI comparison permits only that
 // platform transport difference, never trimming/truncating words or spaces.
 return same(saved.owner_tenant_id,input.owner)&&same(saved.product_id,input.product)&&same(saved.actor_user_id,input.actor)&&same(saved.request_id,input.request)&&
  equalEvidence(saved.before_snapshot,input.snapshot)&&saved.specification.source_reference===input.specification.source_reference&&formText(saved.specification.text)===formText(input.specification.text)&&
  saved.review.reference===input.review.reference&&formText(saved.review.reason)===formText(input.review.reason);
}
function Source({title,specification}:{title:string;specification:DraftSpecificationSnapshot['specification']}){
 return <section aria-label={title} className="min-w-0 rounded-lg border border-slate-600 bg-slate-950 p-4"><h3 className="font-semibold">{title}</h3>{specification?<><p className="mt-2 whitespace-pre-wrap break-words text-sm">{specification.text}</p>{specification.source_reference?<p className="mt-2 break-words text-xs text-slate-300">Staff-only source reference: {specification.source_reference}</p>:null}</>:<p className="mt-2 text-sm text-slate-300">No initial full specification was recorded. None is invented.</p>}</section>;
}
export function SpecificationCorrectionSaved({saved}:{saved:SpecificationCorrectionResult}){
 return <section role="status" aria-label="Verified specification correction" className="grid min-w-0 gap-4 rounded-xl border border-emerald-600 bg-slate-900 p-5">
  <h2 className="text-xl font-semibold text-emerald-200">Draft correction saved — version {saved.revision_number}</h2><p className="break-words">{saved.before_snapshot.name} · {saved.before_snapshot.family_code}</p>
  <Source title={`Source before correction — version ${saved.before_snapshot.version}`} specification={saved.before_snapshot.specification}/><Source title="Saved corrected specification" specification={saved.specification}/>
  <p className="whitespace-pre-wrap break-words text-sm">Reference: {saved.review.reference}<br/>Reason: {saved.review.reason}</p><p className="break-all text-xs text-slate-300">Operator {saved.actor_user_id}<br/>Request {saved.request_id}<br/>Revision {saved.revision_id}<br/>Recorded {saved.recorded_at}</p>
  <p className="text-sm text-amber-100">Historical correction proof, not a statement of the current source or permission to sell. The original source remains unchanged. No SKU, price, stock, quality, ownership or payment changed; fresh full catalog review is still required.</p>
  <a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={specificationCorrectionUrl(saved.owner_tenant_id,saved.product_id,saved.request_id)}>Read original correction</a>
  <a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={`/fulfillment/products?client=${saved.owner_tenant_id}`}>Read current products and original source</a>
  <a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={`/fulfillment/products/publication?client=${saved.owner_tenant_id}&product=${saved.product_id}`}>Review current catalog readiness</a>
 </section>;
}
export function SpecificationCorrectionForm({owner,product,actor,snapshot:incoming,initialRequestId,unavailable}:{owner:string;product:string;actor:string;snapshot:DraftSpecificationSnapshot|null;initialRequestId:string;unavailable:string}){
 const [snapshot]=useState(()=>{const p=DraftSpecificationSnapshotSchema.safeParse(incoming);return p.success&&same(p.data.owner_tenant_id,owner)&&same(p.data.product_id,product)&&z.uuid().safeParse(actor).success?p.data:null;}),[request]=useState(initialRequestId);
 const [text,setText]=useState(''),[source,setSource]=useState(''),[reference,setReference]=useState(''),[reason,setReason]=useState(''),[identity,setIdentity]=useState(false),[complete,setComplete]=useState(false),[review,setReview]=useState(false),[error,setError]=useState('');
 const prepared=useRef<FormData|null>(null),input=useRef<NonNullable<ReturnType<typeof parseSpecificationCorrectionForm>>|null>(null),busy=useRef(false),mode=useRef<'save'|'read'>('save');
 const [state,dispatch,pending]=useActionState(async(previous:SpecificationCorrectionState):Promise<SpecificationCorrectionState>=>{
  try{if(!prepared.current||!input.current)return {error:'Review the complete correction first.'};
   let next:SpecificationCorrectionState;
   if(mode.current==='save')next=await correctDraftSpecificationAction({},prepared.current);
   else{const f=new FormData();for(const[k,v]of Object.entries({ownerTenantId:owner,productId:product,actorId:actor,requestId:request}))f.set(k,v);next=await inspectDraftSpecificationCorrectionAction({},f);}
   if(!next||(!next.saved&&!next.error&&!next.uncertain&&!next.stale))throw Error('Unverifiable response');
   if(next.saved){const p=SpecificationCorrectionResultSchema.safeParse(next.saved);if(!p.success||!correctionMatchesReview(p.data,input.current))throw Error('Mismatched original evidence');next={saved:p.data};}
   return retainSpecificationCorrectionUncertainty(previous,next);
  }catch{return {uncertain:true,error:'The original correction outcome is unverified. Keep its full text, version and key; do not create a replacement.'};}
  finally{busy.current=false;}
 },{});
 const ready=useFormReady(),router=useRouter();
 if(state.saved)return <SpecificationCorrectionSaved saved={state.saved}/>;
 if(!snapshot||!z.uuid().safeParse(request).success)return <p role="alert" className="rounded-xl border border-amber-500 p-4 text-amber-100">{unavailable}</p>;
 const run=(operation:'save'|'read')=>{if(!ready||pending||busy.current)return;busy.current=true;mode.current=operation;startTransition(()=>dispatch());};
 return <form method="post" aria-label="Correct unpublished specification" className="grid min-w-0 gap-4" onSubmit={event=>{
  event.preventDefault();if(!ready||review||pending||busy.current||state.uncertain||state.stale)return;setError('');const f=new FormData(event.currentTarget);f.set('reviewed','yes');const p=parseSpecificationCorrectionForm(f);
  if(!p){setError('Enter the complete changed specification, source review reference and reason, then check both attestations. No correction was sent.');return;}prepared.current=f;input.current=p;setReview(true);
 }}>
  <input type="hidden" name="ownerTenantId" value={owner}/><input type="hidden" name="productId" value={product}/><input type="hidden" name="actorId" value={actor}/><input type="hidden" name="requestId" value={request}/><input type="hidden" name="snapshot" value={JSON.stringify(snapshot)}/>
  <p className="break-words font-semibold">{snapshot.name} · {snapshot.family_code}</p><Source title={`Source at original review — version ${snapshot.version}`} specification={snapshot.specification}/>
  <p className="text-sm text-amber-100">This fixes documentation for the same physical goods only. Different strength, formulation or package contents need a separately reviewed identity/SKU. Original source/history stays unchanged; this does not approve sale, prices or stock.</p>
  <fieldset hidden={review} disabled={!ready||pending||review||state.uncertain||state.stale} className="grid min-w-0 gap-3"><legend className="mb-3 font-semibold">Enter a complete replacement, not only the changed words</legend>
   <label htmlFor="correction-text" className="text-sm">Complete corrected specification</label><textarea id="correction-text" name="specificationText" required minLength={2} maxLength={4000} value={text} onChange={e=>setText(e.target.value)} className={field+' min-h-40 py-3'}/>
   <label htmlFor="correction-source" className="text-sm">Corrected source reference (optional)</label><input id="correction-source" name="specificationReference" maxLength={160} value={source} onChange={e=>setSource(e.target.value)} className={field}/>
   <label htmlFor="correction-reference" className="text-sm">Correction review reference</label><input id="correction-reference" name="reference" required maxLength={120} value={reference} onChange={e=>setReference(e.target.value)} className={field}/>
   <label htmlFor="correction-reason" className="text-sm">Reason for correction</label><textarea id="correction-reason" name="reason" required maxLength={2000} value={reason} onChange={e=>setReason(e.target.value)} className={field+' min-h-24 py-3'}/>
   <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name="identityUnchanged" value="yes" checked={identity} onChange={e=>setIdentity(e.target.checked)} className="mt-1 h-5 w-5 shrink-0"/>The actual product, strength, formulation and physical pack identity are unchanged</label>
   <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name="completeChecked" value="yes" checked={complete} onChange={e=>setComplete(e.target.checked)} className="mt-1 h-5 w-5 shrink-0"/>I checked the complete replacement text and private source reference</label>
  </fieldset>
  {review&&input.current?<section aria-label="Review specification correction" className="grid min-w-0 gap-4 rounded-xl border border-cyan-700 bg-slate-900 p-4"><h2 className="text-xl font-semibold">Review correction — not saved</h2><Source title="Proposed complete corrected source" specification={input.current.specification}/><p className="whitespace-pre-wrap break-words text-sm">Reference: {input.current.review.reference}<br/>Reason: {input.current.review.reason}</p><p className="text-sm text-amber-100">Confirmation appends version {snapshot.version+1}. It does not rewrite the original, publish the product or change inventory.</p></section>:null}
  {error||state.error?<p role="alert" className="rounded-lg border border-amber-500 p-4 text-sm text-amber-100">{error||state.error}</p>:null}
  <div className="flex flex-wrap gap-3">{!review?<button key="review" type="submit" disabled={!ready||pending||state.uncertain||state.stale} className={button}>Review correction</button>:<button key="confirm" type="button" disabled={!ready||pending||state.stale} className={button} onClick={()=>run('save')}>{pending?'Verifying…':state.uncertain?'Retry same correction':'Confirm correction'}</button>}
   {review&&!state.uncertain&&!state.stale?<button type="button" disabled={pending} onClick={()=>{setReview(false);prepared.current=null;input.current=null;setError('');}} className="min-h-11 rounded-lg border border-slate-600 px-4 py-2">Edit correction review</button>:null}
   {review?<button type="button" disabled={!ready||pending} onClick={()=>run('read')} className="min-h-11 rounded-lg border border-slate-600 px-4 py-2">Check original correction</button>:null}
  </div>
  {state.uncertain?<p className="text-sm text-amber-100">The full original review and key stay locked, even after denial or an unavailable refresh. Missing history is not proof of failure. Do not create a replacement.</p>:null}
  {state.stale&&!state.uncertain?<a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={specificationCorrectionUrl(owner,product)}>Reload current draft before a new review</a>:null}
  <p className="break-all text-xs text-slate-300">Original correction request {request}</p><a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={specificationCorrectionUrl(owner,product,request)} target="_blank" rel="noopener noreferrer">Read original correction in another tab</a>
  <button type="button" disabled={!ready||pending} onClick={()=>{if(!busy.current)router.refresh();}} className="min-h-11 rounded-lg border border-slate-600 px-4 py-2">Refresh current view</button>
  {incoming===null?<p className="text-sm text-amber-100">The fresh draft read is unavailable. This original review has not been replaced.</p>:null}
 </form>;
}
