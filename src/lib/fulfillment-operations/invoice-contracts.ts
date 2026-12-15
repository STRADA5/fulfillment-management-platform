import {z} from 'zod';
import {ClientBrandDetails} from '@/lib/fulfillment-access/branding-contracts';
import {SellingPriceMode} from '@/lib/fulfillment-pos/approved-prices';
const cents=z.number().int().nonnegative().max(2147483647);
export const InvoiceSource=z.object({
 schema_version:z.literal(1),tenant_id:z.uuid(),order_id:z.uuid(),order_number:z.string().min(1),
 selling_price_mode:SellingPriceMode.nullable().optional(),
 order_created_at:z.iso.datetime({offset:true}),order_updated_at:z.iso.datetime({offset:true}),currency:z.literal('USD'),
 brand_version:z.number().int().nonnegative(),logo_id:z.uuid().nullable(),brand:ClientBrandDetails,
 customer_name:z.string(),customer_email:z.string(),customer_phone:z.string(),shipping_address:z.record(z.string(),z.string().nullable()),
 lines:z.array(z.object({id:z.uuid(),name:z.string().min(1),sku:z.string().nullable(),quantity:z.number().int().positive().max(2147483647),unit_price_cents:cents,total_cents:cents})).min(1).max(1000),
 subtotal_cents:cents,discount_cents:cents,shipping_cents:cents,tax_cents:cents,total_cents:cents,
}).superRefine((v,c)=>{
 if(v.lines.reduce((s,l)=>s+l.total_cents,0)!==v.subtotal_cents||v.discount_cents>v.subtotal_cents||v.total_cents!==v.subtotal_cents-v.discount_cents+v.shipping_cents+v.tax_cents||v.lines.some(l=>l.total_cents!==l.unit_price_cents*l.quantity)||new Set(v.lines.map(l=>l.id)).size!==v.lines.length)c.addIssue({code:'custom',message:'Invoice amounts require review.'});
});
export const OrderInvoice=z.object({state:z.enum(['preview','issued']),tenant_id:z.uuid(),order_id:z.uuid(),invoice_id:z.uuid().nullable(),invoice_number:z.string().nullable(),issued_at:z.iso.datetime({offset:true}).nullable(),source:InvoiceSource,payment_status:z.string(),order_status:z.string(),can_issue:z.boolean()}).superRefine((v,c)=>{
 if(v.source.tenant_id!==v.tenant_id||v.source.order_id!==v.order_id||(v.state==='issued'?(!v.invoice_id||!v.invoice_number||!v.issued_at):(v.invoice_id!==null||v.invoice_number!==null||v.issued_at!==null)))c.addIssue({code:'custom',message:'Invoice identity is inconsistent.'});
});
export type OrderInvoiceDocument=z.infer<typeof OrderInvoice>;
export type InvoiceResult={saved?:OrderInvoiceDocument;error?:string;uncertain?:boolean};
