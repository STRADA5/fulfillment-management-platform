'use client';
import {startTransition,useEffect,useRef,useState} from 'react';
import {confirmBuyerAccountSetupAction} from '@/app/(fulfillment)/fulfillment/buyers/setup/actions';
import {prepareBuyerSetupIntentAction,abandonBuyerSetupIntentAction} from '@/app/(fulfillment)/fulfillment/buyers/setup/intent-actions';
import {BuyerSetupContextSchema,retainBuyerSetupUncertainty,type BuyerSetupContext,type BuyerSetupResult,type BuyerSetupState} from '@/lib/customer-portal/account-setup-contracts';
import {buyerSetupIntentForm,reviewBuyerSetupEntry,parseSetupAbandonForm,retainSetupIntentUncertainty,setupIntentUrl,type BuyerSetupIntent,type SetupIntentState} from '@/lib/customer-portal/setup-intent-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
import {availableBuyerPricePlans,buyerPricePlanLabel} from '@/lib/customer-portal/buyer-price-plans';
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-100';
const button='min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50';
const link='inline-block min-h-11 py-3 text-cyan-300 underline';
type Frozen=NonNullable<ReturnType<typeof reviewBuyerSetupEntry>>;
function Details({value}:{value:Frozen}){const i=value.input,c=value.context;return <section aria-label="Frozen buyer setup review" className="grid min-w-0 gap-3 break-words rounded-xl border border-slate-600 bg-slate-950 p-4 text-sm">
 <h2 className="text-xl font-semibold">{i.name}</h2><p className="break-all">Account email: {i.email}</p><p>{i.line1}{i.line2?`, ${i.line2}`:''}<br/>{i.city}, {i.region} {i.postal_code} · US</p>
 <p>Shipping ${(i.shipping_cents/100).toFixed(2)} USD · tax {(i.tax_basis_points/100).toFixed(2)}%<br/>Account pricing: {buyerPricePlanLabel(i.pricing_tier)}</p>
 <p>Approved business pricing: {c.pricing.mode}<br/>Approval reference: {c.pricing.reference}<br/>Source: {c.source.name} · {c.source.provider_id?'Warehouse custody':'Business-held location'}<br/>Review reference: {value.review.reference}</p>
 <p className="text-amber-200">Portal {c.portal.name} is {c.portal.enabled?'enabled':'disabled'} at this review. No customer login, membership, catalog price, stock reservation, payment or shipment is created by saving a draft.</p>
 <details><summary className="min-h-11 cursor-pointer py-3">Exact review identities</summary><p className="break-all">Business {c.owner_tenant_id}<br/>Source {c.source.id}<br/>Reviewer {c.reviewing_actor_id}<br/>Pricing generation {c.pricing.version}</p></details>
 </section>;}
export function BuyerAccountSetupSavedView({saved}:{saved:BuyerSetupResult}){const a=saved.after_image;return <section role="status" aria-label="Verified buyer account setup" className="grid min-w-0 gap-4 break-words rounded-xl border border-emerald-600 p-4 text-slate-100">
 <h2 className="text-xl font-semibold text-emerald-300">Buyer account creation recorded</h2><Details value={saved}/>
 <p>Stored account: {a.name}<br/>{a.address.line1}{a.address.line2?`, ${a.address.line2}`:''}<br/>{a.address.city}, {a.address.region} {a.address.postal_code} · {a.address.country}</p>
 <p className="text-sm text-amber-200">Historical saved evidence, not proof of current account eligibility. Customer access still needs separate approval. No membership, catalog prices, stock or payment changed; unpaid orders remain held.</p>
 <details className="text-sm"><summary className="min-h-11 cursor-pointer py-3">Immutable account-creation evidence</summary><p className="break-all">Account {saved.account_id}<br/>Operation {saved.request_id}<br/>Event {saved.setup_event_id}<br/>Audit {saved.audit_id}<br/>{saved.recorded_at}</p></details>
 <a className={link} href={setupIntentUrl(saved.owner_tenant_id,{request:saved.request_id})}>Read original account setup</a>
 </section>;}
