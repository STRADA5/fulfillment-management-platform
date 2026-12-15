import {z} from 'zod';
import {ClientQuoteReceipt,ClientQuoteSetup,QuoteNamedSheetReference,QuotePriceMode,QuoteShipping,quoteShippingCents} from './contracts';
import {PackSizeSchema} from '@/lib/fulfillment-inventory/packs';
import {quoteApprovedPrice,quotePriceRows} from './price-plans';

const amount=z.number().int().positive().max(2000000000);
const clean=z.string().trim().min(2).max(120).regex(/^[^\x00-\x1f\x7f]+$/);
export const SpecialPromotion=z.discriminatedUnion('kind',[
 z.strictObject({kind:z.literal('two_for_one'),label:clean}),
 z.strictObject({kind:z.literal('fixed_bundle'),label:clean,bundle_total_cents:amount}),
]);
export const SpecialItem=z.strictObject({source_index:z.number().int().min(0).max(999),units_per_pack:PackSizeSchema,quantity:z.number().int().min(1).max(9999)});
export const SpecialInvoiceData=z.strictObject({customer_name:clean,customer_email:z.email().max(254).transform(v=>v.toLowerCase()).nullable(),notes:z.string().max(2000).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]*$/),lines:z.array(SpecialItem).min(1).max(50),promotion:SpecialPromotion,
 expected_subtotal_cents:amount,expected_total_cents:amount,reviewed:z.literal(true),named_sheet:QuoteNamedSheetReference.optional(),shipping:QuoteShipping.optional(),shipping_extra_cents:z.number().int().min(0).max(100000000).optional()});
