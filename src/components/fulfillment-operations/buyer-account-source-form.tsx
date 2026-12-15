'use client';
import {startTransition,useEffect,useRef,useState} from 'react';
import {confirmBuyerAccountSourceAction} from '@/app/(fulfillment)/fulfillment/buyers/source/actions';
import {prepareBuyerSourceIntentAction,abandonBuyerSourceIntentAction} from '@/app/(fulfillment)/fulfillment/buyers/source/intent-actions';
import {BuyerSourceContextSchema,retainBuyerSourceUncertainty,type BuyerSourceContext,type BuyerSourceResult,type BuyerSourceState} from '@/lib/customer-portal/account-source-contracts';
import {buyerSourceIntentForm,reviewBuyerSourceEntry,parseSourceAbandonForm,retainSourceIntentUncertainty,sourceIntentUrl,type BuyerSourceIntent,type SourceIntentState} from '@/lib/customer-portal/source-intent-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-100';
const button='min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50';
const link='inline-block min-h-11 py-3 text-cyan-300 underline';
type Frozen=NonNullable<ReturnType<typeof reviewBuyerSourceEntry>>;
function Details({value}:{value:Frozen}){const c=value.context,a=c.account,s=c.target_source;return <section aria-label="Frozen account source review" className="grid min-w-0 gap-3 break-words rounded-xl border border-slate-600 bg-slate-950 p-4 text-sm">
 <h2 className="text-xl font-semibold">{c.owner.name} · {a.name}</h2>
 <p>Account activity: {a.active?'Active':'Inactive — not reactivated by this change'}<br/>Currency: {a.currency}<br/>Shipping: {a.shipping_cents} cents · tax: {a.tax_basis_points} basis points<br/>Pricing tier: {a.pricing_tier??'No account tier'}</p>
 <div><h3 className="font-semibold">Current source at review</h3>{c.current_source?<p>{c.current_source.name} · {c.current_source.status}<br/>Provider: <span className="break-all">{c.current_source.provider_id??'Business-owned location'}</span></p>:<p>No source assigned at this review.</p>}</div>
 <div><h3 className="font-semibold">Proposed future-order source</h3><p>{s.name}<br/>Provider: <span className="break-all">{s.provider_id??'Business-owned location'}</span><br/>Operator: <span className="break-all">{s.operator_tenant_id??'Not provider-operated'}</span><br/>Relationship: <span className="break-all">{s.relationship_id??'Not an external-provider relationship'}</span></p></div>
 <p>Review reference: {value.review.reference}</p>
 <p className="text-amber-200">Saving a draft changes nothing. Confirmation changes this account's future source only. It does not move stock or existing reservations, reactivate the account, approve pricing, grant customer access, collect payment or release shipments. Source eligibility does not guarantee available stock or ordering entitlement.</p>
 <details><summary className="min-h-11 cursor-pointer py-3">Exact review identities</summary><p className="break-all">Business {c.owner_tenant_id}<br/>Account {a.id}<br/>Reviewer {c.reviewing_actor_id}<br/>Account generation {c.account_version} · commercial version {a.commercial_version}<br/>Current source {c.current_source?.id??'Unassigned'}<br/>Target {s.id}<br/>Target generations {JSON.stringify(s.versions)}</p></details>
 </section>;}
export function BuyerSourceSavedView({saved}:{saved:BuyerSourceResult}){return <section role="status" aria-label="Verified account source" className="grid min-w-0 gap-4 break-words rounded-xl border border-emerald-600 p-4 text-slate-100">
 <h2 className="text-xl font-semibold text-emerald-300">Account source change recorded</h2><Details value={saved}/>
 <p>Recorded account: {saved.after_image.name}<br/>Recorded source: <span className="break-all">{saved.after_image.fulfillment_location_id}</span><br/>Recorded activity: {saved.after_image.active?'Active':'Inactive'}</p>
 <p className="text-sm text-amber-200">Historical saved evidence, not proof of current source, stock or customer eligibility. Existing orders keep their original reservations. No membership, stock, pricing or payment changed; unpaid orders remain held.</p>
 <details className="text-sm"><summary className="min-h-11 cursor-pointer py-3">Immutable source change evidence</summary><p className="break-all">Operation {saved.request_id}<br/>Event {saved.source_event_id}<br/>Audit {saved.audit_id}<br/>Saved generation {saved.account_version_after}<br/>{saved.recorded_at}</p></details>
 <a className={link} href={sourceIntentUrl(saved.owner_tenant_id,saved.account_id,{request:saved.request_id})}>Read original source change</a>
 </section>;}
