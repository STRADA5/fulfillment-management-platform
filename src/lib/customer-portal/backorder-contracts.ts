import {z} from 'zod';
import {CustomerProductSpecificationSchema} from './product-specification-contracts';
const id=z.uuid(),money=z.number().int().nonnegative().max(2_000_000_000);
export const BackorderSelection=z.record(id,z.number().int().min(1).max(100000)).refine(v=>Object.keys(v).length>0&&Object.keys(v).length<=50);
export const BackorderLine=z.looseObject({variant_id:id,product_id:id,name:z.string().min(1),sku:z.string(),size:z.number().int().positive(),quantity:z.number().int().positive(),unit_price_cents:money,maximum_quantity:z.number().int().positive(),customer_specification:CustomerProductSpecificationSchema.optional()});
export const BackorderReview=z.looseObject({account_id:id,selection:BackorderSelection,lines:z.array(BackorderLine).min(1).max(50),
 currency:z.literal('USD'),subtotal_cents:money,shipping_cents:money,tax_cents:money,total_cents:money,
 payment_terms:z.literal('full_payment_upfront'),fulfillment:z.literal('backordered'),stock_reserved:z.literal(false),delivery_date:z.null()});
export const BackorderShippingAddress=z.object({name:z.string(),line1:z.string(),line2:z.string().nullable(),city:z.string(),region:z.string(),postal_code:z.string(),country:z.string()});
export const BackorderDocument=z.object({request_id:id,order_id:id,order_number:z.string(),review:BackorderReview,
 payment_status:z.string(),status:z.enum(['awaiting_payment','paid_awaiting_stock','stock_allocated','payment_review','cancelled','refunded']),payment_provider:id.nullable(),payment_started:z.boolean()});
export const BackorderWorkspace=z.object({account_id:id,actor_id:id,payment_ready:z.boolean().default(false),
 offers:z.array(BackorderLine.extend({availability:z.literal('backordered')})).max(100),
 orders:z.array(z.object({request_id:id,order_number:z.string(),total_cents:money,payment_status:z.string(),status:z.string()})).max(50),
 review:BackorderReview.nullable(),document:BackorderDocument.nullable()});
export type BackorderReviewData=z.infer<typeof BackorderReview>;
export type BackorderDocumentData=z.infer<typeof BackorderDocument>;
export type BackorderWorkspaceData=z.infer<typeof BackorderWorkspace>;
export type BackorderState={review?:BackorderReviewData;document?:BackorderDocumentData;checkoutUrl?:string;error?:string;uncertain?:boolean};
export function backorderStatus(status:string){return ({awaiting_payment:'Backordered · awaiting payment',paid_awaiting_stock:'Backordered · paid · awaiting stock',stock_allocated:'Stock allocated · ready for packing',payment_review:'Backorder · payment review',cancelled:'Cancelled',refunded:'Refunded'} as Record<string,string>)[status]??'Review required';}
export function approvedBackorderCheckoutUrl(value:unknown):string|null{
 if(typeof value!=='string')return null;
 try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='checkout.stripe.com'&&!u.port&&!u.username&&!u.password?u.href:null;}catch{return null;}
}
export function sameBackorderReview(a:unknown,b:unknown):boolean{
 const canonical=(v:unknown):unknown=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)])):v;
 return JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
}
