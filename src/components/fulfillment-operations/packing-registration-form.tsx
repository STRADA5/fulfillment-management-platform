'use client';
import {startTransition,useActionState,useRef,useState} from 'react';
import {registerPackingReviewAction} from '@/lib/fulfillment-inventory/packing-registration-actions';
import {parsePackingRegistrationForm,parsePackingRegistrationQuery,pinPackingRegistrationLocation,registrationMatchesForm,type PackingRegistrationState} from '@/lib/fulfillment-inventory/packing-registration-contracts';
import {PackingVerificationSchema,type PackingVerification} from '@/lib/fulfillment-inventory/packing-confirmation';
import {PackingIntentSchema,type PackingIntent} from '@/lib/fulfillment-inventory/packing-intent-contracts';
import {packingReviewRecoveryUrl} from '@/lib/fulfillment-inventory/packing-review-recovery-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
import {packLabel} from '@/lib/fulfillment-inventory/packs';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
import {registeredPackingUrl} from '@/lib/fulfillment-inventory/packing-registered-confirmation-contracts';
import {packingKeyClosureUrl} from '@/lib/fulfillment-inventory/packing-key-closure-contracts';
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100';
const button='min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50';
export function PackingRegistrationForm({snapshot:incoming,client,order,reviewer,request,recovered,unavailable}:{snapshot:PackingVerification|null;client:string;order:string;reviewer:string;request:string;recovered:PackingIntent|null;unavailable:boolean}){
 const [original]=useState(()=>{const p=PackingVerificationSchema.safeParse(incoming);return {snapshot:p.success&&p.data.owner_tenant_id===client&&p.data.order_id===order?p.data:null,scope:{client,order,reviewer,request}};});
 const [selected,setSelected]=useState(''),[sku,setSku]=useState(''),[identity,setIdentity]=useState(false),[lot,setLot]=useState(false),[review,setReview]=useState(false),[error,setError]=useState('');
 const prepared=useRef<FormData|null>(null),busy=useRef(false),scope=original.scope,snapshot=original.snapshot;
 const [state,action,pending]=useActionState(async():Promise<PackingRegistrationState>=>{
  const unknown={uncertain:true as const,error:'Registration outcome unverified. Keep this original review and key unchanged; do not create a replacement scan.'};
  try{const f=prepared.current,q=parsePackingRegistrationForm(f);if(!q||!f||!equalEvidence(q.scope,scope)||!equalEvidence(q.parsed.snapshot,snapshot))return unknown;
   const result=await registerPackingReviewAction({},f),intent=registrationMatchesForm(result.intent,q);return intent?{intent}:unknown;
  }catch{return unknown;}finally{busy.current=false;}
 },{});
 const ready=useFormReady(),validScope=parsePackingRegistrationQuery(scope);
 if(!validScope||'start' in validScope)return <p role="alert" className="text-amber-200">Original scan scope is unavailable. No registration was sent.</p>;
 const path=packingReviewRecoveryUrl(scope),link=<a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={path}>Read original saved scan review</a>;
 if(!snapshot){
  const p=PackingIntentSchema.safeParse(recovered),i=p.success&&p.data.owner_tenant_id===client&&p.data.order_id===order&&p.data.actor_user_id===reviewer&&p.data.request_id===request?p.data:null;
  return <section aria-label="Original scan registration recovery" className="rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Original scan registration recovery</h2>
   <p className="mt-3">{unavailable?'Original registration is unavailable under the current login or warehouse authority.':i?i.terminal?.status==='saved'?'Original packing was recorded. Read its immutable evidence.':i.terminal?.status==='abandoned'?'Original review was abandoned. This did not release stock.':'Original review saved — prepared is not packed.':'No registered review is visible for this original request. It may still be in flight.'}</p>
   <p className="mt-3 break-all text-sm">Original request {request}</p><p className="mt-3 text-sm text-amber-200">No scan is submitted on reload. Missing history does not authorize a replacement key. Unsent typing is not stored.</p>{link}
   {!unavailable&&i&&!i.terminal?<a className="block min-h-11 py-3 text-cyan-300 underline" href={registeredPackingUrl(scope)}>Continue original packing review</a>:null}
   {!unavailable&&!i?<a className="block min-h-11 py-3 text-cyan-300 underline" href={packingKeyClosureUrl(scope)}>Review closing original request key</a>:null}
  </section>;
 }
 if(state.intent)return <section role="status" aria-label="Scan review registration verified" className="rounded-xl border border-cyan-700 bg-slate-900 p-5"><h2 className="text-xl font-semibold">{state.intent.terminal?.status==='saved'?'Original packing already recorded':state.intent.terminal?.status==='abandoned'?'Original review already abandoned':'Scan review saved — not packed'}</h2><p className="mt-3 break-all text-sm">Original request {scope.request}<br/>Review {state.intent.id}<br/>Review audit {state.intent.audit_id}</p><p className="mt-3 text-sm">Registration did not deduct inventory or confirm packing. Continue only this original review; do not use another key to repeat this package.</p>{link}{!state.intent.terminal?<a className="block min-h-11 py-3 text-cyan-300 underline" href={registeredPackingUrl(scope)}>Continue original packing review</a>:null}</section>;
 const line=snapshot.lines.find(l=>l.reservation_id===selected);
 return <form method="post" aria-label="Register recoverable scan review" className="grid min-w-0 gap-5 rounded-xl border border-slate-600 bg-slate-900 p-5" onSubmit={event=>{
  event.preventDefault();if(!ready||review||pending||busy.current)return;
  const f=new FormData(event.currentTarget),q=parsePackingRegistrationForm(f);
  if(!q||!equalEvidence(q.scope,scope)||!equalEvidence(q.parsed.snapshot,snapshot)){setError('Select the exact pack and lot, scan its SKU and check both physical confirmations.');return;}
  if(!pinPackingRegistrationLocation(scope,window)){setError('Could not preserve the original recovery URL. Nothing was submitted. Keep this review unchanged.');return;}
  prepared.current=f;setError('');setReview(true);
 }}>
  <h2 className="text-xl font-semibold">Prepare one recoverable scan review</h2>
  <p className="text-sm text-amber-200">Preparation only: saving this review does not pack a package, release stock or authorize dispatch. Do not start here to replace an uncertain existing scan.</p>
  {Object.entries({client:scope.client,order:scope.order,reviewer:scope.reviewer,requestId:scope.request,snapshot:JSON.stringify(snapshot)}).map(([name,value])=><input key={name} name={name} value={value} type="hidden"/>)}
  <fieldset hidden={review} disabled={!ready||review||pending||state.uncertain} className="grid min-w-0 gap-4"><legend className="mb-3 text-lg font-semibold">Scan and check one physical package</legend>
   <label className="grid gap-1 text-sm">Order reservation and lot<select className={field} name="reservationId" value={selected} required onChange={e=>{setSelected(e.target.value);setSku('');setIdentity(false);setLot(false);setError('');}}><option value="">Choose the exact pack and lot</option>{snapshot.lines.map(l=><option key={l.reservation_id} value={l.reservation_id} disabled={l.remaining_packages===0}>{l.sku} · {packLabel(l.units_per_pack)} · {l.lot_number} · {l.remaining_packages} remaining</option>)}</select></label>
   <label className="grid gap-1 text-sm">Scan SKU<input className={field} name="rawSku" value={sku} onChange={e=>{setSku(e.target.value);setIdentity(false);setLot(false);setError('');}} required autoComplete="off" spellCheck={false} maxLength={36}/></label>
   <label className="flex min-h-11 items-start gap-3 text-sm"><input className="mt-1 h-5 w-5 shrink-0" type="checkbox" name="identityChecked" value="yes" checked={identity} onChange={e=>setIdentity(e.target.checked)}/>I checked this physical product and pack size</label>
   <label className="flex min-h-11 items-start gap-3 text-sm"><input className="mt-1 h-5 w-5 shrink-0" type="checkbox" name="lotChecked" value="yes" checked={lot} onChange={e=>setLot(e.target.checked)}/>I checked this package belongs to the selected lot</label>
  </fieldset>
  {review&&line?<section aria-label="Scan registration review" className="rounded-lg border border-cyan-700 bg-slate-950 p-4"><h3 className="text-lg font-semibold">{pending||state.uncertain?'Original review — registration outcome unverified':'Local review — not saved yet'}</h3><p className="mt-3 break-words">1 × {packLabel(line.units_per_pack)} · {line.sku}<br/>Lot {line.lot_number} · Supplier lot {line.supplier_lot_number}<br/>Expiry {line.expires_at}</p><p className="mt-3 break-all text-sm">Original request {scope.request}</p><p className="mt-3 text-sm">The original recovery URL is now pinned. This local form is not proof of durability; read verified original evidence before relying on registration.</p></section>:null}
  {error||state.error?<p role="alert" className="text-sm text-amber-200">{error||state.error}</p>:null}
  <div className="flex flex-wrap gap-3">{!review?<button key="review" type="submit" className={button} disabled={!ready||pending}>Review scan registration</button>:<button key="save" type="button" className={button} disabled={!ready||pending} onClick={()=>{if(!ready||pending||busy.current||!prepared.current)return;if(!pinPackingRegistrationLocation(scope,window)){setError('Could not preserve the original recovery URL. No new request was sent.');return;}busy.current=true;setError('');startTransition(()=>action());}}>{pending?'Verifying registration…':state.uncertain?'Retry same scan registration':'Save scan review only'}</button>}
   {review&&!state.uncertain?<button type="button" disabled={pending} className="min-h-11 rounded-lg border border-slate-600 px-4 py-2" onClick={()=>{if(busy.current)return;prepared.current=null;setReview(false);setError('');}}>Edit local scan review</button>:null}
  </div>
  {state.uncertain?<p className="text-sm text-amber-200">The original payload, lot, checks and request remain locked. <a href={path} target="_blank" rel="noopener noreferrer" className="inline-block min-h-11 py-3 text-cyan-300 underline">Read original registration in another tab</a> No new scan or replacement key is offered. <a href={packingKeyClosureUrl(scope)} target="_blank" rel="noopener noreferrer" className="inline-block min-h-11 py-3 text-cyan-300 underline">Review closing original request key</a> Closure is refused if registration or packing already exists.</p>:null}
 </form>;
}
