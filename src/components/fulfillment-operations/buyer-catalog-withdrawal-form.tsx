'use client';
import {startTransition,useActionState,useRef,useState} from 'react';
import {withdrawBuyerCatalogAction} from '@/app/(fulfillment)/fulfillment/buyers/catalog/withdrawal-actions';
import {BuyerCatalogWithdrawalReviewSchema,parseBuyerCatalogWithdrawalForm,retainCatalogWithdrawalUncertainty,type BuyerCatalogWithdrawalReview,type BuyerCatalogWithdrawalState,type BuyerCatalogWithdrawalResult} from '@/lib/customer-portal/catalog-withdrawal-contracts';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
import {packLabel} from '@/lib/fulfillment-inventory/packs';
import {catalogRecoveryUrl} from '@/lib/customer-portal/catalog-recovery-links';
const root='/fulfillment/buyers/catalog/withdrawal',link='inline-block min-h-11 py-3 text-cyan-300 underline';
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-100';
// The legacy operations theme remaps text-slate-950 to light foreground.
// An explicit dark color keeps amber confirmation text readable in that theme.
const button='min-h-11 rounded-lg bg-amber-300 px-4 py-2 font-semibold text-[#00222a] disabled:opacity-50';
function OfferingView({snapshot:s,historical=false}:{snapshot:BuyerCatalogWithdrawalReview;historical?:boolean}) {
 const c=s.existing_catalog;
 return <section aria-label={historical?'Historical withdrawn offering':'Frozen withdrawal offering'} className="min-w-0 break-words rounded-xl border border-slate-600 bg-slate-950 p-4 text-sm">
  <h2 className="text-xl font-semibold">{s.product.name} · {packLabel(s.pack.units_per_pack)}</h2>
  <p className="mt-3">Buyer: {s.account.name} · account {s.account.active?'active':'inactive'} at review<br/>SKU {s.pack.sku} · family {s.product.family_code}<br/>Lot: {s.lot.lot_number}<br/>{historical?'Before this saved withdrawal: catalog version ':'Reviewed catalog version '}{c.version} · {c.active?'active flag':'inactive flag'}</p>
  <p className="mt-3 text-amber-200">This identifies one buyer offering, not available stock or permission to sell or ship. Withdrawal does not change inventory, ownership, quality holds, existing orders or payments.</p>
  <details className="mt-3"><summary className="min-h-11 cursor-pointer py-3">Recorded configuration — not a price approval</summary>
   <p>${(c.unit_price_cents/100).toFixed(2)} per package · minimum {c.minimum_quantity}, increment {c.quantity_increment}, maximum {c.maximum_quantity} packages. These stored terms will not be changed.</p>
   <pre className="mt-2 whitespace-pre-wrap break-all">{JSON.stringify(c.price_tiers)}</pre>
   <p className="mt-3 break-all">Catalog {c.id}<br/>Account {s.account.id} · commercial version {s.account.commercial_version}<br/>Variant {s.pack.variant_id}<br/>Batch {s.lot.batch_id}<br/>Assigned location {s.account.fulfillment_location_id??'Not assigned'} — not a current source approval</p>
  </details>
 </section>;
}
export function BuyerCatalogWithdrawalSavedView({saved,requestId}:{saved:BuyerCatalogWithdrawalResult;requestId?:string}) {
 return <section role="status" aria-label="Catalog withdrawal saved" className="grid min-w-0 gap-4 rounded-xl border border-emerald-600 p-4">
  <h2 className="text-xl font-semibold text-emerald-300">Withdrawal recorded — version {saved.catalog_version}</h2>
  <OfferingView snapshot={saved.snapshot} historical/>
  <p className="text-sm text-amber-200">Historical saved withdrawal, not proof the offering is still inactive. A later reviewed change may exist. Stock, reservations, existing orders and payments were unchanged; unpaid orders stay on payment review.</p>
  <details className="text-sm"><summary className="min-h-11 cursor-pointer py-3">Saved withdrawal evidence</summary><p className="break-all">Actor {saved.actor_user_id}<br/>{saved.recorded_at}<br/>Event {saved.catalog_event_id}<br/>Audit {saved.audit_id}{requestId?<><br/>Request {requestId}</>:null}</p></details>
  <a className={link} href={`${root}?client=${saved.owner_tenant_id}&event=${saved.catalog_event_id}`}>Read this saved withdrawal</a>
  <a className={link} href={`${root}?client=${saved.owner_tenant_id}`}>Choose another withdrawal offering</a>
 </section>;
}
export function BuyerCatalogWithdrawalForm({snapshot:incoming,initialRequestId,unavailable}:{snapshot:BuyerCatalogWithdrawalReview|null;initialRequestId:string;unavailable:string}) {
 // Only an actor/owner/account/pack/lot key change resets this boundary. A fresh
 // unavailable read after an action must not discard an uncertain original.
 const [snapshot]=useState(()=>{const p=BuyerCatalogWithdrawalReviewSchema.safeParse(incoming);return p.success?p.data:null;}),[request]=useState(initialRequestId);
 const [reference,setReference]=useState(''),[notes,setNotes]=useState(''),[checks,setChecks]=useState({offeringChecked:false,effectChecked:false});
 const [review,setReview]=useState(false),[error,setError]=useState(''),prepared=useRef<FormData|null>(null),busy=useRef(false),ready=useFormReady();
 const [state,action,pending]=useActionState(async(previous:BuyerCatalogWithdrawalState):Promise<BuyerCatalogWithdrawalState>=>{
  try{if(!prepared.current)return {error:'Review this withdrawal first.'};return retainCatalogWithdrawalUncertainty(previous,await withdrawBuyerCatalogAction({},prepared.current));}
  catch{return {uncertain:true,error:'Connection interrupted. Keep this withdrawal and retry key locked; retry the same request.'};}
  finally{busy.current=false;}
 },{});
 if(!snapshot)return <p role="alert" className="rounded-xl border border-amber-500 p-4 text-amber-200">{unavailable}</p>;
 if(state.saved)return <BuyerCatalogWithdrawalSavedView saved={state.saved} requestId={request}/>;
 if(!snapshot.existing_catalog.active)return <div className="grid gap-4"><OfferingView snapshot={snapshot}/><p className="text-amber-200">This offering is already inactive. No new withdrawal is needed; this does not establish stock or payment readiness.</p></div>;
 const s=snapshot,current=`${root}?client=${s.owner_tenant_id}&account=${s.account.id}&item=${s.pack.variant_id}:${s.lot.batch_id}`;
 return <form method="post" aria-label="Review catalog withdrawal" className="grid min-w-0 gap-5" onKeyDown={e=>{if(review&&e.key==='Enter')e.preventDefault();}} onSubmit={e=>{
  e.preventDefault();if(!ready||review||pending||busy.current||state.uncertain||state.stale)return;setError('');
  const form=new FormData(e.currentTarget);form.set('reviewed','yes');
  if(!parseBuyerCatalogWithdrawalForm(form)){setError('Enter the reference and reason, then check both withdrawal statements. Nothing is saved.');return;}
  prepared.current=form;setReview(true);
 }}>
  <input type="hidden" name="ownerTenantId" value={s.owner_tenant_id}/><input type="hidden" name="accountId" value={s.account.id}/><input type="hidden" name="variantId" value={s.pack.variant_id}/><input type="hidden" name="batchId" value={s.lot.batch_id}/><input type="hidden" name="requestId" value={request}/><input type="hidden" name="snapshot" value={JSON.stringify(s)}/>
  <OfferingView snapshot={s}/>
  <fieldset hidden={review} disabled={!ready||review||pending||state.uncertain||state.stale} className="grid min-w-0 gap-4"><legend className="mb-3 text-lg font-semibold">Check before withdrawing</legend>
   <label className="grid gap-1 text-sm">Withdrawal reference<input name="reference" required maxLength={120} className={field} value={reference} onChange={e=>setReference(e.target.value)}/></label>
   <label className="grid gap-1 text-sm">Reason for withdrawal<textarea name="notes" required maxLength={2000} className={field+' min-h-24 py-2'} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
   {([['offeringChecked','I checked the exact buyer account, pack SKU and lot'],['effectChecked','I understand this stops new purchases only; stock and existing orders stay unchanged']] as const).map(([name,label])=><label key={name} className="flex min-h-11 items-start gap-3 text-sm"><input name={name} type="checkbox" value="yes" checked={checks[name]} className="mt-1 h-5 w-5 shrink-0" onChange={e=>setChecks(v=>({...v,[name]:e.target.checked}))}/>{label}</label>)}
  </fieldset>
  {review?<section aria-label="Confirm withdrawal review" className="rounded-xl border border-amber-500 bg-slate-950 p-4"><h2 className="text-xl font-semibold">{state.uncertain?'Withdrawal outcome unverified':'Withdraw this offering — not yet saved'}</h2><p className="mt-3 break-words text-sm">Reference: {reference}<br/>Reason: {notes}</p><p className="mt-3 text-sm">{state.uncertain?'The original withdrawal may already be saved. Keep its exact review and retry key.':'Confirm only this buyer, SKU and lot. It will be hidden from new purchases.'} This is not a product recall, order cancellation, refund or inventory adjustment.</p></section>:null}
  {error||state.error?<p role="alert" className="rounded-lg border border-amber-500 p-4 text-sm text-amber-200">{error||state.error}</p>:null}
  <div className="flex flex-wrap gap-3">{!review?<button key="review" type="submit" className={button} disabled={!ready||pending||state.uncertain||state.stale}>Review withdrawal</button>:<button key="confirm" type="button" className={button} disabled={!ready||pending||state.stale} onClick={()=>{if(!ready||pending||busy.current||state.stale||!prepared.current)return;busy.current=true;startTransition(()=>action());}}>{pending?'Verifying…':state.uncertain?'Retry same withdrawal':'Confirm catalog withdrawal'}</button>}
   {review&&!state.uncertain&&!state.stale?<button type="button" disabled={pending} className="min-h-11 rounded-lg border border-slate-600 px-4 py-2" onClick={()=>{prepared.current=null;setReview(false);setError('');}}>Edit withdrawal review</button>:null}
  </div>
  {state.stale&&!state.uncertain?<a className={link} href={current}>Reload current details for a fresh withdrawal review</a>:null}
  {state.uncertain?<p className="text-sm text-amber-200">The original payload and retry key stay locked, even after a denied or stale retry. Do not reload, close this tab or start another withdrawal. <a className={link} href={catalogRecoveryUrl(s.owner_tenant_id,request)} target="_blank" rel="noopener noreferrer">Check original withdrawal in another tab</a> <a className={link} href={`${root}?client=${s.owner_tenant_id}`} target="_blank" rel="noopener noreferrer">Read offerings in another tab</a></p>:null}
 </form>;
}
