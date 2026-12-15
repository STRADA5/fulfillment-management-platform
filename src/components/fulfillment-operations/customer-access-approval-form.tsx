'use client';
import {buyerPricePlanLabel} from '@/lib/customer-portal/buyer-price-plans';
import {startTransition,useActionState,useRef,useState} from 'react';
import {confirmCustomerAccessAction} from '@/app/(fulfillment)/fulfillment/buyers/access/actions';
import {CustomerAccessReviewSchema,parseCustomerAccessForm,retainAccessUncertainty,accessApprovalUrl,type CustomerAccessReview,type CustomerAccessResult,type CustomerAccessState} from '@/lib/customer-portal/access-approval-contracts';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
const button='min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50';
const link='inline-block min-h-11 py-3 text-cyan-300 underline';
function ReviewDetails({snapshot:s,historical=false}:{snapshot:CustomerAccessReview;historical?:boolean}){
 const a=s.account;
 return <section aria-label={historical?'Historical customer approval review':'Frozen customer approval review'} className="grid min-w-0 gap-3 break-words rounded-xl border border-slate-600 bg-slate-950 p-4 text-sm">
  <h2 className="text-xl font-semibold">{s.requested_name}</h2><p className="break-all">Verified applicant email at review: {s.email}</p>
  <p>Buyer account: <strong>{a.name}</strong><br/>Account contact: {a.customer_email??'Not recorded'}<br/>Commercial version {a.commercial_version} · {a.pricing_tier?buyerPricePlanLabel(a.pricing_tier):'No account tier recorded'}</p>
  <p>Account delivery address: {a.address.line1}{a.address.line2?`, ${a.address.line2}`:''}<br/>{a.address.city}, {a.address.region} {a.address.postal_code} · {a.address.country}</p>
  <p>Stored shipping term: {(a.shipping_cents/100).toFixed(2)} {a.currency} · tax {(a.tax_basis_points/100).toFixed(2)}%<br/>Stock source: {a.fulfillment_location_id??'Not assigned — ordering may remain unavailable'}</p>
  <p className="text-amber-200">{historical?'At the saved review':'At this frozen review'}: portal {s.portal.name} was {s.portal.enabled?'enabled':'disabled'}. Approval links this login to this buyer account only. It does not enable a portal, publish prices, reserve stock, collect payment or permit shipment.</p>
  <details><summary className="min-h-11 cursor-pointer py-3">Exact review identities</summary><p className="break-all">Business {s.owner_tenant_id}<br/>Applicant {s.applicant_user_id}<br/>Access request {s.access_request_id}<br/>Account {a.id}<br/>Review generation {s.review_version}<br/>Reviewing staff {s.reviewing_actor_id}</p></details>
 </section>;
}
export function CustomerAccessSavedView({saved}:{saved:CustomerAccessResult}){
 return <section role="status" aria-label="Verified customer approval" className="grid min-w-0 gap-4 rounded-xl border border-emerald-600 p-4 text-slate-100">
  <h2 className="text-xl font-semibold text-emerald-300">Customer account access approval recorded</h2>
  <ReviewDetails snapshot={saved.snapshot} historical/>
  <p className="text-sm text-amber-200">Historical saved evidence, not proof of current membership or permission to order or ship. Later revocation stays effective. No staff access, inventory, pricing or payment was changed. Unpaid orders remain on payment review.</p>
  <p className="break-words text-sm">Review reference: {saved.review.reference}</p>
  <details className="text-sm"><summary className="min-h-11 cursor-pointer py-3">Immutable approval evidence</summary><p className="break-all">Operation {saved.request_id}<br/>Event {saved.approval_event_id}<br/>Audit {saved.audit_id}<br/>Actor {saved.actor_user_id}<br/>{saved.recorded_at}<br/>Generation {saved.review_version_before} → {saved.review_version_after}</p></details>
  <a className={link} href={accessApprovalUrl(saved.owner_tenant_id,saved.access_request_id,saved.request_id)}>Read this saved approval</a>
 </section>;
}
export function CustomerAccessApprovalForm({snapshot:incoming,initialRequestId,unavailable}:{snapshot:CustomerAccessReview|null;initialRequestId:string;unavailable:string}){
 const [snapshot]=useState(()=>{const p=CustomerAccessReviewSchema.safeParse(incoming);return p.success?p.data:null;}),[request]=useState(initialRequestId);
 const [reference,setReference]=useState(''),[checks,setChecks]=useState({identityChecked:false,accountChecked:false,scopeChecked:false}),[review,setReview]=useState(false),[error,setError]=useState('');
 const prepared=useRef<FormData|null>(null),busy=useRef(false),ready=useFormReady();
 const [state,dispatch,pending]=useActionState(async(previous:CustomerAccessState):Promise<CustomerAccessState>=>{
  try{if(!prepared.current)return{error:'Review this customer and account first.'};return retainAccessUncertainty(previous,await confirmCustomerAccessAction({},prepared.current));}
  catch{return{uncertain:true,error:'Connection interrupted. Keep the original approval review and request key; check saved evidence before any new approval.'};}
  finally{busy.current=false;}
 },{});
 if(!snapshot)return <p role="alert" className="rounded-xl border border-amber-500 p-4 text-amber-200">{unavailable}</p>;
 if(state.saved)return <CustomerAccessSavedView saved={state.saved}/>;
 const s=snapshot,recovery=accessApprovalUrl(s.owner_tenant_id,s.access_request_id,request);
 return <form method="post" aria-label="Review customer account access" className="grid min-w-0 gap-5" onSubmit={event=>{
  event.preventDefault();if(!ready||review||pending||busy.current||state.uncertain||state.stale)return;
  const form=new FormData(event.currentTarget);form.set('reviewed','yes');
  if(!parseCustomerAccessForm(form)){setError('Enter a review reference and check the applicant, exact account and buyer-only scope. Nothing is confirmed.');return;}
  prepared.current=form;setError('');setReview(true);
 }}>
  <input type="hidden" name="ownerTenantId" value={s.owner_tenant_id}/><input type="hidden" name="accessId" value={s.access_request_id}/><input type="hidden" name="accountId" value={s.account.id}/>
  <input type="hidden" name="requestId" value={request}/><input type="hidden" name="snapshot" value={JSON.stringify(s)}/>
  <ReviewDetails snapshot={s}/>
  <fieldset hidden={review} disabled={!ready||review||pending||state.uncertain||state.stale} className="grid min-w-0 gap-4"><legend className="mb-3 text-lg font-semibold">Check before approving</legend>
   <label className="grid gap-1 text-sm">Approval review reference<input name="reference" required maxLength={120} value={reference} onChange={e=>setReference(e.target.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-100"/></label>
   {([['identityChecked','I verified this applicant’s identity and email'],['accountChecked','I checked this exact buyer account and its delivery/commercial terms'],['scopeChecked','I approve buyer-account access only, not staff or warehouse access']] as const).map(([name,label])=><label key={name} className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name={name} value="yes" checked={checks[name]} onChange={e=>setChecks(v=>({...v,[name]:e.target.checked}))} className="mt-1 h-5 w-5 shrink-0"/>{label}</label>)}
  </fieldset>
  {review?<section aria-label="Confirm customer access review" className="rounded-xl border border-cyan-700 bg-slate-950 p-4"><h2 className="text-xl font-semibold">{state.uncertain?'Approval outcome unverified':'Review complete — not approved yet'}</h2><p className="mt-3 break-words text-sm">Reference: {reference}</p><p className="mt-3 text-sm">{state.uncertain?'The original approval may already be recorded. Keep its exact snapshot and key.':'Confirming links only this applicant to the displayed buyer account.'} No other account, staff access, inventory or payment changes.</p></section>:null}
  {error||state.error?<p role="alert" className="rounded-lg border border-amber-500 p-4 text-sm text-amber-200">{error||state.error}</p>:null}
  <div className="flex flex-wrap gap-3">{!review?<button key="review" type="submit" className={button} disabled={!ready||pending||state.uncertain||state.stale}>Review customer approval</button>:<button key="confirm" type="button" className={button} disabled={!ready||pending||state.stale} onClick={()=>{if(!ready||pending||busy.current||state.stale||!prepared.current)return;busy.current=true;startTransition(()=>dispatch());}}>{pending?'Verifying…':state.uncertain?'Retry same approval':'Confirm buyer-account access'}</button>}
   {review&&!state.uncertain&&!state.stale?<button type="button" disabled={pending} className="min-h-11 rounded-lg border border-slate-600 px-4 py-2" onClick={()=>{prepared.current=null;setReview(false);setError('');}}>Edit review before approval</button>:null}
  </div>
  {state.stale&&!state.uncertain?<a className={link} href={accessApprovalUrl(s.owner_tenant_id,s.access_request_id,undefined,s.account.id)}>Reload current details for a fresh review</a>:null}
  <details className="min-w-0 text-sm"><summary className="min-h-11 cursor-pointer py-3">Original approval request and recovery</summary><p className="break-all">Keep this operation key: {request}</p><a className={link} href={recovery} target="_blank" rel="noopener noreferrer">Check original approval in another tab</a></details>
  {state.uncertain?<p className="text-sm text-amber-200">Do not reload or close this original review, edit its fields or create a replacement approval. A missing record does not prove failure. <a className={link} target="_blank" rel="noopener noreferrer" href={'/login?next='+encodeURIComponent(recovery)}>Sign in to check original evidence in another tab</a></p>:null}
 </form>;
}
