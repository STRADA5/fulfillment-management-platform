'use client';
import {startTransition,useActionState,useRef,useState} from 'react';
import {markProductCatalogReadyAction} from '@/app/(fulfillment)/fulfillment/products/publication/actions';
import {ProductPublicationSnapshotSchema,parseProductPublicationForm,type ProductPublicationSnapshot,type ProductPublicationState} from '@/lib/fulfillment-inventory/product-publication-contracts';
import {packLabel} from '@/lib/fulfillment-inventory/packs';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
import {PackTierTermsView} from './pack-tier-terms';
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-100';
const button='min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50';
function PackPrices({snapshot}:{snapshot:ProductPublicationSnapshot}) {
 return <ul className="mt-3 grid gap-3">{[...snapshot.packs].sort((a,b)=>a.units_per_pack-b.units_per_pack).map(p=><li key={p.variant_id} className="break-words rounded-lg border border-slate-600 p-3 text-sm">{packLabel(p.units_per_pack)} · {p.sku}
  {p.inventory_only?<p className="mt-2 font-semibold text-amber-200">Inventory only - remains hidden; no sale price supplied.</p>:p.approved_selling_prices?<p className="mt-2">Retail {p.approved_selling_prices.retail_cents===null?'not quoted':'$'+(p.approved_selling_prices.retail_cents/100).toFixed(2)}{p.approved_selling_prices.tier_2_cents!==null?` · Tier 2 $${(p.approved_selling_prices.tier_2_cents/100).toFixed(2)}`:''}{p.approved_selling_prices.tier_3_cents!==null?` · Tier 3 $${(p.approved_selling_prices.tier_3_cents/100).toFixed(2)}`:''} USD per package</p>:snapshot.pricing_mode==='organization_tier'&&p.approved_pack_pricing?<><PackTierTermsView terms={p.approved_pack_pricing}/><p className="mt-2 break-all text-xs text-slate-400">Price evidence {p.approved_pack_pricing.price_event_id}</p><p className="mt-2 text-xs text-slate-400">Base/reference ${(p.price_cents/100).toFixed(2)} USD, not the tier price.</p></>:<> · ${(p.price_cents/100).toFixed(2)} USD per package</>}
 </li>)}</ul>;
}
function Specification({snapshot,visibility}:{snapshot:ProductPublicationSnapshot;visibility?:string}){
 if(!snapshot.specification)return null;
 return <section aria-label="Full specification review" className="mt-4 min-w-0 rounded-lg border border-slate-600 p-4"><h3 className="font-semibold">Full product specification</h3><p className="mt-2 whitespace-pre-wrap break-words text-sm">{snapshot.specification.text}</p>{snapshot.specification.source_reference?<p className="mt-2 break-words text-xs text-slate-300">Staff-only source reference: {snapshot.specification.source_reference}</p>:null}<p className="mt-2 text-sm text-amber-200">{visibility==='customer'?'Only the full specification text will be shown to approved buyers.':visibility==='staff_only'?'This specification stays staff-only.':'Choose whether the full text may be shown to approved buyers below.'} The supplier/source reference always stays private.</p></section>;
}
export function ProductPublicationForm({snapshot:incoming,initialRequestId,unavailable}:{snapshot:ProductPublicationSnapshot|null;initialRequestId:string;unavailable:string}) {
 // Keep the same review through action refresh, including an ineligible fresh
 // draft read after commit. Only a different product/workspace key remounts it.
 const [snapshot]=useState(()=>{const p=ProductPublicationSnapshotSchema.safeParse(incoming);return p.success?p.data:null;}),[request]=useState(initialRequestId);
 const [reference,setReference]=useState(''),[notes,setNotes]=useState(''),[checks,setChecks]=useState({identityChecked:false,pricesChecked:false,complianceChecked:false});
 const [specificationVisibility,setSpecificationVisibility]=useState(''),[specificationChecked,setSpecificationChecked]=useState(false);
 const [review,setReview]=useState(false),[error,setError]=useState('');
 const prepared=useRef<FormData|null>(null),busy=useRef(false);
 const [state,action,pending]=useActionState(async(previous:ProductPublicationState):Promise<ProductPublicationState>=>{
  try {if(!prepared.current)return {error:'Review this product first.'};const next=await markProductCatalogReadyAction({},prepared.current);
   return {...next,...(previous.uncertain&&!next.saved?{uncertain:true,stale:false}:{})};
  }catch{return {uncertain:true,error:'Connection interrupted. Keep this review locked and retry the same request.'};}
  finally{busy.current=false;}
 },{});
 const ready=useFormReady();
 if(!snapshot)return <p role="alert" className="rounded-xl border border-amber-500 p-5 text-amber-200">{unavailable}</p>;
 const inventoryCount=snapshot.packs.filter(p=>p.inventory_only).length,saleCount=snapshot.packs.length-inventoryCount;
 const current=`/fulfillment/products/publication?client=${snapshot.owner_tenant_id}&product=${snapshot.product_id}`;
 if(state.saved)return <section role="status" aria-label="Catalog readiness saved" className="rounded-xl border border-emerald-600 p-5">
  <h2 className="text-xl font-semibold text-emerald-300">Product marked ready for catalog</h2><p className="mt-3 break-words">{state.saved.snapshot.name} · {state.saved.snapshot.family_code}</p>
  <PackPrices snapshot={state.saved.snapshot}/>
  <Specification snapshot={state.saved.snapshot} visibility={state.saved.specification_visibility}/>
  <p className="mt-3 text-sm">{inventoryCount?`At confirmation, the product and ${saleCount} sale packs became active and visible; ${inventoryCount} inventory-only packs stayed hidden.`:'At confirmation, the product and listed packs became active and visible.'} No price, stock, buyer catalog or business pricing setup was changed.</p>
  <p className="mt-3 break-words text-sm text-slate-300">Operator {state.saved.actor_user_id} · {state.saved.recorded_at}<br/>Evidence {state.saved.publication_event_id}</p>
  <p className="mt-3 text-sm text-amber-200">Historical saved evidence, not current stock or permission to sell. Quality release and an approved buyer-specific catalog, source and prices are still separate requirements.</p>
  <a href={`/fulfillment/buyers?client=${snapshot.owner_tenant_id}`} className="mt-3 inline-block min-h-11 py-3 text-cyan-300 underline">Review buyer accounts and catalogs</a>
 </section>;
 return <form method="post" aria-label="Review product catalog readiness" className="grid min-w-0 gap-5" onSubmit={event=>{
  event.preventDefault();if(review||pending||busy.current||state.uncertain||state.stale)return;setError('');
  const form=new FormData(event.currentTarget);form.set('reviewed','yes');
  if(!parseProductPublicationForm(form)){setError('Enter a review reference and notes, then check identity, every pack price and classification. Nothing is marked ready.');return;}
  prepared.current=form;setReview(true);
 }}>
  <input name="ownerTenantId" type="hidden" value={snapshot.owner_tenant_id}/><input name="productId" type="hidden" value={snapshot.product_id}/>
  <input name="requestId" type="hidden" value={request}/><input name="snapshot" type="hidden" value={JSON.stringify(snapshot)}/>
  <section aria-label="Reviewed product snapshot" className="rounded-xl border border-slate-600 bg-slate-950 p-5"><h2 className="break-words text-xl font-semibold">{snapshot.name}</h2>
   <p className="mt-3 break-words text-sm">Family {snapshot.family_code} · Classification {snapshot.classification}<br/>Age verification {snapshot.requires_age_gate?'required':'not required'}</p>
   {snapshot.compliance_summary?<p className="mt-3 break-words text-sm">Existing review notes: {snapshot.compliance_summary}</p>:null}<PackPrices snapshot={snapshot}/><Specification snapshot={snapshot} visibility={review?specificationVisibility:undefined}/>
   <p className="mt-3 text-sm text-slate-300">Frozen draft review, not live stock. Existing basis: {snapshot.pricing_mode==='approved_book'?'your saved package prices':snapshot.pricing_mode==='organization_tier'?'organization-tier, with separately approved package prices and rules':'standard'}. This screen does not approve or change the business pricing setup.</p>
  </section>
  <fieldset hidden={review} disabled={!ready||pending||review||state.uncertain||state.stale} className="grid min-w-0 gap-4"><legend className="mb-3 text-lg font-semibold">Check the entire product before activation</legend>
   <label className="grid gap-1 text-sm">Review reference<input name="reference" className={field} required maxLength={120} value={reference} onChange={e=>setReference(e.target.value)}/></label>
   <label className="grid gap-1 text-sm">Review notes<textarea name="notes" className={field+' min-h-24 py-2'} required maxLength={2000} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
   {snapshot.specification?<><div className="grid gap-1 text-sm"><label htmlFor="specification-visibility">Who may see the specification text?</label><select id="specification-visibility" name="specificationVisibility" className={field} required value={specificationVisibility} onChange={e=>setSpecificationVisibility(e.target.value)}><option value="">Choose explicitly</option><option value="staff_only">Keep specification staff-only</option><option value="customer">Show full text to approved buyers</option></select><p className="text-xs text-slate-300">Review all the text above before choosing buyer visibility. Supplier/source references are never included.</p></div><label className="flex min-h-11 items-start gap-3 text-sm"><input name="specificationChecked" value="yes" type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={specificationChecked} onChange={e=>setSpecificationChecked(e.target.checked)}/>I checked the complete specification and its selected visibility</label></>:null}
   {([['identityChecked','I checked this product, business and every pack SKU'],['pricesChecked',inventoryCount?'I checked sale-pack prices and which packs stay inventory only':'I checked every listed pack price against approved business pricing'],['complianceChecked','I reviewed the classification, age requirement and applicable product restrictions']] as const).map(([name,label])=><label key={name} className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name={name} value="yes" className="mt-1 h-5 w-5 shrink-0" checked={checks[name]} onChange={e=>setChecks(c=>({...c,[name]:e.target.checked}))}/>{label}</label>)}
   <p className="text-sm text-amber-200">These are staff review attestations, not regulatory certification. {inventoryCount?'Confirmation activates only the sale packs; inventory-only packs remain hidden.':'Confirmation activates the product and all listed packs;'} It does not release quarantined goods or assign a buyer catalog.</p>
  </fieldset>
  {review?<section aria-label="Catalog readiness review" className="rounded-xl border border-cyan-700 bg-slate-950 p-5"><h2 className="text-xl font-semibold">Review activation — not saved</h2>
   <p className="mt-3 break-words">Reference: {reference}<br/>Notes: {notes}</p><p className="mt-3 text-sm">{inventoryCount?`${saleCount} sale packs will become active/visible; ${inventoryCount} inventory-only packs will stay hidden with no sale price.`:`All ${snapshot.packs.length} listed packs will become active/visible at the unchanged prices above.`} No stock, pricing setup or buyer assignment is created.</p></section>:null}
  {error||state.error?<p role="alert" className="rounded-lg border border-amber-500 p-4 text-sm text-amber-200">{error||state.error}</p>:null}
  <div className="flex flex-wrap gap-3">{!review?<button key="review" type="submit" className={button} disabled={!ready||pending||state.uncertain||state.stale}>Review catalog readiness</button>:
   <button key="confirm" type="button" className={button} disabled={!ready||pending||state.stale} onClick={()=>{if(busy.current)return;busy.current=true;startTransition(()=>action());}}>{pending?'Verifying…':state.uncertain?'Retry same catalog activation':'Confirm product catalog readiness'}</button>}
   {review&&!state.uncertain&&!state.stale?<button type="button" disabled={pending} className="min-h-11 rounded-lg border border-slate-600 px-4 py-2" onClick={()=>{setReview(false);prepared.current=null;setError('');}}>Edit activation review</button>:null}
  </div>
  {state.stale?<a href={current} className="inline-block min-h-11 py-3 text-cyan-300 underline">Reload current draft before review</a>:null}
  {state.uncertain?<p className="text-sm text-amber-200">The original review and retry key stay locked, including after a denied retry. Do not start another activation. <a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={`/fulfillment/products?client=${snapshot.owner_tenant_id}`} target="_blank" rel="noopener noreferrer">Read products in another tab</a></p>:null}
 </form>;
}
