'use client';
import {startTransition,useActionState,useRef,useState} from 'react';
import {approvePackTierPriceAction} from '@/app/(fulfillment)/fulfillment/products/pricing/actions';
import {PackTierPriceSnapshotSchema,PackTierPriceResultSchema,parsePackTierPriceForm,type PackTierPriceSnapshot,type PackTierPriceState,type PackTierTerms} from '@/lib/fulfillment-inventory/pack-tier-price-contracts';
import {packLabel} from '@/lib/fulfillment-inventory/packs';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
import {PackTierTermsView} from './pack-tier-terms';
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-100';
const button='min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50';
const blank={price2:'',minimum2:'',increment2:'',maximum2:'',price3:'',minimum3:'',increment3:'',maximum3:''};
export function PackTierPriceForm({snapshot:incoming,initialRequestId,unavailable,initialSaved}:{snapshot:PackTierPriceSnapshot|null;initialRequestId:string;unavailable:string;initialSaved?:PackTierPriceState['saved']}) {
 const [snapshot]=useState(()=>{const parsed=PackTierPriceSnapshotSchema.safeParse(incoming);return parsed.success?parsed.data:null;}),[request]=useState(initialRequestId);
 const [values,setValues]=useState(blank),[tier3Mode,setTier3Mode]=useState(''),[reference,setReference]=useState(''),[notes,setNotes]=useState('');
 const [checks,setChecks]=useState({identityChecked:false,pricesChecked:false,packageRulesChecked:false}),[review,setReview]=useState<PackTierTerms|null>(null),[error,setError]=useState('');
 const prepared=useRef<FormData|null>(null),busy=useRef(false);
 const [state,action,pending]=useActionState<PackTierPriceState>(async(previous:PackTierPriceState):Promise<PackTierPriceState>=>{
  try{if(!prepared.current)return {error:'Review this exact pack first.'};const next=await approvePackTierPriceAction({},prepared.current);
   return {...next,...(previous.uncertain&&!next.saved?{uncertain:true,stale:false}:{})};
  }catch{return {uncertain:true,error:'Connection interrupted. Keep the exact price review and retry key locked.'};}finally{busy.current=false;}
 },(()=>{const saved=PackTierPriceResultSchema.safeParse(initialSaved);return saved.success&&snapshot&&saved.data.owner_tenant_id===snapshot.owner_tenant_id&&saved.data.variant_id===snapshot.variant_id?{saved:saved.data}:{};})());
 const ready=useFormReady();
 if(!snapshot)return <p role="alert" className="rounded-xl border border-amber-500 p-5 text-amber-200">{unavailable}</p>;
 const current=`/fulfillment/products/pricing?client=${snapshot.owner_tenant_id}&variant=${snapshot.variant_id}`;
 if(state.saved)return <section role="status" aria-label="Pack tier price saved" className="rounded-xl border border-emerald-600 p-5">
  <h2 className="text-xl font-semibold text-emerald-300">Pack tier price recorded</h2><p className="mt-3 break-words">{state.saved.snapshot.product_name} · {packLabel(state.saved.snapshot.units_per_pack)} · {state.saved.snapshot.sku}</p>
  <PackTierTermsView terms={state.saved.terms}/><p className="mt-3 text-sm">No stock, product visibility, buyer catalog or business pricing basis was changed.</p>
  <p className="mt-3 break-words text-sm text-slate-300">Operator {state.saved.actor_user_id} · {state.saved.recorded_at}<br/>Evidence {state.saved.price_event_id}</p>
  <p className="mt-3 text-sm text-amber-200">Historical approval evidence, not current stock or permission to sell. Product publication, buyer assignment, quality release and payment holds remain separate.</p>
  <div className="mt-3 flex flex-wrap gap-4"><a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={`${current}&event=${state.saved.price_event_id}`}>Read this saved price evidence</a>
   <a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={`/fulfillment/products/publication?client=${snapshot.owner_tenant_id}&product=${snapshot.product_id}`}>Review current product readiness</a></div>
 </section>;
 return <form method="post" aria-label="Review pack tier pricing" className="grid min-w-0 gap-5" onSubmit={event=>{
  event.preventDefault();if(review||pending||busy.current||state.uncertain||state.stale)return;setError('');
  const form=new FormData(event.currentTarget);form.set('reviewed','yes');const parsed=parsePackTierPriceForm(form);
  if(!parsed){setError('Enter exact positive prices and whole-package rules, choose the Tier 3 status, and complete the reference and all checks. No price is approved.');return;}
  prepared.current=form;setReview(parsed.terms);
 }}>
  <input type="hidden" name="ownerTenantId" value={snapshot.owner_tenant_id}/><input type="hidden" name="variantId" value={snapshot.variant_id}/>
  <input type="hidden" name="requestId" value={request}/><input type="hidden" name="snapshot" value={JSON.stringify(snapshot)}/>
  <section aria-label="Reviewed pack identity" className="rounded-xl border border-slate-600 bg-slate-950 p-5"><h2 className="break-words text-xl font-semibold">{snapshot.product_name}</h2>
   <p className="mt-3 break-words">{packLabel(snapshot.units_per_pack)} · {snapshot.sku}<br/>Classification {snapshot.classification} · age verification {snapshot.requires_age_gate?'required':'not required'}</p>
   <p className="mt-3 text-sm text-slate-300">Quantities count packages of this SKU, not loose contents. Existing base/reference price ${(snapshot.base_price_cents/100).toFixed(2)} USD is not a Tier 2 or Tier 3 price.</p>
   <p className="mt-3 break-words text-sm text-slate-400">Existing organization-tier basis: {snapshot.pricing_approval_reference}. This form does not approve or change that business setup.</p>
  </section>
  <fieldset hidden={!!review} disabled={!ready||pending||!!review||state.uncertain||state.stale} className="grid min-w-0 gap-4"><legend className="mb-3 text-lg font-semibold">Enter the supplied per-package prices</legend>
   <label className="grid gap-1 text-sm" htmlFor="pack-tier-three-mode">Tier 3 availability<select id="pack-tier-three-mode" name="tier3Mode" className={field} required value={tier3Mode} onChange={e=>{setTier3Mode(e.target.value);setValues(v=>({...v,price3:'',minimum3:'',increment3:'',maximum3:''}));}}>
    <option value="">Choose explicitly</option><option value="unavailable">No Tier 3 price supplied</option><option value="priced">Separate Tier 3 price supplied</option></select></label>
   {(['2','3'] as const).map(tier=>tier==='3'&&tier3Mode!=='priced'?<div key={tier}>{(['price3','minimum3','increment3','maximum3'] as const).map(name=><input key={name} type="hidden" name={name} value=""/>)}</div>:
    <section key={tier} className="grid min-w-0 gap-3 rounded-lg border border-slate-600 p-4" aria-label={`Tier ${tier} terms`}><h3 className="font-semibold">Tier {tier} — this exact SKU only</h3>
     {([['price','Price per package (USD)'],['minimum','Minimum packages'],['increment','Package increment'],['maximum','Maximum packages']] as const).map(([key,label])=>{
      const name=`${key}${tier}` as keyof typeof blank;return <label key={name} className="grid gap-1 text-sm" htmlFor={`pack-tier-${name}`}>Tier {tier} {label}<input id={`pack-tier-${name}`} name={name} className={field} inputMode={key==='price'?'decimal':'numeric'} required maxLength={key==='price'?10:6} value={values[name]} onChange={e=>setValues(v=>({...v,[name]:e.target.value}))}/></label>;
     })}</section>)}
   <label className="grid gap-1 text-sm">Approval reference<input name="reference" className={field} required maxLength={120} value={reference} onChange={e=>setReference(e.target.value)}/></label>
   <label className="grid gap-1 text-sm">Approval notes<textarea name="notes" className={field+' min-h-24 py-2'} required maxLength={2000} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
   {([['identityChecked','I checked the business, product, strength and exact pack SKU'],['pricesChecked','I checked the supplied per-package price for each available tier'],['packageRulesChecked','I checked the minimum, increment and maximum package rules']] as const).map(([name,label])=><label key={name} className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name={name} value="yes" className="mt-1 h-5 w-5 shrink-0" checked={checks[name]} onChange={e=>setChecks(c=>({...c,[name]:e.target.checked}))}/>{label}</label>)}
   <p className="text-sm text-amber-200">Do not guess missing prices, copy Tier 2 into Tier 3, or divide a kit price into singles. This records one initial price approval; it does not publish goods, receive stock, assign buyers or collect payment.</p>
  </fieldset>
  {review?<section aria-label="Pack tier price review" className="rounded-xl border border-cyan-700 bg-slate-950 p-5"><h2 className="text-xl font-semibold">Review pack prices — not saved</h2><PackTierTermsView terms={review}/><p className="mt-3 break-words text-sm">Reference: {reference}<br/>Notes: {notes}</p></section>:null}
  {error||state.error?<p role="alert" className="rounded-lg border border-amber-500 p-4 text-sm text-amber-200">{error||state.error}</p>:null}
  <div className="flex flex-wrap gap-3">{!review?<button key="review" type="submit" className={button} disabled={!ready||pending||state.uncertain||state.stale}>Review pack prices</button>:
   <button key="confirm" type="button" className={button} disabled={!ready||pending||state.stale} onClick={()=>{if(busy.current)return;busy.current=true;startTransition(()=>action());}}>{pending?'Verifying…':state.uncertain?'Retry same price approval':'Confirm pack price approval'}</button>}
   {review&&!state.uncertain&&!state.stale?<button type="button" disabled={pending} className="min-h-11 rounded-lg border border-slate-600 px-4 py-2" onClick={()=>{setReview(null);prepared.current=null;setError('');}}>Edit price review</button>:null}
  </div>
  {state.stale?<a href={current} className="inline-block min-h-11 py-3 text-cyan-300 underline">Reload current pack before review</a>:null}
  {state.uncertain?<p className="text-sm text-amber-200">The exact prices, review and original retry key stay locked, even after a denied retry. Do not start another approval. <a href={`/fulfillment/products?client=${snapshot.owner_tenant_id}`} target="_blank" rel="noopener noreferrer" className="inline-block min-h-11 py-3 text-cyan-300 underline">Read products in another tab</a></p>:null}
 </form>;
}
