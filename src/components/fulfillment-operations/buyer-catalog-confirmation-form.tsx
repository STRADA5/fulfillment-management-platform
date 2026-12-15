'use client';
import {buyerPricePlanLabel} from '@/lib/customer-portal/buyer-price-plans';
import {startTransition,useActionState,useRef,useState} from 'react';
import {confirmBuyerCatalogAction} from '@/app/(fulfillment)/fulfillment/buyers/catalog/actions';
import {BuyerCatalogReviewSchema,type BuyerCatalogReview} from '@/lib/customer-portal/catalog-review-contracts';
import {parseBuyerCatalogConfirmationForm,retainCatalogConfirmationUncertainty,type BuyerCatalogConfirmationState,type BuyerCatalogConfirmationResult,type BuyerCatalogTerms} from '@/lib/customer-portal/catalog-confirmation-contracts';
import {emptyCatalogTermsEntry,parseCatalogTermsEntry} from '@/lib/customer-portal/catalog-terms-entry';
import {packLabel} from '@/lib/fulfillment-inventory/packs';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
import {catalogRecoveryUrl} from '@/lib/customer-portal/catalog-recovery-links';
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-100';
const button='min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50';
const link='inline-block min-h-11 py-3 text-cyan-300 underline';
const money=(cents:number)=>`$${(cents/100).toFixed(2)} USD`;
function TermsView({terms}:{terms:BuyerCatalogTerms}) {
 return <div className="mt-3 text-sm"><p>{money(terms.unit_price_cents)} per package · minimum {terms.minimum_quantity}, increment {terms.quantity_increment}, maximum {terms.maximum_quantity} packages</p>
  {terms.price_tiers.length?<ul className="mt-2 list-inside list-disc">{terms.price_tiers.map(t=><li key={t.minimum_quantity}>From {t.minimum_quantity} packages: {money(t.unit_price_cents)} each</li>)}</ul>:<p className="mt-2">No additional volume discount.</p>}</div>;
}
function SnapshotView({snapshot:s,historical=false}:{snapshot:BuyerCatalogReview;historical?:boolean}) {
 return <section aria-label={historical?'Historical catalog review':'Frozen catalog snapshot'} className="min-w-0 break-words rounded-xl border border-slate-600 bg-slate-950 p-4 text-sm">
  <h2 className="text-xl font-semibold">{s.product.name} · {packLabel(s.pack.units_per_pack)}</h2>
  <p className="mt-3">SKU {s.pack.sku} · family {s.product.family_code}<br/>Buyer: {s.account.name} · commercial version {s.account.commercial_version}<br/>Source: {s.source.location_name}<br/>Custody: {s.source.custodian_provider_id?'Assigned provider — not a transfer of ownership':'Business-held'}</p>
  <p className="mt-3">Lot: {s.lot.lot_number} · supplier lot: {s.lot.supplier_lot_number}<br/>Manufactured: {s.lot.manufactured_at??'Not recorded'} · expires: {s.lot.expires_at}<br/>Classification: {s.product.classification} · age verification {s.product.requires_age_gate?'required':'not required'}</p>
  {s.product.compliance_summary?<p className="mt-3">Existing classification notes: {s.product.compliance_summary}</p>:null}
  <p className="mt-3 text-amber-200">{historical?'At the saved review':'At this frozen review'}: {s.source.available_packages} packages at the selected source; {s.source.batch_available_packages} available in the batch overall. These are overlapping views, not quantities to add. Each package contains {s.pack.units_per_pack} item{s.pack.units_per_pack===1?'':'s'}. No stock is reserved by this review.</p>
  <details className="mt-3"><summary className="min-h-11 cursor-pointer py-3">Source and quality evidence</summary><p className="break-all">Location {s.source.location_id} · version {s.source.location_version}<br/>Balance {s.source.balance_id} · version {s.source.balance_version}<br/>Receipt {s.lot.source_receipt_id}<br/>Quality {s.lot.quality_event_id}<br/>{s.lot.origin==='repack'?`Parent ${s.lot.parent_batch_id} · generation ${s.lot.parent_generation}`:'Original receipt lot'}</p></details>
 </section>;
}
export function BuyerCatalogSavedView({saved,requestId}:{saved:BuyerCatalogConfirmationResult;requestId?:string}) {
 const s=saved.snapshot;
 return <section role="status" aria-label="Buyer catalog saved" className="grid min-w-0 gap-4 rounded-xl border border-emerald-600 p-4">
  <h2 className="text-xl font-semibold text-emerald-300">Buyer catalog {saved.operation==='created'?'created':'updated'} — version {saved.catalog_version}</h2>
  <SnapshotView snapshot={s} historical/><TermsView terms={saved.terms}/>
  <p className="text-sm text-amber-200">Historical saved evidence, not current stock or renewed permission to sell or ship. No stock, source, pricing approval or payment was changed. Unpaid orders remain on payment review.</p>
  <details className="text-sm"><summary className="min-h-11 cursor-pointer py-3">Saved transaction evidence</summary><p className="break-all">Actor {saved.actor_user_id}<br/>{saved.recorded_at}<br/>Catalog {saved.catalog_id}<br/>Event {saved.catalog_event_id}<br/>Audit {saved.audit_id}{requestId?<><br/>Request {requestId}</>:null}</p></details>
  <a className={link} href={`/fulfillment/buyers/catalog?client=${s.owner_tenant_id}&event=${saved.catalog_event_id}`}>Read this saved confirmation</a>
  <a className={link} href={`/fulfillment/buyers/catalog?client=${s.owner_tenant_id}`}>Choose another offering</a>
 </section>;
}
export function BuyerCatalogConfirmationForm({snapshot:incoming,initialRequestId,unavailable}:{snapshot:BuyerCatalogReview|null;initialRequestId:string;unavailable:string}) {
 // Freeze the original read/key across Server Action RSC refreshes, even if the
 // fresh read is denied/stale after a commit. Page keys include actor and scope.
 const [snapshot]=useState(()=>{const p=BuyerCatalogReviewSchema.safeParse(incoming);return p.success?p.data:null;}),[request]=useState(initialRequestId);
 const [entry,setEntry]=useState(emptyCatalogTermsEntry),[reference,setReference]=useState(''),[notes,setNotes]=useState('');
 const [checks,setChecks]=useState({accountSourceChecked:false,packLotChecked:false,pricesChecked:false});
 const [review,setReview]=useState(false),[terms,setTerms]=useState<BuyerCatalogTerms|null>(null),[error,setError]=useState('');
 const prepared=useRef<FormData|null>(null),busy=useRef(false),ready=useFormReady();
 const [state,action,pending]=useActionState(async(previous:BuyerCatalogConfirmationState):Promise<BuyerCatalogConfirmationState>=>{
  try {if(!prepared.current)return {error:'Review this offering first.'};return retainCatalogConfirmationUncertainty(previous,await confirmBuyerCatalogAction({},prepared.current));}
  catch{return {uncertain:true,error:'Connection interrupted. Keep this review and retry key locked; retry the same save.'};}
  finally{busy.current=false;}
 },{});
 if(!snapshot)return <p role="alert" className="rounded-xl border border-amber-500 p-4 text-amber-200">{unavailable}</p>;
 if(state.saved)return <BuyerCatalogSavedView saved={state.saved} requestId={request}/>;
 const s=snapshot,approved=s.pricing.approved_pack_terms,current=`/fulfillment/buyers/catalog?client=${s.owner_tenant_id}&account=${s.account.id}&item=${s.pack.variant_id}:${s.lot.batch_id}`;
 return <form method="post" aria-label="Review buyer catalog offering" className="grid min-w-0 gap-5" onSubmit={event=>{
  event.preventDefault();if(!ready||review||pending||busy.current||state.uncertain||state.stale)return;setError('');
  const chosen=s.pricing.mode==='organization_tier'&&approved?{unit_price_cents:approved.unit_price_cents,minimum_quantity:approved.minimum_quantity,quantity_increment:approved.quantity_increment,maximum_quantity:approved.maximum_quantity,price_tiers:[]}:parseCatalogTermsEntry(entry);
  if(!chosen){setError('Enter exact positive USD prices and whole package counts, and explicitly choose the volume-discount rules. Do not use commas, spaces, exponents or rounded prices.');return;}
  const form=new FormData(event.currentTarget);form.set('terms',JSON.stringify(chosen));form.set('reviewed','yes');
  if(!parseBuyerCatalogConfirmationForm(form)){setError('Enter a reference and notes, then check the account/source, pack/lot and exact prices. Nothing is saved.');return;}
  prepared.current=form;setTerms(chosen);setReview(true);
 }}>
  <input name="ownerTenantId" type="hidden" value={s.owner_tenant_id}/><input name="accountId" type="hidden" value={s.account.id}/><input name="variantId" type="hidden" value={s.pack.variant_id}/><input name="batchId" type="hidden" value={s.lot.batch_id}/><input name="requestId" type="hidden" value={request}/><input name="snapshot" type="hidden" value={JSON.stringify(s)}/>
  <SnapshotView snapshot={s}/>
  <section aria-label="Pricing basis" className="rounded-xl border border-slate-600 p-4 text-sm"><h2 className="text-lg font-semibold">{s.pricing.mode==='organization_tier'?`Approved ${s.account.pricing_tier?buyerPricePlanLabel(s.account.pricing_tier):'unassigned'} package terms`:'Supply the exact buyer-specific terms'}</h2>
   {approved?<><TermsView terms={{unit_price_cents:approved.unit_price_cents,minimum_quantity:approved.minimum_quantity,quantity_increment:approved.quantity_increment,maximum_quantity:approved.maximum_quantity,price_tiers:[]}}/><p className="mt-3 break-all">Price evidence {approved.price_event_id}</p><p className="mt-3">Only this account’s selected tier is reviewed here. No missing-tier fallback or additional discount is applied.</p></>:<p className="mt-3">Standard price and package rules must be entered explicitly. Existing catalog values and the base/reference price are not defaults.</p>}
   <p className="mt-3 text-slate-400">Base/reference: {money(s.pack.base_price_cents)} — not the buyer sale price. Existing business approval: {s.pricing.approval_reference}.</p>
  </section>
  {s.existing_catalog?<details className="rounded-xl border border-slate-600 p-4 text-sm"><summary className="min-h-11 cursor-pointer py-3">Existing catalog version {s.existing_catalog.version} — {s.existing_catalog.active?'active':'inactive'}</summary><TermsView terms={s.existing_catalog}/><p className="mt-3 text-amber-200">Previously stored terms, not a renewed price approval. Confirmation replaces this offering with the exact new review.</p></details>:<p className="text-sm">No existing offering was present at this review. Confirmation will create one.</p>}
  <fieldset hidden={review} disabled={!ready||pending||review||state.uncertain||state.stale} className="grid min-w-0 gap-4"><legend className="mb-3 text-lg font-semibold">Check before saving</legend>
   {s.pricing.mode==='standard'?<>
    <div className="grid min-w-0 gap-4 sm:grid-cols-2">{([['price','Price per package (USD)'],['minimum','Minimum packages'],['increment','Package increment'],['maximum','Maximum packages']] as const).map(([name,label])=><div key={name} className="grid min-w-0 gap-1 text-sm"><label htmlFor={`catalog-${name}`}>{label}</label><input id={`catalog-${name}`} inputMode={name==='price'?'decimal':'numeric'} required className={field} value={entry[name]} onChange={e=>setEntry(v=>({...v,[name]:e.target.value}))}/></div>)}</div>
    <div className="grid gap-1 text-sm"><label htmlFor="catalog-discounts">Volume discount rules</label><select id="catalog-discounts" className={field} required value={entry.discounts} onChange={e=>setEntry(v=>({...v,discounts:e.target.value as typeof v.discounts,tiers:e.target.value==='supplied'?(v.tiers.length?v.tiers:[{minimum:'',price:''}]):[]}))}><option value="">Choose explicitly</option><option value="none">No volume discount</option><option value="supplied">Supplied volume discounts</option></select></div>
    {entry.discounts==='supplied'?<section aria-label="Supplied volume discounts" className="grid min-w-0 gap-3">{entry.tiers.map((tier,index)=><div key={index} className="grid min-w-0 gap-2 rounded-lg border border-slate-600 p-3"><label htmlFor={`tier-min-${index}`} className="text-sm">Discount {index+1} from packages</label><input id={`tier-min-${index}`} className={field} inputMode="numeric" required value={tier.minimum} onChange={e=>setEntry(v=>({...v,tiers:v.tiers.map((t,i)=>i===index?{...t,minimum:e.target.value}:t)}))}/><label htmlFor={`tier-price-${index}`} className="text-sm">Discount {index+1} price per package (USD)</label><input id={`tier-price-${index}`} className={field} inputMode="decimal" required value={tier.price} onChange={e=>setEntry(v=>({...v,tiers:v.tiers.map((t,i)=>i===index?{...t,price:e.target.value}:t)}))}/><button type="button" className="min-h-11 underline" onClick={()=>setEntry(v=>({...v,tiers:v.tiers.filter((_,i)=>i!==index)}))}>Remove discount {index+1}</button></div>)}<button type="button" className="min-h-11 underline" disabled={entry.tiers.length>=20} onClick={()=>setEntry(v=>({...v,tiers:[...v.tiers,{minimum:'',price:''}]}))}>Add volume discount</button></section>:null}
   </>:null}
   <label className="grid gap-1 text-sm">Review reference<input name="reference" className={field} required maxLength={120} value={reference} onChange={e=>setReference(e.target.value)}/></label>
   <label className="grid gap-1 text-sm">Review notes<textarea name="notes" className={field+' min-h-24 py-2'} required maxLength={2000} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
   {([['accountSourceChecked','I checked the buyer account and approved stock source'],['packLotChecked','I checked the exact product, pack SKU, lot and quality evidence'],['pricesChecked','I checked the supplied package price and ordering rules']] as const).map(([name,label])=><label key={name} className="flex min-h-11 items-start gap-3 text-sm"><input name={name} type="checkbox" value="yes" className="mt-1 h-5 w-5 shrink-0" checked={checks[name]} onChange={e=>setChecks(v=>({...v,[name]:e.target.checked}))}/>{label}</label>)}
  </fieldset>
  {review&&terms?<section aria-label="Confirm catalog review" className="rounded-xl border border-cyan-700 bg-slate-950 p-4"><h2 className="text-xl font-semibold">{state.uncertain?'Catalog save outcome unverified':'Review offering — not saved'}</h2><TermsView terms={terms}/><p className="mt-3 break-words text-sm">Reference: {reference}<br/>Notes: {notes}</p><p className="mt-3 text-sm">{state.uncertain?'The original catalog save may already be recorded. Keep its exact review and retry key.':'Only this buyer, source, SKU and lot will be offered at these terms.'} Stock, ownership, source, pricing approval and payments stay unchanged.</p></section>:null}
  {error||state.error?<p role="alert" className="rounded-lg border border-amber-500 p-4 text-sm text-amber-200">{error||state.error}</p>:null}
  <div className="flex flex-wrap gap-3">{!review?<button key="review" type="submit" className={button} disabled={!ready||pending||state.uncertain||state.stale}>Review catalog offering</button>:<button key="confirm" type="button" className={button} disabled={!ready||pending||state.stale} onClick={()=>{if(!ready||pending||busy.current||state.stale||!prepared.current)return;busy.current=true;startTransition(()=>action());}}>{pending?'Verifying…':state.uncertain?'Retry same catalog save':'Confirm buyer catalog save'}</button>}
   {review&&!state.uncertain&&!state.stale?<button type="button" disabled={pending} className="min-h-11 rounded-lg border border-slate-600 px-4 py-2" onClick={()=>{prepared.current=null;setReview(false);setTerms(null);setError('');}}>Edit catalog review</button>:null}
  </div>
  {state.stale&&!state.uncertain?<a className={link} href={current}>Reload current details for a fresh review</a>:null}
  {state.uncertain?<p className="text-sm text-amber-200">The original review and retry key remain locked, even after a denied or stale retry. Do not reload, close this tab or start another save. <a className={link} href={catalogRecoveryUrl(s.owner_tenant_id,request)} target="_blank" rel="noopener noreferrer">Check original save in another tab</a> <a className={link} href={`/fulfillment/buyers?client=${s.owner_tenant_id}`} target="_blank" rel="noopener noreferrer">Read buyer catalogs in another tab</a></p>:null}
 </form>;
}
