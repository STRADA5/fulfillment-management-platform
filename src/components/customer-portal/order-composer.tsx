"use client";

import Image from "next/image";
import { startTransition, useActionState, useMemo, useRef, useState } from "react";
import { registerCustomerOrderIntentAction } from "@/app/order/intent-actions";
import {prepareCustomerTaxReviewAction} from "@/app/order/tax-actions";
import {applyCustomerTaxReview} from "@/lib/fulfillment-tax/customer-review";
import type {CustomerOrderIntentState} from '@/lib/customer-portal/order-intent-contracts';
import {CustomerOrderRequest} from './order-request';
import { customerItemLabel as label, customerOrderForm, prepareCustomerOrderReview, type CustomerOrderReview, type ReadyCustomerPortal } from "@/lib/customer-portal/order-review";
import { customerLineTotal, customerQuantityValid, customerCartTotals } from "@/lib/customer-portal/pricing";
import { useFormReady } from "@/lib/fulfillment-inventory/use-form-ready";
import {CustomerProductSpecificationView} from './product-specification';
import type {CustomerCheckoutMode} from '@/lib/customer-portal/checkout-mode-contracts';

const button="min-h-12 rounded bg-cyan-300 px-4 py-3 font-bold text-slate-950 disabled:cursor-not-allowed disabled:opacity-40";
const usd=(cents:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
export {CustomerOrderSavedView} from './order-saved';

export function CustomerOrderComposer({ portal, actorId, freshCheckout='unavailable' }: { portal: ReadyCustomerPortal|null; actorId:string; freshCheckout?:CustomerCheckoutMode }) {
  const [cart, setCart] = useState<Record<string, number>>({});
  const [notes,setNotes]=useState(''),[review,setReview]=useState<CustomerOrderReview|null>(null),[error,setError]=useState(''),[taxPrepared,setTaxPrepared]=useState(false);
  const prepared=useRef<CustomerOrderReview|null>(null),busy=useRef(false),ready=useFormReady();
  const [returned,dispatch,pending]=useActionState(async():Promise<CustomerOrderIntentState>=>{
   const original=prepared.current;
   if(!original){busy.current=false;return {error:'Review the order first.'};}
   try{
    const calculated=await prepareCustomerTaxReviewAction(customerOrderForm(original.input));
    if(!calculated.review)return {error:calculated.error??'Tax could not be confirmed. Keep this original review.',uncertain:true};
    const reviewed=applyCustomerTaxReview(original,calculated.review);
    if(!reviewed)return {error:'Products, prices or delivery details changed. This review was not registered. Check the original request before preparing another.',uncertain:true};
    prepared.current=reviewed;setReview(reviewed);setTaxPrepared(true);
    return await registerCustomerOrderIntentAction({},customerOrderForm(reviewed.input));
   }catch{return {uncertain:true,error:'The review save is unverified. Keep its original reference and check saved requests; do not create a replacement.'};}
   finally{busy.current=false;}
  },{});
  const displayedProducts = useMemo(() => (portal?.catalog??[]).filter(item => Math.min(item.maximum_quantity, item.quantity_available) >= item.minimum_quantity), [portal?.catalog]);
  if(review&&!taxPrepared)return <section className="mt-6 grid gap-4 rounded-xl border border-slate-700 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Checking your order</h2><p role="status">{pending?'Calculating final tax. No order or payment has been created.':returned.error??'Keep this review while its tax is checked.'}</p><p className="break-all text-xs text-slate-400">Review reference: {review.input.requestId}</p><button type="button" className={button} disabled={!ready||pending} onClick={()=>{if(busy.current)return;busy.current=true;startTransition(()=>dispatch());}}>Check this same review</button></section>;
  if(review)return <CustomerOrderRequest key={review.input.requestId} actorId={actorId} accountId={review.input.accountId} requestId={review.input.requestId} original={review} registration={returned} pendingRegistration={pending} unavailable={!portal}/>;
  if(!portal)return null;
  if(portal.account.currency!=='USD')return <p role="alert" className="mt-8 rounded-xl border border-amber-500 p-5 text-amber-100">Ordering is unavailable for this account currency. No prices have been converted or substituted.</p>;
  // Keep this component/key mounted: a current mode change must not replace a
  // frozen standard review, its original-key retry, or its independent proof.
  if(freshCheckout!=='standard')return <section aria-label="Account checkout selection" className="mt-8 grid gap-3 rounded-xl border border-slate-700 bg-slate-900 p-5">
    {freshCheckout==='mixed'?<><h2 className="text-xl font-semibold">Reviewed mixed-kit ordering</h2><p>Minimum one physical kit per order across approved products, strengths and kits of six, ten or twelve; additional kits one at a time. Current package, price, stock and access checks still apply.</p><p className="text-sm text-amber-100">If an earlier request is unresolved, recover that original request instead of opening a replacement cart.</p><a className="min-h-12 py-3 font-semibold text-cyan-200 underline" href={`/order/mixed?account=${portal.account.id}&start=yes`}>Open account mixed-kit cart</a></>:<p role="alert" className="text-amber-100">The current account checkout policy is unavailable, withdrawn or needs review. No standard or alternate cart was selected. Keep any original request and use its saved-request recovery; do not create a replacement.</p>}
  </section>;
  const money = usd;
  const catalog=portal.catalog;
  const items = portal.catalog.filter(item => (cart[item.id] ?? 0) > 0);
  const subtotal = items.reduce((sum, item) => sum + customerLineTotal(item, cart[item.id]), 0);
  const totals = customerCartTotals(items,cart,portal.account.shipping_cents,portal.account.tax_basis_points);
  const lines = items.map(item => ({ variant_id: item.variant_id, batch_id: item.batch_id, quantity: cart[item.id] }));
  const valid = items.length > 0 && items.every(item => customerQuantityValid(item, cart[item.id])) && totals.total <= 2000000000;

  function setQuantity(item: ReadyCustomerPortal["catalog"][number], next: number) {
    if(!ready||busy.current)return;
    const quantity = Number.isFinite(next) ? Math.max(0, next) : 0;
    setCart(current => {
      const updated = { ...current };
      // One lot per product in a checkout keeps organization kit pricing exact.
      for (const other of catalog) if (other.variant_id === item.variant_id && other.id !== item.id) delete updated[other.id];
      if (quantity === 0) delete updated[item.id]; else updated[item.id] = quantity;
      return updated;
    });
  }
  return <section className="mt-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
    <fieldset disabled={!ready} className="min-w-0">
      <h2 className="text-xl font-semibold">Available products</h2>
      <p className="mt-1 text-sm text-slate-300">Your approved prices and inventory are checked again when you submit.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {displayedProducts.map(item => {
          const quantity = cart[item.id] ?? 0;
          const maximum = Math.min(item.maximum_quantity, item.quantity_available);
          return <article key={item.id} className="rounded-xl border border-slate-700 bg-slate-900/60 p-4">
            <div className="flex gap-3">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-800">{item.image_url ? <Image src={item.image_url} alt="" width={64} height={64} className="h-full w-full object-contain" /> : <span className="text-xs text-slate-400">No image</span>}</div>
              <div className="min-w-0"><h3 className="break-words font-semibold">{label(item)}</h3><p className="mt-1 break-all text-xs text-slate-400">{item.sku ?? ""}</p><p className="mt-1 text-sm">{money(item.individual_cents ?? item.unit_price_cents)} each{item.kit_cents !== null ? ` · ${money(item.kit_cents)} per 10` : ""}</p></div>
            </div>
            {item.customer_specification?<CustomerProductSpecificationView specification={item.customer_specification}/>:null}
            <p className="mt-3 text-xs text-slate-400">Minimum {item.minimum_quantity} · increments of {item.quantity_increment} · maximum {maximum}</p>
            {item.price_tiers.length ? <p className="mt-1 text-xs text-cyan-200">{item.price_tiers.map(tier => `${tier.minimum_quantity}+ at ${money(tier.unit_price_cents)} each`).join(" · ")}</p> : null}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              {quantity ? <><div className="flex items-center gap-1">
                <button type="button" className="min-h-11 min-w-11 rounded border border-slate-600" onClick={() => setQuantity(item, quantity <= item.minimum_quantity ? 0 : quantity - item.quantity_increment)} aria-label={`Remove ${label(item)}`}>−</button>
                <input className="h-11 w-16 rounded border border-slate-600 bg-slate-950 text-center" type="number" min={item.minimum_quantity} max={maximum} step={item.quantity_increment} value={quantity} onChange={event => setQuantity(item, Number(event.target.value))} aria-label={`${label(item)} quantity`} aria-invalid={!customerQuantityValid(item, quantity)} />
                <button type="button" className="min-h-11 min-w-11 rounded border border-slate-600 disabled:opacity-40" onClick={() => setQuantity(item, quantity + item.quantity_increment)} disabled={quantity + item.quantity_increment > maximum} aria-label={`Add ${label(item)}`}>+</button>
              </div><button type="button" className="min-h-11 px-2 text-sm text-cyan-200" onClick={() => setQuantity(item, 0)}>Remove</button></> : <button type="button" className="min-h-11 rounded bg-cyan-300 px-4 text-sm font-bold text-slate-950" onClick={() => setQuantity(item, item.minimum_quantity)}>Add</button>}
              {quantity > 0 ? <span className="font-semibold">{money(customerLineTotal(item, quantity))}</span> : null}
            </div>
            {quantity > 0 && !customerQuantityValid(item, quantity) ? <p role="alert" className="mt-2 text-sm text-amber-200">Choose a quantity within the minimum, increment and maximum shown above.</p> : null}
          </article>;
        })}
      </div>
      {!displayedProducts.length ? <p className="mt-4 rounded-xl border border-amber-500/50 bg-amber-950/30 p-4 text-sm text-amber-100">No products are currently available to order. Try again later or contact the business.</p> : null}
    </fieldset>
    <form method="post" aria-label="Prepare customer order" onSubmit={event=>{
      event.preventDefault();if(!ready||pending||busy.current||prepared.current)return;
      const chosen=prepareCustomerOrderReview(portal,cart,notes,actorId,crypto.randomUUID());
      if(!chosen){setError('Choose valid whole package quantities and review the exact current account and total. Nothing was submitted.');return;}
      prepared.current=chosen;busy.current=true;setReview(chosen);setError('');startTransition(()=>dispatch());
    }} className="grid min-w-0 gap-4 rounded-xl border border-slate-700 bg-slate-900 p-5 lg:sticky lg:top-8">
      <input type="hidden" name="orderIntent" value="product_purchase" />
      <input type="hidden" name="actorId" value={actorId} />
      <input type="hidden" name="accountId" value={portal.account.id} />
      <input type="hidden" name="portal" value={portal.portal?.slug ?? ""} />
      <input type="hidden" name="expectedTotal" value={totals.total} />
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      <h2 className="text-lg font-semibold">Your order</h2>
      <p className="text-sm font-semibold text-cyan-200">Product purchase</p>
      <div className="grid gap-3 border-y border-slate-700 py-4">
        {items.map(item => <div key={item.id} className="flex justify-between gap-3 text-sm"><span>{cart[item.id]} × {label(item)}</span><span className="shrink-0">{money(customerLineTotal(item, cart[item.id]))}</span></div>)}
        {!items.length ? <p className="text-sm text-slate-400">Add a product to begin.</p> : null}
        <div className="mt-2 grid gap-2 border-t border-slate-700 pt-3 text-sm">
          <div className="flex justify-between"><span>Subtotal</span><span>{money(totals.subtotal)}</span></div>
          <div className="flex justify-between"><span>Shipping</span><span>{money(totals.shipping)}</span></div>
          <div className="flex justify-between"><span>Tax</span><span>Calculated at review</span></div>
          <div className="flex justify-between text-lg font-semibold"><span>Before tax</span><span>{money(totals.subtotal+totals.shipping)}</span></div>
        </div>
      </div>
      <label className="grid gap-1 text-sm">Order note (optional)<textarea name="notes" maxLength={500} disabled={!ready} value={notes} onChange={event=>setNotes(event.target.value)} className="min-h-20 rounded border border-slate-600 bg-slate-950 p-2" /></label>
      <p className="text-xs leading-relaxed text-slate-300">Review saves a recoverable request, not an order or stock reservation. Confirm separately to place the order. No payment is collected here; fulfillment requires payment verification.</p>
      {error?<p role="alert" className="text-amber-100">{error}</p>:null}
      <button type="submit" disabled={!ready||!valid} className={button}>Review order</button>
    </form>
  </section>;
}
