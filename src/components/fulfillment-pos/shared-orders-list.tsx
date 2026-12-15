import Link from 'next/link';
import {listSharedPosOrders} from '@/lib/fulfillment-pos/shared-sales-data';
export async function SharedOrdersList({tenant}:{tenant:string}){
 const rows=await listSharedPosOrders(tenant);
 const money=(c:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100);
 return <section className="min-w-0 rounded-xl border border-slate-700 bg-slate-900 p-5 text-slate-100"><h2 className="text-xl font-semibold">Shared-warehouse orders</h2>
  <p className="mt-2 text-sm text-slate-300">Latest 50 staff-issued orders. Payment and warehouse status are read separately from the original invoice.</p>
  {rows===null?<p role="alert" className="mt-4">Current shared-warehouse orders could not be verified.</p>:rows.length===0?<p className="mt-4">No staff-issued shared-warehouse orders.</p>:<ul className="mt-4 grid gap-3">{rows.map(({invoice,state})=><li key={invoice.order_id} className="min-w-0 rounded-lg border border-slate-700 p-4">
   <Link href={`/fulfillment/${tenant}/orders/${invoice.order_id}`} className="block min-h-11 break-words font-semibold text-cyan-200 underline">{invoice.invoice_number} · {invoice.request_input.customer_name} · {money(invoice.total_cents)}</Link>
   <p className="break-words text-sm">{state?`Payment: ${state.payment_status.replaceAll('_',' ')} · Order: ${state.order_status.replaceAll('_',' ')}`:'Current status unavailable'}</p>
   {invoice.lines.some(l=>l.backorder)?<p className="mt-2 text-sm text-amber-200">Includes a backordered line.</p>:null}
  </li>)}</ul>}
 </section>;
}