export function BuyerAccountSourceForm({context:incoming,initialRequestId,initialIntent,unavailable}:{context:BuyerSourceContext|null;initialRequestId:string;initialIntent?:BuyerSourceIntent|null;unavailable:string}){
 const[context]=useState(()=>{const p=BuyerSourceContextSchema.safeParse(initialIntent?.context??incoming);return p.success?p.data:null;}),[request]=useState(initialRequestId);
 const[intent,setIntent]=useState(initialIntent??null),[frozen,setFrozen]=useState<Frozen|null>(initialIntent?{input:initialIntent.input,context:initialIntent.context,review:initialIntent.review}:null);
 const prepared=useRef<FormData|null>(initialIntent?buyerSourceIntentForm(initialIntent):null),busy=useRef(false),ready=useFormReady();
 const[attempted,setAttempted]=useState(!!initialIntent),[pending,setPending]=useState(false),[draft,setDraft]=useState<SourceIntentState>({}),[change,setChange]=useState<BuyerSourceState>({}),[abandon,setAbandon]=useState<SourceIntentState>({});
 const[error,setError]=useState(''),[reason,setReason]=useState(''),[abandonReviewed,setAbandonReviewed]=useState(false);
 useEffect(()=>{if(initialIntent&&frozen&&context&&initialIntent.request_id===request&&initialIntent.owner_tenant_id===context.owner_tenant_id&&initialIntent.account_id===context.account.id&&initialIntent.actor_user_id===context.reviewing_actor_id&&
  equalEvidence(initialIntent.input,frozen.input)&&equalEvidence(initialIntent.context,frozen.context)&&equalEvidence(initialIntent.review,frozen.review))setIntent(old=>old?.terminal?old:initialIntent);},[initialIntent,frozen,context,request]);
 if(change.saved)return <BuyerSourceSavedView saved={change.saved}/>;
 if(intent?.terminal?.status==='saved')return <BuyerSourceSavedView saved={intent.terminal.result}/>;
 if(intent?.terminal?.status==='abandoned')return <section role="status" className="grid min-w-0 gap-3 break-words rounded-xl border border-amber-500 p-4 text-amber-200"><h2 className="text-xl font-semibold">Original source draft abandoned</h2><p>No account source was changed by this draft. Its original key cannot apply a change later.</p><p>Reason: {intent.terminal.reason}</p><p className="break-all">Operation {intent.request_id} · audit {intent.terminal.audit_id}</p><a className={link} href={sourceIntentUrl(intent.owner_tenant_id,intent.account_id)}>Choose another source review deliberately</a></section>;
 if(!context)return <p role="alert" className="rounded-xl border border-amber-500 p-4 text-amber-200">{unavailable}</p>;
 const c=context,recovery=sourceIntentUrl(c.owner_tenant_id,c.account.id,{request}),locked=!!intent||attempted;
 const run=(kind:'prepare'|'change'|'abandon')=>{
  if(!ready||pending||busy.current||!prepared.current)return;if(kind==='change'&&(!intent||abandon.uncertain||abandonReviewed||change.stale))return;
  if(kind==='abandon'&&(!intent||!abandonReviewed||change.uncertain))return;
  busy.current=true;setPending(true);if(kind==='prepare')setAttempted(true);
  startTransition(async()=>{try{
   if(kind==='prepare'){const next=await prepareBuyerSourceIntentAction(draft,prepared.current!);setDraft(p=>retainSourceIntentUncertainty(p,next));if(next.lookup?.intent)setIntent(next.lookup.intent);}
   else if(kind==='change'){const next=await confirmBuyerAccountSourceAction(change,prepared.current!);setChange(p=>retainBuyerSourceUncertainty(p,next));}
   else{const f=new FormData();f.set('ownerTenantId',c.owner_tenant_id);f.set('accountId',c.account.id);f.set('requestId',request);f.set('reason',reason);f.set('reviewed','yes');const next=await abandonBuyerSourceIntentAction(abandon,f);setAbandon(p=>retainSourceIntentUncertainty(p,next));if(next.lookup?.intent)setIntent(next.lookup.intent);}
  }catch{const unknown={uncertain:true,error:'Connection interrupted. Keep the exact original source review and key; read original evidence without creating a replacement change.'};if(kind==='change')setChange(unknown);else if(kind==='prepare')setDraft(unknown);else setAbandon(unknown);}
  finally{busy.current=false;setPending(false);}});
 };
 return <form method="post" aria-label="Review account source" className="grid min-w-0 gap-5" onSubmit={e=>{
  e.preventDefault();if(!ready||frozen||locked||pending||busy.current)return;
  const value=reviewBuyerSourceEntry(new FormData(e.currentTarget),c);if(!value){setError('Enter the review reference and check all three account, source and existing-order items. This must be a changed source.');return;}
  try{window.history.replaceState(window.history.state,'',recovery);}catch{setError('Original-request navigation could not be retained. No draft or source change was saved; keep this form open.');return;}
  prepared.current=buyerSourceIntentForm({owner_tenant_id:c.owner_tenant_id,request_id:request,...value});setFrozen(value);setError('');
 }}>
  {frozen?<Details value={frozen}/>:<Details value={{input:{account_id:c.account.id,fulfillment_location_id:c.target_source.id},context:c,review:{reference:'Not reviewed yet',account_checked:true,source_checked:true,existing_orders_checked:true}}}/>}
  {!initialIntent?<fieldset hidden={!!frozen} disabled={!ready||!!frozen||locked||pending} className="grid min-w-0 gap-4"><legend className="mb-3 text-lg font-semibold">Review this exact account and source</legend>
   <label className="grid min-w-0 gap-1 text-sm">Source review reference<input name="reference" required maxLength={120} className={field}/></label>
   {([['accountChecked','I checked the exact business, account and unchanged commercial terms'],['sourceChecked','I checked the proposed source and its owner/provider context'],['existingOrdersChecked','I understand existing orders and stock stay at their original locations']] as const).map(([name,label])=><label key={name} className="flex min-h-11 gap-3 text-sm"><input name={name} type="checkbox" value="yes" required className="mt-1 h-5 w-5 shrink-0"/>{label}</label>)}
  </fieldset>:null}
  {frozen?<section aria-label="Source change confirmation" className="rounded-xl border border-cyan-700 bg-slate-950 p-4"><h2 className="text-xl font-semibold">{change.uncertain?'Source change is unverified':intent?'Source draft saved — source not changed yet':draft.uncertain?'Source draft save is unverified':'Source review ready — nothing saved yet'}</h2><p className="mt-3 text-sm">{intent?'The exact original review is saved for recovery. Confirm separately to change only this account’s future source.':'Save the reviewed draft before confirming the source change. A draft does not change the source, stock or ordering eligibility.'}</p></section>:null}
  {error||draft.error||change.error||abandon.error?<p role="alert" className="rounded-lg border border-amber-500 p-4 text-sm text-amber-200">{error||abandon.error||change.error||draft.error}</p>:null}
  <div className="flex flex-wrap gap-3">{!frozen?<button key="review" type="submit" disabled={!ready||pending} className={button}>Review source change</button>:!intent?<button key="save-draft" type="button" disabled={!ready||pending||draft.stale} className={button} onClick={()=>run('prepare')}>{pending?'Verifying…':draft.uncertain?'Retry original source draft save':'Save reviewed source draft'}</button>:<button key="change" type="button" disabled={!ready||pending||change.stale||abandon.uncertain||abandonReviewed} className={button} onClick={()=>run('change')}>{pending?'Verifying…':change.uncertain?'Retry original source change':'Confirm source change'}</button>}
   {frozen&&!attempted&&!intent?<button type="button" className="min-h-11 rounded-lg border border-slate-600 px-4 py-2" disabled={pending} onClick={()=>{setFrozen(null);prepared.current=null;setError('');}}>Edit before saving source draft</button>:null}
  </div>
  {intent&&!change.uncertain?<section className="grid gap-3 rounded-lg border border-slate-600 p-4"><h2 className="font-semibold">Abandon this source draft instead</h2><p className="text-sm">This does not undo a saved source change. The server serializes abandonment with original-key confirmation.</p>
   <label className="grid gap-1 text-sm">Source abandonment reason<input value={reason} onChange={e=>{if(!abandonReviewed&&!abandon.uncertain)setReason(e.target.value);}} disabled={pending||abandonReviewed||abandon.uncertain} maxLength={120} className={field}/></label>
   {!abandonReviewed?<button key="review-abandonment" type="button" disabled={!ready||pending||abandon.uncertain||!reason.trim()} className="min-h-11 rounded-lg border border-slate-600 px-4 py-2" onClick={()=>{const f=new FormData();f.set('ownerTenantId',c.owner_tenant_id);f.set('accountId',c.account.id);f.set('requestId',request);f.set('reason',reason);f.set('reviewed','yes');if(!parseSourceAbandonForm(f)){setError('Enter an exact abandonment reason without extra whitespace or control characters.');return;}setError('');setAbandonReviewed(true);}}>Review source abandonment</button>:<><p className="text-amber-200">Confirm abandoning this original draft without changing account source?</p><button key="confirm-abandonment" type="button" disabled={!ready||pending} className={button} onClick={()=>run('abandon')}>{abandon.uncertain?'Retry original source abandonment':'Confirm source draft abandonment'}</button></>}
  </section>:null}
  {draft.stale&&!draft.uncertain&&!intent?<a href={sourceIntentUrl(c.owner_tenant_id,c.account.id)} className={link}>Read current context for a new source review</a>:null}
  <details className="min-w-0 text-sm"><summary className="min-h-11 cursor-pointer py-3">Original source request and recovery</summary><p className="break-all">Operation key: {request}</p><a className={link} href={recovery} target="_blank" rel="noopener noreferrer">Check original source request in another tab</a><br/><a className={link} href={sourceIntentUrl(c.owner_tenant_id,c.account.id)} target="_blank" rel="noopener noreferrer">Find my saved source drafts</a></details>
  {draft.uncertain||change.uncertain||abandon.uncertain?<p className="text-sm text-amber-200">Keep this original review and key locked. Missing evidence is not proof of failure. <a className={link} href={'/login?next='+encodeURIComponent(recovery)} target="_blank" rel="noopener noreferrer">Sign in to check the original source request</a></p>:null}
 </form>;
}
