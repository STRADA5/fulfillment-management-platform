import Link from 'next/link';
import {listSharedPosSales} from '@/lib/fulfillment-pos/shared-sales-data';
export async function SharedSalesList({clientId}:{clientId:string}){
 const sales=await listSharedPosSales(clientId);
 return <section aria-label="Shared warehouse invoices" className="mt-7 rounded-xl border border-slate-700 bg-slate-900 p-5 text-slate-100"><h2 className="text-xl font-semibold">Shared warehouse invoices</h2><p className="mt-3 text-sm text-slate-300">Saved standard-price invoices and their unpaid order records. Customer payment is verified separately.</p>
  {sales===null?<p role="alert" className="mt-4 text-amber-200">Saved shared warehouse invoices could not be verified.</p>:!sales.length?<p className="mt-4">No shared warehouse invoices have been issued.</p>:<ul className="mt-4 grid gap-3">{sales.map(s=><li key={s.sale_id}><Link className="block min-h-11 rounded-lg border border-slate-700 p-4 text-cyan-200" href={`/fulfillment/shared-sales/${s.sale_id}?client=${clientId}`}><span className="break-words font-semibold">{s.invoice_number} · {s.request_input.customer_name}</span><span className="mt-2 block text-sm">${(s.total_cents/100).toFixed(2)} · Issued unpaid · {s.lines.some(l=>l.backorder)?'Contains backordered items':'Source packages held at issue'}</span></Link></li>)}</ul>}
 </section>;
}
