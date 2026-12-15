'use client';
import {useActionState,useEffect,useState} from 'react';
import {assemblyAction} from './actions';
import type {SharedStockDocument,SharedStockOffer} from '@/lib/customer-portal/shared-stock-checkout';

const money=(cents:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
const button='min-h-11 rounded bg-cyan-300 px-4 font-semibold text-slate-950 disabled:opacity-50';
const statusText={awaiting_assembly:'Stock held — awaiting assembly',awaiting_quality_review:'Awaiting quality and lot review',
 assembly_hold_changed:'Stock needs review',confirmed:'Order confirmed',cancelled:'Order cancelled'};
export function AssemblyCheckout({account,request,actor,offers,original,payment}:{account:string;request:string;actor:string;offers?:SharedStockOffer[];original?:SharedStockDocument;payment?:{test:boolean;liveProvider?:string}}){
 const [state,action,pending]=useActionState(assemblyAction,{});
 const [locked,setLocked]=useState(true),[retained,setRetained]=useState(original);
 const storageKey=`assembly-order:${actor}:${account}:${request}`;
 useEffect(()=>{try{setLocked(sessionStorage.getItem(storageKey)==='held');}catch{setLocked(true);}},[storageKey]);
 useEffect(()=>{if(state.document)setRetained(state.document);},[state.document]);
 const document=state.document??retained,review=state.review;
 const freeze=()=>{try{sessionStorage.setItem(storageKey,'held');}catch{/* The URL still identifies the original request. */}};
 return <section className="grid gap-4 rounded-xl border border-slate-700 bg-slate-900 p-5">
  <p className="break-all text-xs text-slate-300">Original request: {request}</p>
  {state.error?<p role="alert" className="text-amber-100">{state.error}</p>:null}
  <form action={action} className="grid gap-4">
   <input type="hidden" name="account" value={account}/><input type="hidden" name="request" value={request}/><input type="hidden" name="actor" value={actor}/>
   {document?<>
    <h2 role="status" className="text-xl font-semibold">{statusText[document.status]}</h2>
    {document.order_number?<p>Order {document.order_number} · Payment {document.payment_status}</p>:null}
    <p>Reviewed total: {money(document.review.total_cents)}</p>
    <p className="text-sm text-slate-300">Payment verification is separate. An unpaid order cannot be packed or shipped.</p>
    {document.can_confirm&&document.status==='awaiting_quality_review'?<button className={button} name="operation" value="confirm" disabled={pending}>Confirm unpaid order</button>:null}
    {payment?.liveProvider&&document.live_payment_provider===payment.liveProvider&&document.status==='confirmed'&&document.payment_status==='pending'?<>
      <p className="text-sm text-slate-300">After starting payment, contact staff if you need to cancel.</p>
      <button className={button} name="operation" value="pay-live" disabled={pending}>{document.live_payment_started?'Resume Stripe payment':'Pay with Stripe'}</button>
    </>:null}
    {payment?.test&&!document.live_payment_provider&&!document.live_payment_started&&document.status==='confirmed'&&document.payment_status==='pending'?<>
      <p className="text-sm text-slate-300">After starting test payment, contact staff if you need to cancel.</p>
      <button className={button} name="operation" value="pay" disabled={pending}>{document.test_payment_started?'Resume Stripe test payment':'Pay with Stripe test card'}</button>
    </>:null}
    {document.can_cancel&&document.status==='confirmed'?<button className={button} name="operation" value="cancel" disabled={pending}>Cancel unpaid order</button>:null}
   </>:locked||state.uncertain?<p role="status">Keep this original reference. Check its status before creating another request.</p>:review?<>
    <h2 className="text-xl font-semibold">Review kit request</h2>
    <ul>{review.lines.map(line=><li key={line.variant_id}>{line.quantity} × {line.sku} · Kit of {line.size} · {money(line.unit_price_cents*line.quantity)}</li>)}</ul>
    <p>Total with shipping and tax: {money(review.total_cents)}</p>
    <p>Stock is checked and held when you send this request. You can confirm the order after the warehouse assembles and reviews the kits.</p>
    <input type="hidden" name="review" value={JSON.stringify(review)}/>
    <button className={button} name="operation" value="hold" disabled={pending} onClick={freeze}>Hold stock for assembly</button>
   </>:offers?.length?<>
    <p>Choose at least one kit. Stock is checked when you request a hold.</p>
    {offers.map(offer=><label key={offer.variant_id} className="grid gap-2 rounded border border-slate-700 p-3">
     {offer.name} · {offer.sku} · Kit of {offer.size} · {money(offer.unit_price_cents)}
     <input className="min-h-11 rounded border border-slate-600 bg-slate-950 px-3" name={`pack:${offer.variant_id}`} type="number" min={0} max={offer.maximum_quantity} defaultValue={0}/>
    </label>)}
    <button className={button} name="operation" value="review" disabled={pending}>Review selected kits</button>
   </>:<p>No reviewed assembly offers are available.</p>}
   <button className="min-h-11 rounded border border-slate-500 px-4 text-cyan-200" name="operation" value="read" disabled={pending}>Check original request</button>
  </form>
 </section>;
}
