'use client';
import {startTransition,useEffect,useRef,useState} from 'react';
import {confirmBuyerPortalSettingsAction} from '@/app/(fulfillment)/fulfillment/buyers/portal/actions';
import {prepareBuyerPortalIntentAction,abandonBuyerPortalIntentAction} from '@/app/(fulfillment)/fulfillment/buyers/portal/intent-actions';
import {BuyerPortalSettingsContextSchema,retainBuyerPortalSettingsUncertainty,type BuyerPortalSettingsContext,type BuyerPortalSettingsResult,type BuyerPortalSettingsState} from '@/lib/customer-portal/portal-settings-contracts';
import {buyerPortalIntentForm,reviewBuyerPortalEntry,parsePortalAbandonForm,retainPortalIntentUncertainty,portalIntentUrl,type BuyerPortalIntent,type PortalIntentState} from '@/lib/customer-portal/portal-intent-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-100';
const button='min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50';
const link='inline-block min-h-11 py-3 text-cyan-300 underline';
type Frozen=NonNullable<ReturnType<typeof reviewBuyerPortalEntry>>;
function Details({value}:{value:Frozen}){const i=value.input,c=value.context;return <section aria-label="Frozen portal settings review" className="grid min-w-0 gap-3 break-words rounded-xl border border-slate-600 bg-slate-950 p-4 text-sm">
 <h2 className="text-xl font-semibold">{c.owner.name}</h2>
 <div><h3 className="font-semibold">Current at review</h3>{c.portal?<p>{c.portal.name}<br/>Code: <span className="break-all">{c.portal.slug}</span><br/>{c.portal.enabled?'Enabled':'Disabled'}</p>:<p>No portal configured at this review.</p>}</div>
 <div><h3 className="font-semibold">Proposed settings</h3><p>{i.name}<br/>Code: <span className="break-all">{i.slug}</span><br/>{i.enabled?'Enabled':'Disabled'}</p></div>
 <p>Existing business pricing: {c.pricing?<>{c.pricing.mode}<br/>Approval reference: {c.pricing.reference}</>:'Not configured — enabling is unavailable.'}<br/>Review reference: {value.review.reference}</p>
 <p className="text-amber-200">Saving a draft changes no portal settings. Confirming this change does not approve customers, prices or stock, cancel orders, collect payment or release shipments. A code change can make an old ordering link unavailable.</p>
 <details><summary className="min-h-11 cursor-pointer py-3">Exact review identities</summary><p className="break-all">Business {c.owner_tenant_id}<br/>Reviewer {c.reviewing_actor_id}<br/>Portal generation {c.portal_version}<br/>Pricing generation {c.pricing_version}</p></details>
 </section>;}
export function BuyerPortalSettingsSavedView({saved}:{saved:BuyerPortalSettingsResult}){return <section role="status" aria-label="Verified portal settings" className="grid min-w-0 gap-4 break-words rounded-xl border border-emerald-600 p-4 text-slate-100">
 <h2 className="text-xl font-semibold text-emerald-300">Portal settings change recorded</h2><Details value={saved}/>
 <p>Stored portal: {saved.after_image.name}<br/>Code: <span className="break-all">{saved.after_image.slug}</span><br/>Recorded availability: {saved.after_image.enabled?'Enabled':'Disabled'}</p>
 <p className="text-sm text-amber-200">Historical saved evidence, not proof of current portal availability or customer eligibility. No account, membership, catalog price, stock or payment changed; unpaid orders remain held.</p>
 <details className="text-sm"><summary className="min-h-11 cursor-pointer py-3">Immutable portal change evidence</summary><p className="break-all">Operation {saved.request_id}<br/>Event {saved.settings_event_id}<br/>Audit {saved.audit_id}<br/>Saved generation {saved.portal_version_after}<br/>{saved.recorded_at}</p></details>
 <a className={link} href={portalIntentUrl(saved.owner_tenant_id,{request:saved.request_id})}>Read original portal change</a>
 </section>;}
