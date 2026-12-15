'use client';
import {startTransition,useActionState,useRef,useState} from 'react';
import {confirmRegisteredPackingAction} from '@/lib/fulfillment-inventory/packing-registered-confirmation';
import {parseRegisteredPackingQuery,registeredPackingMatchesScope,parseRegisteredPackingConfirmationForm,verifiedRegisteredPackingTerminal,type RegisteredPackingQuery,type RegisteredPackingConfirmationState} from '@/lib/fulfillment-inventory/packing-registered-confirmation-contracts';
import {samePackingRegistration} from '@/lib/fulfillment-inventory/packing-abandon-contracts';
import {packingReviewRecoveryUrl} from '@/lib/fulfillment-inventory/packing-review-recovery-contracts';
import {packingEvidenceUrl} from '@/lib/fulfillment-inventory/packing-evidence-contracts';
import {type PackingIntent} from '@/lib/fulfillment-inventory/packing-intent-contracts';
import {packLabel} from '@/lib/fulfillment-inventory/packs';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
import {packingKeyClosureUrl} from '@/lib/fulfillment-inventory/packing-key-closure-contracts';
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100';
const button='min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50';
export function RegisteredPackingForm({scope:incomingScope,original:incoming,unavailable}:{scope:RegisteredPackingQuery;original:PackingIntent|null;unavailable:boolean}){
 const [captured]=useState(()=>{const scope=parseRegisteredPackingQuery(incomingScope);return {scope,original:scope?registeredPackingMatchesScope(incoming,scope):null};});
 const original=captured.original,scope=captured.scope;
 const [sku,setSku]=useState(''),[reviewed,setReviewed]=useState(false),[identity,setIdentity]=useState(false),[lot,setLot]=useState(false),[review,setReview]=useState(false),[error,setError]=useState('');
 const prepared=useRef<FormData|null>(null),busy=useRef(false);
 const [state,action,pending]=useActionState(async():Promise<RegisteredPackingConfirmationState>=>{
  const unknown={uncertain:true as const,error:'Packing outcome unverified. The original review and request remain locked. Retry only this confirmation or read original evidence; do not count another scan.'};
  try{const form=prepared.current,q=parseRegisteredPackingConfirmationForm(form);
   if(!form||!q||!original||!samePackingRegistration(q.original,original))return unknown;
   const result=await confirmRegisteredPackingAction({},form),confirmed=verifiedRegisteredPackingTerminal(result.confirmed,original);
   return confirmed?{confirmed}:unknown;
  }catch{return unknown;}finally{busy.current=false;}
 },{});
 const ready=useFormReady();
 if(!scope)return <p role="alert" className="text-amber-200">Invalid original packing scope. No confirmation was sent.</p>;
 const path=packingReviewRecoveryUrl(scope),proof=(i:PackingIntent)=>i.terminal?.status==='saved'?packingEvidenceUrl({client:scope.client,order:scope.order,request:scope.request,event:i.terminal.packing_event_id}):path;
 if(!original||original.terminal)return <section aria-label="Original packing recovery" className="rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Original packing recovery</h2>
  <p className="mt-3">{unavailable?'Original evidence is unavailable under the current login or warehouse authority.':!original?'No registered original review is visible. It may still be in flight.':original.terminal?.status==='saved'?'Original packing recorded at last read. Open its immutable confirmation; no packing was submitted on reload.':'Original review abandoned. It cannot confirm packing or authorize a replacement.'}</p>
  <p className="mt-3 break-all text-sm">Original request {scope.request}</p><p className="mt-3 text-sm text-amber-200">Missing or unavailable evidence is not proof of failure. No new key, scan or stock release is offered.</p>
  <a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={original?proof(original):path}>{original?.terminal?.status==='saved'?'Read original packing confirmation':'Read original review evidence'}</a>
  {!original&&!unavailable?<a className="block min-h-11 py-3 text-cyan-300 underline" href={packingKeyClosureUrl(scope)}>Review closing original request key</a>:null}
 </section>;
 const line=original.snapshot.lines.find(l=>l.reservation_id===original.input.reservation_id)!;
 if(state.confirmed?.terminal?.status==='saved')return <section role="status" aria-label="Original packing confirmed" className="rounded-xl border border-cyan-700 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Original packing confirmed</h2>
  <p className="mt-3">1 × {packLabel(line.units_per_pack)} · {line.sku}<br/>Lot {line.lot_number}<br/>Saved count: {state.confirmed.terminal.result.packed_packages_after} of {state.confirmed.terminal.result.allocated_packages}</p>
  <p className="mt-3 break-all text-sm">Original request {original.request_id}<br/>Packing event {state.confirmed.terminal.packing_event_id}</p><p className="mt-3 text-sm">The saved confirmation and immutable event matched. Packing deducted no additional stock. This is not payment release, dispatch permission or proof of current lot safety.</p>
  <a href={proof(state.confirmed)} className="inline-block min-h-11 py-3 text-cyan-300 underline">Read original packing confirmation</a>
 </section>;
 return <form method="post" aria-label="Confirm original registered packing" className="grid min-w-0 gap-5 rounded-xl border border-slate-600 bg-slate-900 p-5" onSubmit={event=>{
  event.preventDefault();if(!ready||review||pending||busy.current)return;
  const form=new FormData(event.currentTarget),q=parseRegisteredPackingConfirmationForm(form);
  if(!q||!samePackingRegistration(q.original,original)){setError('Rescan the exact original SKU and check the original review, physical pack and lot.');return;}
  prepared.current=form;setError('');setReview(true);
 }}>
  <h2 className="text-xl font-semibold">Confirm the original one-package review</h2>
  <p className="break-words">1 × {packLabel(line.units_per_pack)} · {line.sku}<br/>Lot {line.lot_number}<br/>Supplier lot {line.supplier_lot_number}<br/>Expiry {line.expires_at}</p>
  <p className="text-sm text-slate-300">Historical review: {line.packed_packages} packed / {line.allocated_packages} allocated. Current release, safety, authority and counts are checked by the server; these old counters grant no permission.</p>
  <p className="break-all text-sm">Original request {original.request_id}<br/>Review audit {original.audit_id}</p>
  <input type="hidden" name="originalReview" value={JSON.stringify(original)}/>
  <fieldset hidden={review} disabled={!ready||review||pending||state.uncertain} className="grid min-w-0 gap-4"><legend className="mb-3 text-lg font-semibold">Rescan and check this physical package</legend>
   <label className="grid gap-1 text-sm">Rescan original SKU<input className={field} name="rawSku" value={sku} onChange={e=>{setSku(e.target.value);setReviewed(false);setIdentity(false);setLot(false);setError('');}} required autoComplete="off" spellCheck={false} maxLength={36}/></label>
   <label className="flex min-h-11 items-start gap-3 text-sm"><input className="mt-1 h-5 w-5 shrink-0" type="checkbox" name="originalReviewed" value="yes" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/>I checked the original SKU, pack, lot and request above</label>
   <label className="flex min-h-11 items-start gap-3 text-sm"><input className="mt-1 h-5 w-5 shrink-0" type="checkbox" name="identityChecked" value="yes" checked={identity} onChange={e=>setIdentity(e.target.checked)}/>I checked this physical product and pack size again</label>
   <label className="flex min-h-11 items-start gap-3 text-sm"><input className="mt-1 h-5 w-5 shrink-0" type="checkbox" name="lotChecked" value="yes" checked={lot} onChange={e=>setLot(e.target.checked)}/>I checked this package belongs to the original lot again</label>
  </fieldset>
  {review?<section aria-label="Original packing confirmation review" className="rounded-lg border border-cyan-700 bg-slate-950 p-4"><h3 className="text-lg font-semibold">{pending||state.uncertain?'Original confirmation — outcome unverified':'Review packing confirmation — not submitted'}</h3><p className="mt-3">Confirm exactly one {packLabel(line.units_per_pack)} · {line.sku}<br/>Lot {line.lot_number}</p><p className="mt-3 text-sm">The original input/key remain unchanged. This review is not proof of a saved package. Packing must not deduct reserved stock again.</p></section>:null}
  {error||state.error?<p role="alert" className="text-sm text-amber-200">{error||state.error}</p>:null}
  <div className="flex flex-wrap gap-3">{!review?<button key="review" type="submit" className={button} disabled={!ready||pending}>Review original packing</button>:<button key="confirm" type="button" className={button} disabled={!ready||pending} onClick={()=>{if(!ready||pending||busy.current||!prepared.current)return;busy.current=true;setError('');startTransition(()=>action());}}>{pending?'Verifying original packing…':state.uncertain?'Retry original packing confirmation':'Confirm original package'}</button>}
   {review&&!state.uncertain?<button type="button" disabled={pending} className="min-h-11 rounded-lg border border-slate-600 px-4 py-2" onClick={()=>{if(busy.current)return;prepared.current=null;setReview(false);setError('');}}>Edit local confirmation review</button>:null}
  </div>
  {state.uncertain?<p className="text-sm text-amber-200">The original scan, checks, payload and request stay locked. <a href={path} target="_blank" rel="noopener noreferrer" className="inline-block min-h-11 py-3 text-cyan-300 underline">Read original review in another tab</a> Closing this tab does not authorize a replacement scan.</p>:null}
 </form>;
}
