import Link from 'next/link';
import {notFound} from 'next/navigation';
import {z} from 'zod';
import {readSharedPosOrder} from '@/lib/fulfillment-pos/shared-sales-data';
import {blendDisplayName} from '@/lib/fulfillment-inventory/blend-display';
import {packLabel} from '@/lib/fulfillment-inventory/packs';
export const dynamic='force-dynamic';
export default async function SharedWarehouseOrder({params}:{params:Promise<{tenantId:string;orderId:string}>}){
 const p=z.object({tenantId:z.uuid(),orderId:z.uuid()}).safeParse(await params);if(!p.success)notFound();
 const saved=await readSharedPosOrder(p.data.tenantId,p.data.orderId);
 if(!saved)return <main className="mx-auto grid max-w-4xl gap-5 p-5 text-slate-100"><h1 className="text-2xl font-semibold">Order unavailable</h1><p role="alert">This shared-warehouse order could not be verified for your current business access. No stock or payment outcome is assumed.</p><Link className="min-h-11 text-cyan-200 underline" href={`/fulfillment/${p.data.tenantId}/orders`}>Orders</Link></main>;
 const{invoice,state}=saved,money=(c:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100);
 return <main className="mx-auto grid max-w-4xl gap-5 p-4 text-slate-100 sm:p-7">
  <nav className="flex flex-wrap gap-5"><Link className="min-h-11 text-cyan-200 underline" href={`/fulfillment/${invoice.client_id}/orders`}>Orders</Link><Link className="min-h-11 text-cyan-200 underline" href={`/fulfillment/shared-sales/${invoice.sale_id}?client=${invoice.client_id}`}>Open invoice</Link></nav>
  <header><p>{invoice.company_name}</p><h1 className="mt-3 text-3xl font-semibold">Order · {invoice.invoice_number}</h1><p className="mt-3 break-words">{invoice.request_input.customer_name} · {money(invoice.total_cents)}</p></header>
  <section className="grid gap-3 rounded-xl border border-slate-700 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Payment and fulfillment</h2>
   {state?<><p>Payment: {state.payment_status.replaceAll('_',' ')} · Order: {state.order_status.replaceAll('_',' ')}</p><p>{state.cancelled?'This order is cancelled.':state.payment_status==='pending'?'Payment has not been confirmed. Issuing an invoice is separate from receiving payment.':'Payment and warehouse release remain separate checks.'}</p></>:<p role="alert">Current payment and warehouse status could not be verified.</p>}
  </section>
  <section className="grid gap-3"><h2 className="text-xl font-semibold">Products and quantities</h2>{invoice.lines.map((line,index)=><article key={index} className="rounded-xl border border-slate-700 bg-slate-900 p-5">
   <h3 className="break-words font-semibold">{blendDisplayName(line.name,line.source_code)} · {line.specification}</h3><p className="mt-2">{packLabel(line.units_per_pack)} × {line.quantity} · {line.quantity*line.units_per_pack} individual items · {money(line.line_total_cents)}</p>
   <p className="mt-2 text-sm">{line.backorder?'Entire line backordered. Existing available singles were not taken for this line.':'Source stock was held at issue. Physical assembly and quality review are tracked separately below.'}</p>
  </article>)}</section>
  {state?<section className="grid gap-3 rounded-xl border border-slate-700 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Warehouse work</h2>
   {state.stock_work.length?<ul className="grid gap-2">{state.stock_work.map((work,index)=><li key={work.hold_id}>Stock group {index+1}: {work.phase==='awaiting_assembly'?'Held for physical assembly':work.phase==='awaiting_inspection'?'Waiting for independent inspection':work.phase==='inspected'?'Independent inspection recorded':work.phase==='allocated'?'Reviewed stock allocated':work.phase==='released'?'Untouched stock released':'Work closed'}</li>)}</ul>:<p>No physical source packages were held.</p>}
   {state.stock_work.length?<Link className="min-h-11 text-cyan-200 underline" href="/fulfillment/shared-stock-work">Open warehouse work</Link>:null}
  </section>:null}
 </main>;
}
