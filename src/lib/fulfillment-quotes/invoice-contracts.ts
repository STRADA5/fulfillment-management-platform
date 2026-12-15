import {z} from 'zod';
import {ClientQuoteReceipt} from './contracts';
const cents=z.number().int().min(0).max(2000000000);
export const QuoteInvoiceSummary=z.object({invoice_id:z.uuid(),invoice_number:z.string().regex(/^SFI-[0-9]{8}$/),issued_at:z.iso.datetime({offset:true}),total_cents:cents,payment_status:z.literal('unpaid'),tax_status:z.literal('requires_review'),payment_ready:z.literal(false),invoice_status:z.enum(['active','superseded'])});
export const PublicQuoteInvoice=QuoteInvoiceSummary.omit({invoice_id:true});
export const QuoteInvoiceEntry=QuoteInvoiceSummary.extend({tenant_id:z.uuid(),quote_id:z.uuid(),quote_number:z.string(),customer_name:z.string()});
export const QuoteInvoiceRecord=QuoteInvoiceSummary.extend({tenant_id:z.uuid(),quote_id:z.uuid(),quote:ClientQuoteReceipt,subtotal_cents:cents,discount_cents:cents,shipping_cents:cents,currency:z.literal('USD'),generation_source:z.literal('emailed_quote_acceptance'),category_tax_rates:z.record(z.string(),z.number().int().min(0).max(10000)).default({})}).refine(v=>v.quote.id===v.quote_id&&v.quote.tenant_id===v.tenant_id&&v.quote.subtotal_cents===v.subtotal_cents&&(v.quote.discount_cents??0)===v.discount_cents&&(v.quote.shipping_cents??0)===v.shipping_cents&&(v.quote.total_cents??v.quote.subtotal_cents)===v.total_cents&&v.total_cents===v.subtotal_cents-v.discount_cents+v.shipping_cents);
export type QuoteInvoice=z.infer<typeof QuoteInvoiceRecord>;
