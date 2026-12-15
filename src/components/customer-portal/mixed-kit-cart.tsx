'use client';
import {startTransition,useActionState,useRef,useState} from 'react';
import {loadMixedKitCartPageAction,registerMixedKitCartAction,reviewMixedKitCartAction} from '@/app/order/mixed-kit-cart-actions';
import {inspectMixedKitRequestAction} from '@/app/order/mixed-kit-actions';
import {checkedMixedKitCartPage,coherentMixedKitCartPages,mixedKitCartPageForm,pinMixedKitCartOriginal,type MixedKitCartScope} from '@/lib/customer-portal/mixed-kit-cart-screen-contracts';
import {checkedMixedKitCartReview,mixedKitCartReviewForm,mixedKitFreshRegistrationForm,prepareMixedKitCartDraft,preflightMixedKitRegistration,type MixedKitCartDraft} from '@/lib/customer-portal/mixed-kit-cart-review-contracts';
import {checkedMixedKitRequest,mixedKitRequestForm,mixedKitRequestUrl,type MixedKitRequestRead,type MixedKitRequestScope} from '@/lib/customer-portal/mixed-kit-request-contracts';
import type {MixedKitOrderReview} from '@/lib/customer-portal/mixed-kit-order-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
import {CustomerProductSpecificationView} from './product-specification';
const button='min-h-12 rounded bg-cyan-300 px-4 py-3 font-bold text-slate-950 disabled:cursor-not-allowed disabled:opacity-40';
const secondary='min-h-12 rounded border border-slate-600 px-4 py-3 text-cyan-100 disabled:opacity-40';
const usd=(cents:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
type Frozen={scope:MixedKitRequestScope;review:MixedKitOrderReview;form:FormData};
export function MixedKitCart({scope,discovery,unavailable=false}:{scope:MixedKitCartScope;discovery:unknown;unavailable?:boolean}){
 const boundary=useRef({...scope}),seed=useRef(checkedMixedKitCartPage(discovery,scope));
 const pages=useRef(seed.current?.status==='mixed_cart_context'?[seed.current]:[]),cart=useRef<Record<string,string>>({}),notes=useRef('');
 const review=useRef<MixedKitOrderReview|null>(null),frozen=useRef<Frozen|null>(null),saved=useRef<MixedKitRequestRead|null>(null);
 const taxReview=useRef<string|null>(null);
 const blocked=useRef(false),busy=useRef(false),active=useRef(true),operation=useRef<'page'|'review'|'save'|'read'>('review');
 const error=useRef(''),uncertain=useRef(false),[itemsReviewed,setItemsReviewed]=useState(false),[paymentPending,setPaymentPending]=useState(false),[,redraw]=useState(0);
 const ready=useFormReady(),incoming=checkedMixedKitCartPage(discovery,scope);
 active.current=equalEvidence(scope,boundary.current);
 const fresh=!!incoming&&!unavailable&&equalEvidence(incoming,seed.current);
 const draft=():MixedKitCartDraft=>({pages:pages.current,selection:Object.entries(cart.current).filter(([,v])=>v!=='').map(([catalog_id,v])=>({catalog_id,quantity:/^[1-9][0-9]*$/.test(v)?Number(v):NaN})),notes:notes.current});
 const [,dispatch,pending]=useActionState(async(previous:number)=>{
  try{
   const mode=operation.current;
   if(!active.current)return previous+1;
   if(mode==='page'){
    const cursor=pages.current.at(-1)?.next_cursor;if(!cursor)return previous+1;
    const result=await loadMixedKitCartPageAction({},mixedKitCartPageForm(boundary.current,cursor));
    const next='page' in result?coherentMixedKitCartPages([...pages.current,result.page],boundary.current):null;
    if(!active.current||!next){blocked.current=true;error.current='Catalog context changed or the next page is unavailable. Your selection was kept, not replaced. Reload before a fresh review.';}
    else pages.current=next;
   }else if(mode==='review'){
    const value=draft(),prepared=prepareMixedKitCartDraft(value);if(prepared.status!=='reviewable'||blocked.current||!fresh)return previous+1;
    taxReview.current??=crypto.randomUUID();
    const result=await reviewMixedKitCartAction({},mixedKitCartReviewForm(value,taxReview.current)),checked=checkedMixedKitCartReview(result.review,prepared);
    if(!active.current||!checked){review.current=null;error.current=result.transport_unavailable===true?'The complete reviewed payload cannot fit this screen’s save transport. No request was created or sent. Your selection was retained; nothing was shortened.':'Current review is unavailable or its exact displayed terms changed. No request was saved.';}
    else{review.current=checked;error.current='';}
   }else if(frozen.current){
    const original=frozen.current;
    if(mode==='save'&&!pinMixedKitCartOriginal(original.scope,window)){error.current='Original navigation could not be verified. Nothing was sent by this attempt; keep this same key and review.';return previous+1;}
    const result=mode==='save'?await registerMixedKitCartAction({},original.form):await inspectMixedKitRequestAction({},mixedKitRequestForm(original.scope));
    const proof=checkedMixedKitRequest(result.document,original.scope);
    if(active.current&&proof&&equalEvidence(proof.request!.review,original.review)){saved.current=proof;uncertain.current=false;error.current='';}
    else{uncertain.current=true;error.current='Original registration outcome is unverified. Keep this account, full review and key; inspect or retry only that original. Do not create a replacement.';}
   }
  }catch{if(frozen.current)uncertain.current=true;else blocked.current=true;error.current='This operation is unverified. Keep the original selection or locked request; no alternate checkout was selected.';}
  finally{busy.current=false;}
  return previous+1;
 },0);
 if(!active.current)return <p role="alert" className="mt-8 rounded-xl border border-amber-500 p-5 text-amber-100">Account or sign-in changed. No cart or original-request controls are available in this boundary.</p>;
 const working=busy.current||pending,original=frozen.current,shown=original?.review??review.current;
 const registration=!original&&shown?preflightMixedKitRegistration(boundary.current,shown):null;
 const run=(mode:typeof operation.current)=>{
  if(!ready||busy.current||pending||saved.current||!active.current||!original&&(!fresh||blocked.current)||['save','read'].includes(mode)&&!frozen.current)return;
  busy.current=true;operation.current=mode;startTransition(()=>dispatch());
 };
 const edit=(fn:()=>void)=>{if(!ready||working||frozen.current||!fresh||blocked.current||!active.current)return;fn();review.current=null;taxReview.current=null;setItemsReviewed(false);setPaymentPending(false);error.current='';redraw(v=>v+1);};
 if(saved.current&&original)return <section role="status" className="mt-8 grid gap-4 rounded-xl border border-emerald-500 bg-slate-900 p-5">
  <h2 className="text-xl font-semibold">{saved.current.request!.base_intent.state==='prepared'?'Review saved — not an order':'Verified original request history'}</h2>
  <p>Exact reviewed total: {usd(original.review.totals.total_cents)}</p><p className="break-all text-xs">Account {original.scope.account_id}<br/>Original request {original.scope.request_id}</p>
  <p>Read the original request separately to review confirmation eligibility or historical status. Registration alone reserves nothing and collects no payment.</p>
  <a className="min-h-12 py-3 text-cyan-200 underline" href={mixedKitRequestUrl(original.scope)}>Open original review and confirmation</a>
 </section>;
 if(!original&&(!seed.current||seed.current.status!=='mixed_cart_context'))return <section role="alert" className="mt-8 rounded-xl border border-amber-500 bg-slate-900 p-5 text-amber-100">
  {seed.current?.status==='not_scoped'?'This account has no reviewed mixed-kit policy. This is not permission to use another checkout.':seed.current?.status==='policy_unavailable'?'The reviewed mixed-kit policy is withdrawn or needs review. No older or global policy was selected.':'Account-scoped catalog discovery is unavailable. No empty successful catalog or alternate checkout was selected.'}
 </section>;
 const selection=draft(),prepared=prepareMixedKitCartDraft(selection),offerings=pages.current.flatMap(p=>p.catalog);
 return <section aria-label="Account-bound mixed-kit cart" className="mt-8 grid min-w-0 gap-5 rounded-xl border border-cyan-700 bg-slate-900 p-4 sm:p-6">
  <div><h2 className="text-xl font-semibold">{pages.current[0]?.account.name}</h2><p className="text-sm text-cyan-200">Minimum one physical kit per order. Mix approved products, strengths and kits of 6, 10 or 12; add further kits one at a time.</p></div>
  {!fresh||blocked.current?<p role="alert" className="text-amber-100">The latest catalog is unavailable or changed. Existing selections and any locked original are retained; no new context was silently adopted.</p>:null}
  {!original?<form method="post" aria-label="Choose mixed kits" onSubmit={e=>e.preventDefault()} className="grid gap-4">
   <fieldset disabled={!ready||working||!fresh||blocked.current} className="grid min-w-0 gap-4">
    {offerings.length===0?<p>No currently eligible packages on this page. This does not prove all inventory is empty.</p>:offerings.map(item=><article key={item.id} className="grid min-w-0 gap-3 rounded-lg border border-slate-600 p-4 sm:grid-cols-[1fr_8rem]">
     <div className="min-w-0 break-words"><h3 className="font-semibold">{item.product_name}</h3><p>{item.variant_name} · Kit of {item.units_per_pack}</p><p className="break-all text-sm text-slate-300">SKU: {item.sku??'Not shown'}<br/>Lot reference: {item.batch_id}</p><p>{usd(item.unit_price_cents)} per physical kit · {item.quantity_available} available</p><p className="text-xs text-slate-300">Approved line maximum: {item.maximum_quantity}. Choose only one lot for each variant.</p>{item.customer_specification?<CustomerProductSpecificationView specification={item.customer_specification}/>:null}</div>
     <label className="grid content-start gap-2 text-sm">Physical kits<input aria-label={`Physical kits for ${item.id}`} type="number" inputMode="numeric" min="1" max={Math.min(item.maximum_quantity,item.quantity_available)} step="1" value={cart.current[item.id]??''} onChange={e=>edit(()=>{cart.current[item.id]=e.target.value;})} className="min-h-12 w-full rounded border border-slate-500 bg-slate-950 px-3 text-slate-100"/></label>
    </article>)}
    <label className="grid gap-2">Order note (optional)<textarea maxLength={500} value={notes.current} onChange={e=>edit(()=>{notes.current=e.target.value;})} className="min-h-24 rounded border border-slate-500 bg-slate-950 p-3"/></label>
   </fieldset>
   {pages.current.at(-1)?.next_cursor?<button type="button" className={secondary} disabled={!ready||working||!fresh||blocked.current} onClick={()=>run('page')}>Load more approved packages</button>:null}
   <p aria-live="polite">{prepared.status==='reviewable'?`Selected ${prepared.items.reduce((sum,it)=>sum+it.quantity,0)} physical kit(s) · Estimated total ${usd(prepared.input.expected_total)}. Review rechecks all terms.`:prepared.status==='below_minimum'?`Add ${prepared.additional_kits_needed} physical kit(s) to reach the one-kit minimum per order.`:'Choose valid quantities from one lot per variant. An empty field leaves a package unselected.'}</p>
   <button type="button" className={button} disabled={!ready||working||!fresh||blocked.current||prepared.status!=='reviewable'} onClick={()=>run('review')}>Get current mixed-kit review</button>
  </form>:<div className="grid gap-2"><h2 className="text-xl font-semibold">{uncertain.current?'Original registration unverified':'Original review locked — not yet an order'}</h2><p className="break-all text-xs">Account {original.scope.account_id}<br/>Original request {original.scope.request_id}</p><p className="text-sm text-amber-100">Keep this exact review and key. Reload opens original-key recovery only, never a replacement cart.</p></div>}
  {shown?<div className="grid gap-4 rounded-lg border border-slate-500 p-4" aria-label="Exact mixed-kit review">
   <h2 className="text-xl font-semibold">Reviewed packages</h2><ul className="grid gap-3">{shown.items.map(it=><li key={it.variant_id} className="min-w-0 break-words">{it.quantity} × {it.product_name} · {it.variant_name} · Kit of {it.units_per_pack}<p className="break-all text-xs text-slate-300">Lot {it.batch_id} · {it.sku}</p><p>{usd(it.quantity*it.unit_price_cents)}</p>{it.customer_specification?<CustomerProductSpecificationView specification={it.customer_specification} historical/>:null}</li>)}</ul>
   <p>Subtotal {usd(shown.totals.subtotal_cents)} · Shipping {usd(shown.totals.shipping_cents)} · Tax {usd(shown.totals.tax_cents)}</p><p className="font-semibold">Reviewed total: {usd(shown.totals.total_cents)}</p><p className="whitespace-pre-wrap break-words">Note: {shown.input.notes??'None'}</p>
   {!original?<form method="post" onSubmit={e=>e.preventDefault()} className="grid gap-3">
    {registration?.status!=='ready'?<p role="alert" className="text-amber-100">This complete review cannot be prepared within the save transport. No request has been created and nothing was shortened. Your selection is retained for a fresh review.</p>:null}
    <fieldset disabled={!ready||working||!fresh||blocked.current} className="grid gap-3">
     <label className="flex min-h-11 gap-3"><input type="checkbox" checked={itemsReviewed} onChange={e=>setItemsReviewed(e.target.checked)}/>I reviewed these exact packages, lot references, quantities and total.</label>
     <label className="flex min-h-11 gap-3"><input type="checkbox" checked={paymentPending} onChange={e=>setPaymentPending(e.target.checked)}/>Saving registers a review only, with no reservation or payment. Order confirmation is separate.</label>
    </fieldset>
    <button type="button" className={button} disabled={!ready||working||!fresh||blocked.current||!itemsReviewed||!paymentPending||registration?.status!=='ready'} onClick={()=>{
     if(!ready||working||busy.current||!active.current||!fresh||blocked.current||!itemsReviewed||!paymentPending||!review.current||frozen.current)return;
     try{const r=structuredClone(review.current),transport=preflightMixedKitRegistration(boundary.current,r);
      if(transport.status!=='ready'){error.current='The complete review cannot be prepared within the save transport. No request was created, shortened or sent.';redraw(v=>v+1);return;}
      const s={...boundary.current,request_id:crypto.randomUUID()};frozen.current={scope:s,review:r,form:mixedKitFreshRegistrationForm(s,r,transport.serialized_transport)};
      if(!pinMixedKitCartOriginal(s,window))error.current='Original navigation could not be verified. Nothing was sent; keep this same key and review.';
     }catch{blocked.current=true;error.current='Could not lock an original request safely. No save was sent.';}redraw(v=>v+1);
    }}>Lock reviewed request</button>
   </form>:<div className="flex flex-wrap gap-3"><button type="button" className={button} disabled={!ready||working} onClick={()=>run('save')}>{uncertain.current?'Retry original registration':'Save original review'}</button><button type="button" className={secondary} disabled={!ready||working} onClick={()=>run('read')}>Check original registration</button><a href={mixedKitRequestUrl(original.scope)} target="_blank" rel="noopener noreferrer" className="min-h-12 py-3 text-cyan-200 underline">Open original request in another tab</a></div>}
  </div>:null}
  {error.current?<p role="alert" className="text-amber-100">{error.current}</p>:null}
  <p className="text-xs text-slate-300">Availability is not a reservation. No payment is collected here and no shipping permission is granted. Policy, stock, price and access are rechecked by the server.</p>
 </section>;
}