export function BuyerPortalSettingsForm({context:incoming,initialRequestId,initialIntent,unavailable}:{context:BuyerPortalSettingsContext|null;initialRequestId:string;initialIntent?:BuyerPortalIntent|null;unavailable:string}){
 const[context]=useState(()=>{const p=BuyerPortalSettingsContextSchema.safeParse(initialIntent?.context??incoming);return p.success?p.data:null;}),[request]=useState(initialRequestId);
 const[intent,setIntent]=useState(initialIntent??null),[frozen,setFrozen]=useState<Frozen|null>(initialIntent?{input:initialIntent.input,context:initialIntent.context,review:initialIntent.review}:null);
 const prepared=useRef<FormData|null>(initialIntent?buyerPortalIntentForm(initialIntent):null),busy=useRef(false),ready=useFormReady();
 const[attempted,setAttempted]=useState(!!initialIntent),[pending,setPending]=useState(false),[draft,setDraft]=useState<PortalIntentState>({}),[change,setChange]=useState<BuyerPortalSettingsState>({}),[abandon,setAbandon]=useState<PortalIntentState>({});
 const[error,setError]=useState(''),[reason,setReason]=useState(''),[abandonReviewed,setAbandonReviewed]=useState(false);
 useEffect(()=>{if(initialIntent&&frozen&&context&&initialIntent.request_id===request&&initialIntent.owner_tenant_id===context.owner_tenant_id&&initialIntent.actor_user_id===context.reviewing_actor_id&&
  equalEvidence(initialIntent.input,frozen.input)&&equalEvidence(initialIntent.context,frozen.context)&&equalEvidence(initialIntent.review,frozen.review))setIntent(old=>old?.terminal?old:initialIntent);},[initialIntent,frozen,context,request]);
 if(change.saved)return <BuyerPortalSettingsSavedView saved={change.saved}/>;
 if(intent?.terminal?.status==='saved')return <BuyerPortalSettingsSavedView saved={intent.terminal.result}/>;
 if(intent?.terminal?.status==='abandoned')return <section role="status" className="grid min-w-0 gap-3 break-words rounded-xl border border-amber-500 p-4 text-amber-200"><h2 className="text-xl font-semibold">Original portal draft abandoned</h2><p>No portal settings were changed by this draft. Its original key cannot apply a change later.</p><p>Reason: {intent.terminal.reason}</p><p className="break-all">Operation {intent.request_id} · audit {intent.terminal.audit_id}</p><a className={link} href={portalIntentUrl(intent.owner_tenant_id)}>Choose another portal review deliberately</a></section>;
 if(!context)return <p role="alert" className="rounded-xl border border-amber-500 p-4 text-amber-200">{unavailable}</p>;
 const c=context,recovery=portalIntentUrl(c.owner_tenant_id,{request}),locked=!!intent||attempted;
 const run=(kind:'prepare'|'change'|'abandon')=>{
  if(!ready||pending||busy.current||!prepared.current)return;if(kind==='change'&&(!intent||abandon.uncertain||abandonReviewed||change.stale))return;
  if(kind==='abandon'&&(!intent||!abandonReviewed||change.uncertain))return;
  busy.current=true;setPending(true);if(kind==='prepare')setAttempted(true);
  startTransition(async()=>{try{
   if(kind==='prepare'){const next=await prepareBuyerPortalIntentAction(draft,prepared.current!);setDraft(p=>retainPortalIntentUncertainty(p,next));if(next.lookup?.intent)setIntent(next.lookup.intent);}
   else if(kind==='change'){const next=await confirmBuyerPortalSettingsAction(change,prepared.current!);setChange(p=>retainBuyerPortalSettingsUncertainty(p,next));}
   else{const f=new FormData();f.set('ownerTenantId',c.owner_tenant_id);f.set('requestId',request);f.set('reason',reason);f.set('reviewed','yes');const next=await abandonBuyerPortalIntentAction(abandon,f);setAbandon(p=>retainPortalIntentUncertainty(p,next));if(next.lookup?.intent)setIntent(next.lookup.intent);}
  }catch{const unknown={uncertain:true,error:'Connection interrupted. Keep the exact original portal review and key; read original evidence without creating a replacement change.'};if(kind==='change')setChange(unknown);else if(kind==='prepare')setDraft(unknown);else setAbandon(unknown);}
  finally{busy.current=false;setPending(false);}});
 };
 return <form method="post" aria-label="Review portal settings" className="grid min-w-0 gap-5" onSubmit={e=>{
  e.preventDefault();if(!ready||frozen||locked||pending||busy.current)return;
  const value=reviewBuyerPortalEntry(new FormData(e.currentTarget),c);if(!value){setError('Enter the exact changed portal settings, choose availability explicitly and check both review items. Enabling requires existing pricing approval.');return;}
  try{window.history.replaceState(window.history.state,'',recovery);}catch{setError('Original-request navigation could not be retained. No draft or portal change was saved; keep this form open.');return;}
  prepared.current=buyerPortalIntentForm({owner_tenant_id:c.owner_tenant_id,request_id:request,...value});setFrozen(value);setError('');
 }}>
  {frozen?<Details value={frozen}/>:<section className="min-w-0 break-words rounded-xl border border-slate-600 bg-slate-950 p-4 text-sm"><p>Business: {c.owner.name}</p><p className="mt-2">{c.portal?<>Current portal: {c.portal.name}<br/>Code: <span className="break-all">{c.portal.slug}</span> · {c.portal.enabled?'Enabled':'Disabled'}</>:'No portal configured.'}</p><p className="mt-2">{c.pricing?<>Approved pricing: {c.pricing.mode}<br/>Reference: {c.pricing.reference}</>:'Business pricing is not configured. You can review a disabled portal, not enable ordering.'}</p><p className="mt-3 text-amber-200">Enter the proposed settings explicitly below. This flow does not configure prices, customer access, stock or payments.</p></section>}
  {!initialIntent?<fieldset hidden={!!frozen} disabled={!ready||!!frozen||locked||pending} className="grid min-w-0 gap-4"><legend className="mb-3 text-lg font-semibold">Proposed portal settings</legend>
   <label className="grid min-w-0 gap-1 text-sm">Proposed portal code<input name="slug" required minLength={3} maxLength={63} pattern="[a-z0-9][a-z0-9-]{2,62}" className={field}/></label>
   <label className="grid min-w-0 gap-1 text-sm">Proposed portal name<input name="name" required minLength={2} maxLength={120} className={field}/></label>
   <div className="grid min-w-0 gap-1 text-sm"><label htmlFor="reviewed-portal-enabled">Proposed availability</label><select id="reviewed-portal-enabled" name="enabled" required defaultValue="" className={field}><option value="">Choose explicitly</option><option value="false">Disabled</option><option value="true" disabled={!c.pricing}>Enabled — existing pricing approval required</option></select></div>
   <label className="grid min-w-0 gap-1 text-sm">Portal review reference<input name="reference" required maxLength={120} className={field}/></label>
   {([['identityChecked','I checked the exact business, portal name and code'],['availabilityChecked','I checked the availability choice and its effect on customer ordering']] as const).map(([name,label])=><label key={name} className="flex min-h-11 gap-3 text-sm"><input name={name} type="checkbox" value="yes" required className="mt-1 h-5 w-5 shrink-0"/>{label}</label>)}
  </fieldset>:null}
  {frozen?<section aria-label="Portal change confirmation" className="rounded-xl border border-cyan-700 bg-slate-950 p-4"><h2 className="text-xl font-semibold">{change.uncertain?'Portal change is unverified':intent?'Portal draft saved — settings not changed yet':draft.uncertain?'Portal draft save is unverified':'Portal review ready — nothing saved yet'}</h2><p className="mt-3 text-sm">{intent?'The exact original review is saved for recovery. Confirm separately to apply only these portal settings.':'Save the reviewed draft before confirming the portal change. A draft does not enable or disable ordering.'}</p></section>:null}
  {error||draft.error||change.error||abandon.error?<p role="alert" className="rounded-lg border border-amber-500 p-4 text-sm text-amber-200">{error||abandon.error||change.error||draft.error}</p>:null}
  <div className="flex flex-wrap gap-3">{!frozen?<button key="review" type="submit" disabled={!ready||pending} className={button}>Review portal change</button>:!intent?<button key="save-draft" type="button" disabled={!ready||pending||draft.stale} className={button} onClick={()=>run('prepare')}>{pending?'Verifying…':draft.uncertain?'Retry original portal draft save':'Save reviewed portal draft'}</button>:<button key="change" type="button" disabled={!ready||pending||change.stale||abandon.uncertain||abandonReviewed} className={button} onClick={()=>run('change')}>{pending?'Verifying…':change.uncertain?'Retry original portal change':'Confirm portal change'}</button>}
   {frozen&&!attempted&&!intent?<button type="button" className="min-h-11 rounded-lg border border-slate-600 px-4 py-2" disabled={pending} onClick={()=>{setFrozen(null);prepared.current=null;setError('');}}>Edit before saving portal draft</button>:null}
  </div>
  {intent&&!change.uncertain?<section className="grid gap-3 rounded-lg border border-slate-600 p-4"><h2 className="font-semibold">Abandon this portal draft instead</h2><p className="text-sm">This does not undo a saved portal change. The server serializes abandonment with original-key confirmation.</p>
   <label className="grid gap-1 text-sm">Portal abandonment reason<input value={reason} onChange={e=>{if(!abandonReviewed&&!abandon.uncertain)setReason(e.target.value);}} disabled={pending||abandonReviewed||abandon.uncertain} maxLength={120} className={field}/></label>
   {!abandonReviewed?<button key="review-abandonment" type="button" disabled={!ready||pending||abandon.uncertain||!reason.trim()} className="min-h-11 rounded-lg border border-slate-600 px-4 py-2" onClick={()=>{const f=new FormData();f.set('ownerTenantId',c.owner_tenant_id);f.set('requestId',request);f.set('reason',reason);f.set('reviewed','yes');if(!parsePortalAbandonForm(f)){setError('Enter an exact abandonment reason without extra whitespace or control characters.');return;}setError('');setAbandonReviewed(true);}}>Review portal abandonment</button>:<><p className="text-amber-200">Confirm abandoning this original draft without changing portal settings?</p><button key="confirm-abandonment" type="button" disabled={!ready||pending} className={button} onClick={()=>run('abandon')}>{abandon.uncertain?'Retry original portal abandonment':'Confirm portal draft abandonment'}</button></>}
  </section>:null}
  {draft.stale&&!draft.uncertain&&!intent?<a href={portalIntentUrl(c.owner_tenant_id,{review:'new'})} className={link}>Read current context for a new portal review</a>:null}
  <details className="min-w-0 text-sm"><summary className="min-h-11 cursor-pointer py-3">Original portal request and recovery</summary><p className="break-all">Operation key: {request}</p><a className={link} href={recovery} target="_blank" rel="noopener noreferrer">Check original portal request in another tab</a><br/><a className={link} href={portalIntentUrl(c.owner_tenant_id)} target="_blank" rel="noopener noreferrer">Find my saved portal drafts</a></details>
  {draft.uncertain||change.uncertain||abandon.uncertain?<p className="text-sm text-amber-200">Keep this original review and key locked. Missing evidence is not proof of failure. <a className={link} href={'/login?next='+encodeURIComponent(recovery)} target="_blank" rel="noopener noreferrer">Sign in to check the original portal request</a></p>:null}
 </form>;
}
