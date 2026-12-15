import Link from 'next/link';
import {notFound} from 'next/navigation';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {getFulfillmentSession} from '@/lib/fulfillment-operations/data';
import {OrderInvoice} from '@/lib/fulfillment-operations/invoice-contracts';
import {InvoiceComposer} from './composer';
export const dynamic='force-dynamic';
export default async function InvoicePage({params}:{params:Promise<{tenantId:string;orderId:string}>}){
 const{tenantId,orderId}=await params;if(![tenantId,orderId].every(v=>z.uuid().safeParse(v).success))notFound();
 const{client}=await getFulfillmentSession();const r=await client.rpc('read_fulfillment_order_invoice',{p_tenant:tenantId,p_order:orderId});if(r.error?.code==='42501')notFound();
 const parsed=OrderInvoice.safeParse(r.data);const valid=!r.error&&parsed.success&&parsed.data.tenant_id===tenantId&&parsed.data.order_id===orderId;
 return <main className="mx-auto max-w-4xl p-4 sm:p-6 print:max-w-none print:p-0"><Link href={`/fulfillment/${tenantId}/orders`} className="mb-5 inline-flex min-h-11 items-center text-cyan-200 underline print:hidden">Back to orders</Link>{valid&&parsed.success?<InvoiceComposer initial={parsed.data} request={randomUUID()}/>:<section className="rounded-xl border border-slate-700 bg-slate-900 p-6"><h1 className="text-2xl font-semibold">Invoice unavailable</h1><p className="mt-3">The saved order details need review, or invoice setup is not available yet. No invoice was issued.</p></section>}</main>;
}
