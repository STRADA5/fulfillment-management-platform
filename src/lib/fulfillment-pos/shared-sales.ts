import {z} from 'zod';
import {ClientQuoteSetup,QuoteNamedSheetReference,QuotePriceMode} from '@/lib/fulfillment-quotes/contracts';
import {SharedStockView} from '@/lib/fulfillment-inventory/shared-stock-view';
import {PackSizeSchema} from '@/lib/fulfillment-inventory/packs';

const cents=z.number().int().nonnegative().max(2_000_000_000);
const sourceIndex=z.number().int().min(0).max(999);
export const SharedPosCatalog=z.object({client_id:z.uuid(),setup:ClientQuoteSetup,stock:SharedStockView,
 price_stock_links:z.array(z.object({mode:QuotePriceMode,source_index:sourceIndex,product_id:z.uuid(),owner_id:z.uuid(),available_units:z.number().int().nonnegative()}))
}).refine(v=>v.client_id===v.setup.tenant_id&&v.client_id===v.stock.client_id);
export type SharedPosCatalog=z.infer<typeof SharedPosCatalog>;
export const SharedSaleItem=z.strictObject({source_index:sourceIndex,units_per_pack:PackSizeSchema,quantity:z.number().int().min(1).max(9999),backorder:z.boolean()});
export type SharedSaleItem=z.infer<typeof SharedSaleItem>;
export const SharedSaleData=z.strictObject({book_id:z.uuid(),binding_version:z.number().int().positive(),price_mode:QuotePriceMode,
 customer_name:z.string().trim().min(2).max(120).regex(/^[^\x00-\x1f\x7f]+$/),customer_email:z.email().max(254).transform(v=>v.toLowerCase()).nullable(),
 lines:z.array(SharedSaleItem).min(1).max(50),reviewed:z.literal(true),named_sheet:QuoteNamedSheetReference.optional()
}).refine(v=>(v.price_mode==='top_tier')===(v.named_sheet!==undefined));
const line=SharedSaleItem.extend({product_id:z.uuid(),owner_id:z.uuid(),available_units:z.number().int().nonnegative(),name:z.string(),source_code:z.string(),specification:z.string(),
 unit_price_cents:cents.min(1),line_total_cents:cents.min(1),category:z.string(),tax_basis_points:z.number().int().min(0).max(10000)
}).refine(v=>v.line_total_cents===v.unit_price_cents*v.quantity);
export const SharedSaleReview=z.object({client_id:z.uuid(),company_name:z.string().min(1),request_input:SharedSaleData,lines:z.array(line).min(1).max(50),currency:z.literal('USD'),
 subtotal_cents:cents.min(1),shipping_cents:z.literal(0),tax_cents:cents,total_cents:cents.min(1),payment_status:z.literal('unpaid'),
 fulfillment_status:z.literal('awaiting_stock_and_payment_review')
}).superRefine((v,c)=>{
 if(v.lines.length!==v.request_input.lines.length||v.subtotal_cents!==v.lines.reduce((s,l)=>s+l.line_total_cents,0)||
  v.tax_cents!==v.lines.reduce((s,l)=>s+Math.floor((l.line_total_cents*l.tax_basis_points+5000)/10000),0)||
  v.total_cents!==v.subtotal_cents+v.tax_cents||!v.lines.every((l,i)=>{const q=v.request_input.lines[i];return l.source_index===q.source_index&&l.units_per_pack===q.units_per_pack&&l.quantity===q.quantity&&l.backorder===q.backorder;}))
  c.addIssue({code:'custom',message:'Shared sale quantities or totals do not match the reviewed request.'});
});
export type SharedSaleReview=z.infer<typeof SharedSaleReview>;
export const SharedSaleReceipt=SharedSaleReview.safeExtend({sale_id:z.uuid(),order_id:z.uuid(),actor_id:z.uuid(),request_id:z.uuid(),invoice_number:z.string().regex(/^SFI-\d{8}$/),
 holds:z.array(z.object({hold_id:z.uuid(),requested_units:z.number().int().positive(),replayed:z.boolean(),status:z.literal('awaiting_assembly')})),
 stock_requests:z.array(z.object({owner_id:z.uuid(),account_id:z.uuid().nullable(),request_id:z.uuid()})),
 issued_at:z.string().datetime({offset:true}),generation_source:z.literal('staff_standard'),stock_reserved:z.boolean(),payments_changed:z.literal(false)
}).refine(v=>v.stock_reserved===(v.holds.length>0));
export type SharedSaleReceipt=z.infer<typeof SharedSaleReceipt>;
export const SharedSaleStateView=z.object({client_id:z.uuid(),sale_id:z.uuid(),actor_id:z.uuid(),order_id:z.uuid(),order_status:z.string(),payment_status:z.string(),cancelled:z.boolean(),
 cancellation:z.object({sale_id:z.uuid(),client_id:z.uuid(),actor_id:z.uuid(),request_id:z.uuid(),order_id:z.uuid(),status:z.literal('cancelled'),reason:z.string(),payment_changed:z.literal(false),stock_status:z.literal('released_to_quarantine_or_untouched_source')}).nullable(),
 stock_work:z.array(z.object({hold_id:z.uuid(),owner_id:z.uuid(),phase:z.enum(['closed','released','allocated','inspected','awaiting_inspection','awaiting_assembly'])}))
}).refine(v=>v.cancelled===(v.cancellation!==null)&&(!v.cancellation||v.cancellation.sale_id===v.sale_id&&v.cancellation.client_id===v.client_id&&v.cancellation.order_id===v.order_id));
export type SharedSaleState={status:'idle'|'reviewed'|'saved'|'invalid'|'changed'|'denied'|'uncertain';review?:SharedSaleReview;receipt?:SharedSaleReceipt};
