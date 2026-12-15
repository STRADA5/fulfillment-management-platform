'use client';
import {useRef,useState} from 'react';
import type {CustomerPortal} from '@/lib/customer-portal/contracts';
import {prepareCustomerCancellation,type CustomerCancellationReview} from '@/lib/customer-portal/cancellation-review';
import {CustomerCancellationController} from './cancellation';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
export function CustomerOrders({actorId,portal}:{actorId:string;portal:CustomerPortal|null}){
 const ready=useFormReady(),chosen=useRef(false),[review,setReview]=useState<CustomerCancellationReview|null>(null),account=portal?.account;
 const usable=portal?.status==='ready'&&account,usd=(v:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v/100);
 if(!usable&&!review)return null;
 return <section id="recent-orders" className="mt-10"><h2 className="text-xl font-semibold">Your recent orders</h2>
  {review?<CustomerCancellationController key={review.requestId} actorId={actorId} review={review} unavailable={!usable} onKeep={()=>{chosen.current=false;setReview(null);}}/>:null}
  {usable?<><a className="inline-block min-h-12 py-3 text-cyan-200 underline" href={`/order/cancellations?account=${account.id}`}>Find original cancellation evidence</a>
   <div className="mt-4 grid gap-3">{portal.orders.map(order=><article key={order.id} className="flex min-w-0 flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-700 bg-slate-900 p-4">
    <div className="min-w-0"><h3 className="break-words font-semibold">{order.order_number}</h3><p className="mt-1 text-sm text-slate-300">{order.backordered?'Backordered · awaiting stock':order.status.replaceAll('_',' ')} · payment {order.payment_status.replaceAll('_',' ')}</p><p className="mt-1 text-xs text-slate-400">{new Date(order.created_at).toLocaleDateString('en-US',{timeZone:'UTC'})}</p></div>
    <p className="font-semibold">{account.currency==='USD'?usd(order.total_cents):'Order total unavailable for this currency'}</p>
    <div className="flex flex-wrap gap-3">{order.backorder_request_id?<a className="min-h-12 py-3 text-sm text-cyan-200 underline" href={`/order/backorders?account=${account.id}&request=${order.backorder_request_id}`}>Open backorder</a>:order.status==='awaiting_payment'&&order.payment_status==='pending'&&account.currency==='USD'?<button type="button" disabled={!ready||!!review} className="min-h-12 rounded border border-cyan-400 px-3 text-sm text-cyan-100 disabled:opacity-40" onClick={()=>{if(!ready||chosen.current)return;const r=prepareCustomerCancellation(portal,actorId,order.id,crypto.randomUUID());if(r){chosen.current=true;setReview(r);}}}>Review cancellation</button>:null}
     <a className="min-h-12 py-3 text-sm text-cyan-200 underline" href={`/order/cancellations?account=${account.id}&order=${order.id}`}>Read cancellation evidence</a></div>
   </article>)}{!portal.orders.length?<p className="text-sm text-slate-400">No orders yet.</p>:null}</div>
  </>:null}
 </section>;
}