export const SpecialInvoiceInput=z.strictObject({tenant:z.uuid(),book:z.uuid(),version:z.number().int().positive(),mode:QuotePriceMode,request:z.uuid(),data:SpecialInvoiceData}).refine(v=>(v.mode==='top_tier')===Boolean(v.data.named_sheet)&&(v.data.shipping!==undefined||v.data.shipping_extra_cents===undefined));
export type SpecialInvoiceInput=z.infer<typeof SpecialInvoiceInput>;
export type SpecialItem=z.infer<typeof SpecialItem>;
export function specialInvoiceSurcharge(value:string):number|null{
 if(value==='')return 0;
 if(!/^(0|[1-9]\d{0,6})(\.\d{1,2})?$/.test(value))return null;
 const [whole,fraction='']=value.split('.'),cents=Number(whole)*100+Number(fraction.padEnd(2,'0'));
 return Number.isSafeInteger(cents)&&cents<=100000000?cents:null;
}
export function specialInvoicePreview(setup:z.infer<typeof ClientQuoteSetup>,mode:z.infer<typeof QuotePriceMode>,items:SpecialItem[],promotion:z.infer<typeof SpecialPromotion>,shipping?:z.infer<typeof QuoteShipping>,extra=0){
 if(!z.array(SpecialItem).min(1).max(50).safeParse(items).success||!SpecialPromotion.safeParse(promotion).success||!Number.isSafeInteger(extra)||extra<0||extra>100000000||(!shipping&&extra!==0))return null;
 const seen=new Set<string>();let subtotal=0,packages=0,physicalUnits=0;
 const lines=[];
 for(const item of items){
  const key=`${item.source_index}:${item.units_per_pack}`;if(seen.has(key))return null;seen.add(key);
  const price=quoteApprovedPrice(setup,mode,item.source_index,item.units_per_pack),source=quotePriceRows(setup,mode).find(r=>r.index===item.source_index);
  if(!source||!price||!Number.isSafeInteger(price)||price<1||price>100000000)return null;
  const line=price*item.quantity;subtotal+=line;packages+=item.quantity;physicalUnits+=item.quantity*item.units_per_pack;
  if(!Number.isSafeInteger(subtotal)||subtotal>2000000000)return null;
  lines.push({...item,unit_price_cents:price,name:source.row.name,specification:source.row.specification,source_code:source.row.source_code,line_total_cents:line});
 }
 if(packages<2)return null;
 let products:number;
 if(promotion.kind==='two_for_one'){
  if(items.length!==1||items[0].quantity%2!==0)return null;
  products=subtotal/2;
 }else products=promotion.bundle_total_cents;
 if(!Number.isSafeInteger(products)||products<1||products>subtotal)return null;
 const freight=shipping?quoteShippingCents[shipping]+extra:0,total=products+freight;
 if(freight>100000000||!Number.isSafeInteger(total)||total>2000000000)return null;
 return {subtotal_cents:subtotal,discount_cents:subtotal-products,shipping_cents:freight,total_cents:total,packages,physical_units:physicalUnits,lines};
}
const SpecialInvoiceHold=z.object({hold_id:z.uuid(),owner_tenant_id:z.uuid(),product_id:z.uuid(),requested_units:z.number().int().positive(),status:z.enum(['awaiting_assembly','released_untouched','awaiting_quality_review']).optional()});
export const SpecialInvoiceReceipt=z.object({invoice_id:z.uuid(),tenant_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),invoice_number:z.string().regex(/^SFI-[0-9]{8}$/),issued_at:z.string().datetime({offset:true}),generation_source:z.literal('staff_special'),payment_status:z.literal('unpaid'),payment_ready:z.literal(false),tax_status:z.literal('requires_review'),stock_reserved:z.boolean(),stock_holds:SpecialInvoiceHold.array().default([]),payments_changed:z.literal(false),promotion:SpecialPromotion,request_input:SpecialInvoiceInput,quote:ClientQuoteReceipt,
 subtotal_cents:amount,discount_cents:z.number().int().nonnegative(),shipping_cents:z.number().int().min(0).max(100000000),total_cents:amount,category_tax_rates:z.record(z.string(),z.number().int().min(0).max(10000))}).superRefine((v,c)=>{
 const x=v.request_input,q=v.quote,d=x.data,discount=q.discount;
 let expectedProducts=d.promotion.kind==='fixed_bundle'?d.promotion.bundle_total_cents:q.subtotal_cents/2;
 if(d.promotion.kind==='two_for_one'&&(q.lines.length!==1||q.lines[0].quantity%2!==0))expectedProducts=-1;
 const packages=q.lines.reduce((s,l)=>s+l.quantity,0);
 if(v.tenant_id!==x.tenant||q.tenant_id!==x.tenant||q.actor_user_id!==v.actor_user_id||q.request_id!==x.request||v.request_id!==x.request||q.book_id!==x.book||q.binding_version!==x.version||q.price_mode!==x.mode||q.customer_name!==d.customer_name||q.customer_email!==d.customer_email||q.notes!==d.notes||q.lines.length!==d.lines.length||!q.lines.every((l,i)=>{const a=d.lines[i];return l.source_index===a.source_index&&l.units_per_pack===a.units_per_pack&&l.quantity===a.quantity&&l.unit_price_cents===l.approved_unit_price_cents;})||packages<2||JSON.stringify(v.promotion)!==JSON.stringify(d.promotion)||JSON.stringify(q.named_sheet)!==JSON.stringify(d.named_sheet)||q.shipping!==d.shipping||q.shipping_extra_cents!==d.shipping_extra_cents||discount?.kind!=='amount'||discount.amount_cents!==v.discount_cents||v.subtotal_cents!==q.subtotal_cents||v.discount_cents!==q.discount_cents||v.shipping_cents!==(q.shipping_cents??0)||v.total_cents!==q.total_cents||v.subtotal_cents!==d.expected_subtotal_cents||v.total_cents!==d.expected_total_cents||v.subtotal_cents-v.discount_cents!==expectedProducts||v.total_cents!==v.subtotal_cents-v.discount_cents+v.shipping_cents)c.addIssue({code:'custom',message:'Special invoice source or totals do not match.'});
}).superRefine((v,c)=>{if(v.stock_reserved!== (v.stock_holds.length>0))c.addIssue({code:'custom',message:'Special invoice stock state does not match its hold records.'});});
export type SpecialInvoiceReceipt=z.infer<typeof SpecialInvoiceReceipt>;
export type SpecialInvoiceState={status:'idle'|'saved'|'invalid'|'changed'|'denied'|'unavailable'|'uncertain';receipt?:SpecialInvoiceReceipt};
