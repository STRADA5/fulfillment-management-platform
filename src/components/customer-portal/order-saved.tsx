'use client';
import type {CustomerOrderConfirmation} from '@/lib/customer-portal/order-confirmation-contracts';
import {CustomerProductSpecificationView} from './product-specification';
const usd=(v:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v/100);
export function CustomerOrderSavedView({saved}:{saved:CustomerOrderConfirmation}){
 return <section role="status" aria-label="Verified order confirmation" className="mt-8 grid min-w-0 gap-4 rounded-xl border border-emerald-500 bg-slate-900 p-5">
  <h2 className="text-xl font-semibold text-emerald-200">Order saved: {saved.snapshot.order_number}</h2>
  <ul className="grid gap-2">{saved.payload.lines.map(line=><li key={line.variant_id} className="flex flex-wrap justify-between gap-2"><span className="min-w-0 break-words">{line.quantity} × {line.product_name} · {line.variant_name} <span className="break-all text-slate-300">{line.sku}</span></span><span>{usd(line.total_cents)}</span>{line.customer_specification?<CustomerProductSpecificationView specification={line.customer_specification} historical/>:null}</li>)}</ul>
  <p className="font-semibold">Original order total: {usd(saved.snapshot.total_cents)}</p>
  <p className="text-sm text-amber-100">Historical submission confirmation: payment was pending and fulfillment was on payment review. This is not proof of current payment, stock, packing or permission to ship. Check recent orders for current status.</p>
  <details className="text-sm"><summary className="min-h-11 cursor-pointer py-3">Original order evidence</summary><p className="break-all">Account {saved.account_id}<br/>Request {saved.request_id}<br/>Order {saved.order_id}<br/>Recorded {saved.created_at}</p></details>
  <a className="min-h-11 py-3 text-cyan-200 underline" href={`/order?account=${saved.account_id}&portal=${encodeURIComponent(saved.payload.portal)}#recent-orders`}>View recent orders</a>
  <a className="min-h-11 py-3 text-cyan-200 underline" href={`/order/requests?account=${saved.account_id}&request=${saved.request_id}`}>Open original saved request</a>
  <a className="min-h-11 py-3 text-cyan-200 underline" href={`/order/cancellations?account=${saved.account_id}&order=${saved.order_id}`}>Read cancellation evidence for this order</a>
  <a className="min-h-11 py-3 text-cyan-200 underline" href={`/order?account=${saved.account_id}&portal=${encodeURIComponent(saved.payload.portal)}`}>Start another order</a>
 </section>;
}
