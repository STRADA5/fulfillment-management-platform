import 'server-only';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {QuoteInvoiceEntry,QuoteInvoiceRecord} from './invoice-contracts';
export class QuoteInvoiceUnavailable extends Error{constructor(public reason:'denied'|'unavailable'){super('Invoice could not be verified.');}}
export async function readQuoteInvoice(tenant:string,invoice:string){
 z.uuid().parse(tenant);z.uuid().parse(invoice);const {client}=await getFulfillmentAccessSession();
 const r=await client.rpc('read_fulfillment_quote_invoice',{p_tenant:tenant,p_invoice:invoice});
 if(r.error)throw new QuoteInvoiceUnavailable(r.error.code==='42501'?'denied':'unavailable');
 const p=QuoteInvoiceRecord.safeParse(r.data);if(!p.success||p.data.tenant_id!==tenant||p.data.invoice_id!==invoice)throw new QuoteInvoiceUnavailable('unavailable');return p.data;
}
export async function listQuoteInvoices(tenant:string){
 z.uuid().parse(tenant);const {client}=await getFulfillmentAccessSession();
 const r=await client.rpc('list_fulfillment_quote_invoices',{p_tenant:tenant});
 if(r.error)throw new QuoteInvoiceUnavailable(r.error.code==='42501'?'denied':'unavailable');
 const p=QuoteInvoiceEntry.array().max(50).safeParse(r.data);if(!p.success||p.data.some(v=>v.tenant_id!==tenant)||new Set(p.data.map(v=>v.invoice_id)).size!==p.data.length)throw new QuoteInvoiceUnavailable('unavailable');return p.data;
}
