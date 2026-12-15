'use client';
import {startTransition,useActionState,useRef,useState} from 'react';
import {abandonPackingReviewAction} from '@/lib/fulfillment-inventory/packing-abandonment';
import {parsePackingAbandonForm,samePackingRegistration,verifiedPackingAbandonment,type PackingAbandonState} from '@/lib/fulfillment-inventory/packing-abandon-contracts';
import {PackingIntentSchema,type PackingIntent} from '@/lib/fulfillment-inventory/packing-intent-contracts';
import {packingReviewRecoveryUrl} from '@/lib/fulfillment-inventory/packing-review-recovery-contracts';
import {packLabel} from '@/lib/fulfillment-inventory/packs';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';

const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100';
const button='min-h-11 rounded-lg border border-amber-500 px-4 py-2 text-amber-200 disabled:opacity-50';
export function PackingAbandonForm({original:incoming}:{original:PackingIntent}){
 const [original]=useState(()=>{const p=PackingIntentSchema.safeParse(incoming);return p.success&&!p.data.terminal?p.data:null;});
 const [reason,setReason]=useState(''),[checked,setChecked]=useState(false),[noRelease,setNoRelease]=useState(false),[review,setReview]=useState(false),[error,setError]=useState('');
 const prepared=useRef<FormData|null>(null),busy=useRef(false);
 const [state,action,pending]=useActionState(async():Promise<PackingAbandonState>=>{
  const unknown={uncertain:true as const,error:'Abandonment outcome unverified. Keep this original review, reason and request unchanged. Retry only this abandonment or read original evidence; do not create a replacement scan.'};
  try{
   const form=prepared.current,q=parsePackingAbandonForm(form);
   if(!q||!form||!original||!samePackingRegistration(q.original,original))return unknown;
   const next=await abandonPackingReviewAction({},form),verified=verifiedPackingAbandonment(next.abandoned,q.original,q.reason);
   return verified?{abandoned:verified}:unknown;
  }catch{return unknown;}
  finally{busy.current=false;}
 },{});
 const ready=useFormReady();
 if(!original)return null;
 const path=packingReviewRecoveryUrl({client:original.owner_tenant_id,order:original.order_id,request:original.request_id,reviewer:original.actor_user_id});
 const line=original.snapshot.lines.find(l=>l.reservation_id===original.input.reservation_id)!;
 if(state.abandoned?.terminal?.status==='abandoned')return <section role="status" aria-label="Packing review abandoned" className="mt-5 rounded-xl border border-amber-500 p-5">
  <h3 className="text-xl font-semibold">Original review abandoned — not a packing confirmation</h3>
  <p className="mt-3 break-words">Recorded reason: {state.abandoned.terminal.reason}</p>
  <p className="mt-3 break-all text-sm">Original request {original.request_id}<br/>Abandonment audit {state.abandoned.terminal.audit_id}<br/><time dateTime={state.abandoned.terminal.created_at}>{state.abandoned.terminal.created_at}</time></p>
  <p className="mt-3 text-sm">This closes only this review. It does not cancel the customer order, release reservations, deduct inventory or determine what happened to the physical package. Do not use this as permission to scan a replacement.</p>
  <a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={path}>Read original review evidence</a>
 </section>;
 return <form method="post" aria-label="Abandon original packing review" className="mt-5 grid min-w-0 gap-4 rounded-xl border border-amber-500 p-5" onSubmit={event=>{
  event.preventDefault();if(!ready||review||pending||busy.current)return;
  const form=new FormData(event.currentTarget),q=parsePackingAbandonForm(form);if(!q||!samePackingRegistration(q.original,original)){setError('Keep the original review unchanged, enter a clean reason without surrounding spaces or line breaks and check both acknowledgements.');return;}
  prepared.current=form;setReason(q.reason);setError('');setReview(true);
 }}>
  <h3 className="text-xl font-semibold">Deliberately abandon this unused review</h3>
  <p className="text-sm text-amber-200">A packing confirmation may still be in flight. Saved packing cannot be abandoned. This action closes only the original registered review, not the customer order or its stock reservations.</p>
  <input type="hidden" name="originalReview" value={JSON.stringify(original)}/>
  <fieldset disabled={!ready||review||pending||state.uncertain} hidden={review} className="grid min-w-0 gap-4">
   <legend className="mb-3 text-lg">Reason and checks</legend>
   <label className="grid gap-1 text-sm">Abandonment reason<input className={field} name="reason" value={reason} onChange={e=>{setReason(e.target.value);setError('');}} maxLength={120} required autoComplete="off"/></label>
   <label className="flex min-h-11 items-start gap-3 text-sm"><input className="mt-1 h-5 w-5 shrink-0" type="checkbox" name="originalReviewed" value="yes" checked={checked} onChange={e=>setChecked(e.target.checked)}/>I checked this original SKU, pack, lot and request above</label>
   <label className="flex min-h-11 items-start gap-3 text-sm"><input className="mt-1 h-5 w-5 shrink-0" type="checkbox" name="notStockRelease" value="yes" checked={noRelease} onChange={e=>setNoRelease(e.target.checked)}/>I understand this does not cancel the order, release stock or verify the physical package</label>
  </fieldset>
  {review?<section aria-label="Review packing abandonment" className="rounded-lg border border-slate-600 bg-slate-950 p-4"><h4 className="text-lg font-semibold">Review abandonment — not yet verified</h4>
   <p className="mt-3 break-words">1 × {packLabel(line.units_per_pack)} · {line.sku}<br/>Lot {line.lot_number}<br/>Reason: {reason}</p>
   <p className="mt-3 break-all text-sm">Original request {original.request_id}</p><p className="mt-3 text-sm">Close this registered review only. No order cancellation or stock release.</p>
  </section>:null}
  {error||state.error?<p role="alert" className="text-sm text-amber-200">{error||state.error}</p>:null}
  <div className="flex flex-wrap gap-3">{!review?<button key="review" className={button} type="submit" disabled={!ready||pending}>Review abandonment</button>:<button key="confirm" className={button} type="button" disabled={!ready||pending} onClick={()=>{if(!ready||pending||busy.current||!prepared.current)return;busy.current=true;startTransition(()=>action());}}>{pending?'Verifying abandonment…':state.uncertain?'Retry same abandonment':'Confirm abandonment of original review'}</button>}
   {review&&!pending&&!state.uncertain?<button type="button" className="min-h-11 rounded-lg border border-slate-600 px-4 py-2" onClick={()=>{if(busy.current)return;prepared.current=null;setReview(false);setError('');}}>Edit abandonment review</button>:null}
  </div>
  {state.uncertain?<p className="text-sm text-amber-200">The original form and reason stay locked. <a href={path} target="_blank" rel="noopener noreferrer" className="inline-block min-h-11 py-3 text-cyan-300 underline">Read original review in another tab</a> Missing or unavailable evidence does not authorize a replacement.</p>:null}
 </form>;
}
