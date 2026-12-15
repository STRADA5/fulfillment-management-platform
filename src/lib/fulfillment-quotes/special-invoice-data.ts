import 'server-only';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {SpecialInvoiceReceipt} from './special-invoices';
export class SpecialInvoiceUnavailable extends Error{constructor(public reason:'denied'|'unavailable'){super('Special invoice unavailable.');}}
export async function readSpecialInvoice(tenant:string,invoice:string){
 z.uuid().parse(tenant);z.uuid().parse(invoice);const {client}=await getFulfillmentAccessSession();
 const r=await client.rpc('read_fulfillment_special_invoice',{p_tenant:tenant,p_invoice:invoice,p_request:null});
 const p=SpecialInvoiceReceipt.safeParse(r.data);
 if(r.error||!p.success||p.data.tenant_id!==tenant||p.data.invoice_id!==invoice)throw new SpecialInvoiceUnavailable(r.error?.code==='42501'?'denied':'unavailable');
 return p.data;
}
export async function listSpecialInvoices(tenant:string,query=''){
 z.uuid().parse(tenant);z.string().max(100).parse(query);const {client}=await getFulfillmentAccessSession();
 const r=await client.rpc('list_fulfillment_special_invoices',{p_tenant:tenant,p_query:query});
 const p=SpecialInvoiceReceipt.array().max(50).safeParse(r.data);
 if(r.error||!p.success||p.data.some(i=>i.tenant_id!==tenant)||new Set(p.data.map(i=>i.invoice_id)).size!==p.data.length)throw new SpecialInvoiceUnavailable(r.error?.code==='42501'?'denied':'unavailable');
 return p.data;
}