export function BuyerAccountSetupForm({context:incoming,initialRequestId,initialIntent,unavailable}:{context:BuyerSetupContext|null;initialRequestId:string;initialIntent?:BuyerSetupIntent|null;unavailable:string}){
 const[context]=useState(()=>{const p=BuyerSetupContextSchema.safeParse(initialIntent?.context??incoming);return p.success?p.data:null;}),[request]=useState(initialRequestId);
 const[intent,setIntent]=useState(initialIntent??null),[frozen,setFrozen]=useState<Frozen|null>(initialIntent?{input:initialIntent.input,context:initialIntent.context,review:initialIntent.review}:null);
 const prepared=useRef<FormData|null>(initialIntent?buyerSetupIntentForm(initialIntent):null),busy=useRef(false),ready=useFormReady();
 const[attempted,setAttempted]=useState(!!initialIntent),[pending,setPending]=useState(false),[draft,setDraft]=useState<SetupIntentState>({}),[creation,setCreation]=useState<BuyerSetupState>({}),[abandon,setAbandon]=useState<SetupIntentState>({});
 const[error,setError]=useState(''),[reason,setReason]=useState(''),[abandonReviewed,setAbandonReviewed]=useState(false);
 useEffect(()=>{if(initialIntent?.terminal)setIntent(old=>old&&old.id===initialIntent.id&&old.request_id===initialIntent.request_id&&old.actor_user_id===initialIntent.actor_user_id&&
  old.owner_tenant_id===initialIntent.owner_tenant_id&&equalEvidence(old.input,initialIntent.input)&&equalEvidence(old.context,initialIntent.context)&&equalEvidence(old.review,initialIntent.review)?initialIntent:old);},[initialIntent]);
 if(creation.saved)return <BuyerAccountSetupSavedView saved={creation.saved}/>;
 if(intent?.terminal?.status==='saved')return <BuyerAccountSetupSavedView saved={intent.terminal.result}/>;
 if(intent?.terminal?.status==='abandoned')return <section role="status" className="grid min-w-0 gap-3 break-words rounded-xl border border-amber-500 p-4 text-amber-200"><h2 className="text-xl font-semibold">Original setup draft abandoned</h2><p>No account was created by this draft. Its original key cannot create one later.</p><p>Reason: {intent.terminal.reason}</p><p className="break-all">Operation {intent.request_id} · audit {intent.terminal.audit_id}</p><a className={link} href={setupIntentUrl(intent.owner_tenant_id)}>Choose another setup deliberately</a></section>;
 if(!context)return <p role="alert" className="rounded-xl border border-amber-500 p-4 text-amber-200">{unavailable}</p>;
 const c=context,recovery=setupIntentUrl(c.owner_tenant_id,{request}),locked=!!intent||attempted;
 const run=(kind:'prepare'|'create'|'abandon')=>{
  if(!ready||pending||busy.current||!prepared.current)return;if(kind==='create'&&(!intent||abandon.uncertain||creation.stale))return;
  busy.current=true;setPending(true);if(kind==='prepare')setAttempted(true);
  startTransition(async()=>{try{
   if(kind==='prepare'){const next=await prepareBuyerSetupIntentAction(draft,prepared.current!);setDraft(p=>retainSetupIntentUncertainty(p,next));if(next.lookup?.intent)setIntent(next.lookup.intent);}
   else if(kind==='create'){const next=await confirmBuyerAccountSetupAction(creation,prepared.current!);setCreation(p=>retainBuyerSetupUncertainty(p,next));}
   else{const f=new FormData();f.set('ownerTenantId',c.owner_tenant_id);f.set('requestId',request);f.set('reason',reason);f.set('reviewed','yes');const next=await abandonBuyerSetupIntentAction(abandon,f);setAbandon(p=>retainSetupIntentUncertainty(p,next));if(next.lookup?.intent)setIntent(next.lookup.intent);}
  }catch{const unknown={uncertain:true,error:'Connection interrupted. Keep the exact original draft and request key; check original evidence without creating a replacement.'};if(kind==='create')setCreation(unknown);else if(kind==='prepare')setDraft(unknown);else setAbandon(unknown);}
  finally{busy.current=false;setPending(false);}});
 };
 return <form method="post" aria-label="Review buyer account setup" className="grid min-w-0 gap-5" onSubmit={e=>{
  e.preventDefault();if(!ready||frozen||locked||pending||busy.current)return;
  const value=reviewBuyerSetupEntry(new FormData(e.currentTarget),c,request);if(!value){setError('Supply exact address and commercial terms, choose the approved pricing and check every review item.');return;}
  // Navigation metadata only: no email/address/review payload enters history.
  // A hard reload must look up this original key, never mint a replacement.
  try{window.history.replaceState(window.history.state,'',setupIntentUrl(c.owner_tenant_id,{request}));}catch{setError('Original-request navigation could not be retained. No draft or account was saved; keep this form open.');return;}
  prepared.current=buyerSetupIntentForm({owner_tenant_id:c.owner_tenant_id,request_id:request,...value});setFrozen(value);setError('');
 }}>
  {frozen?<Details value={frozen}/>:<section className="min-w-0 break-words rounded-xl border border-slate-600 bg-slate-950 p-4 text-sm"><p>Business: {c.owner.name} · source: {c.source.name}</p><p>Approved pricing mode: {c.pricing.mode}<br/>Approval reference: {c.pricing.reference}</p><p className="mt-3 text-amber-200">US shipping and USD only. Enter each approved term explicitly; selecting a tier does not supply missing product prices.</p></section>}
  {!initialIntent?<fieldset hidden={!!frozen} disabled={!ready||!!frozen||locked||pending} className="grid min-w-0 gap-4 sm:grid-cols-2"><legend className="mb-3 text-lg font-semibold">New buyer account</legend>
   {([['name','Account name',120],['email','Account email',254],['line1','Shipping street address',200],['line2','Address line 2 (optional)',200],['city','City',100],['region','US state (two letters)',2],['postalCode','ZIP code',20],['shipping','Approved shipping ($)',10],['taxPercent','Approved sales tax (%)',6]] as const).map(([name,label,max])=><label key={name} className="grid min-w-0 gap-1 text-sm">{label}<input name={name} required={name!=='line2'} maxLength={max} type={name==='email'?'email':'text'} inputMode={name==='shipping'||name==='taxPercent'?'decimal':undefined} pattern={name==='region'?'[A-Z]{2}':undefined} className={field}/></label>)}
   <div className="grid min-w-0 gap-1 text-sm"><label htmlFor="reviewed-setup-tier">Approved account pricing</label><select id="reviewed-setup-tier" name="pricingTier" required defaultValue="" className={field}><option value="">Choose explicitly</option>{availableBuyerPricePlans(c).map(plan=><option key={plan} value={plan}>{buyerPricePlanLabel(plan)}</option>)}</select>{c.internal_purchase?<p className="text-xs text-slate-300">{c.internal_purchase.name} uses its approved internal purchase cost. Its customer selling plans remain separate.</p>:null}</div>
   <label className="grid min-w-0 gap-1 text-sm sm:col-span-2">Setup review reference<input name="reference" required maxLength={120} className={field}/></label>
   {([['addressChecked','I checked the exact delivery address'],['termsChecked','I checked the approved shipping, tax and account pricing'],['sourceChecked','I checked the exact business and stock source']] as const).map(([name,label])=><label key={name} className="flex min-h-11 gap-3 text-sm sm:col-span-2"><input name={name} type="checkbox" value="yes" required className="mt-1 h-5 w-5 shrink-0"/>{label}</label>)}
  </fieldset>:null}
  {frozen?<section aria-label="Account setup confirmation" className="rounded-xl border border-cyan-700 bg-slate-950 p-4"><h2 className="text-xl font-semibold">{creation.uncertain?'Account creation is unverified':intent?'Draft saved — account not created yet':draft.uncertain?'Draft save is unverified':'Review ready — nothing saved yet'}</h2><p className="mt-3 text-sm">{intent?'The original review is stored for recovery. Confirm separately to create this account only.':'Save this exact draft for recovery before any account creation. Saving a draft does not create an account.'}</p></section>:null}
  {error||draft.error||creation.error||abandon.error?<p role="alert" className="rounded-lg border border-amber-500 p-4 text-sm text-amber-200">{error||abandon.error||creation.error||draft.error}</p>:null}
  <div className="flex flex-wrap gap-3">{!frozen?<button key="review" type="submit" disabled={!ready||pending} className={button}>Review account setup</button>:!intent?<button key="save-draft" type="button" disabled={!ready||pending||draft.stale} className={button} onClick={()=>run('prepare')}>{pending?'Verifying…':draft.uncertain?'Retry original draft save':'Save reviewed draft for recovery'}</button>:<button key="create-account" type="button" disabled={!ready||pending||creation.stale||abandon.uncertain||abandonReviewed} className={button} onClick={()=>run('create')}>{pending?'Verifying…':creation.uncertain?'Retry original account creation':'Confirm account creation'}</button>}
   {frozen&&!attempted&&!intent?<button type="button" className="min-h-11 rounded-lg border border-slate-600 px-4 py-2" disabled={pending} onClick={()=>{setFrozen(null);prepared.current=null;setError('');}}>Edit before saving draft</button>:null}
  </div>
  {intent&&!creation.uncertain?<section className="grid gap-3 rounded-lg border border-slate-600 p-4"><h2 className="font-semibold">Abandon this saved draft instead</h2><p className="text-sm">This does not delete an account. A saved account cannot be abandoned. The server serializes abandonment with original-key creation.</p>
   <label className="grid gap-1 text-sm">Abandonment reason<input value={reason} onChange={e=>{if(!abandonReviewed&&!abandon.uncertain)setReason(e.target.value);}} disabled={pending||abandonReviewed||abandon.uncertain} maxLength={120} className={field}/></label>
   {!abandonReviewed?<button key="review-abandonment" type="button" disabled={!ready||pending||abandon.uncertain||!reason.trim()} className="min-h-11 rounded-lg border border-slate-600 px-4 py-2" onClick={()=>{const f=new FormData();f.set('ownerTenantId',c.owner_tenant_id);f.set('requestId',request);f.set('reason',reason);f.set('reviewed','yes');if(!parseSetupAbandonForm(f)){setError('Enter an exact abandonment reason without extra whitespace or control characters.');return;}setError('');setAbandonReviewed(true);}}>Review abandonment</button>:<><p className="text-amber-200">Confirm abandoning this original draft without creating an account?</p><button key="confirm-abandonment" type="button" disabled={!ready||pending} className={button} onClick={()=>run('abandon')}>{abandon.uncertain?'Retry original abandonment':'Confirm draft abandonment'}</button></>}
  </section>:null}
  {draft.stale&&!draft.uncertain&&!intent?<a href={setupIntentUrl(c.owner_tenant_id,{location:c.source.id})} className={link}>Read current context for a new review</a>:null}
  <details className="min-w-0 text-sm"><summary className="min-h-11 cursor-pointer py-3">Original setup request and recovery</summary><p className="break-all">Operation key: {request}</p><a className={link} href={recovery} target="_blank" rel="noopener noreferrer">Check original setup in another tab</a><br/><a className={link} href={setupIntentUrl(c.owner_tenant_id)} target="_blank" rel="noopener noreferrer">Find my saved setup drafts</a></details>
  {draft.uncertain||creation.uncertain||abandon.uncertain?<p className="text-sm text-amber-200">Keep the original review and key locked. Do not create a replacement. Missing evidence is not proof of failure. <a className={link} href={'/login?next='+encodeURIComponent(recovery)} target="_blank" rel="noopener noreferrer">Sign in to check original setup</a></p>:null}
 </form>;
}
