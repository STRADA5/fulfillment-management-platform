import {z} from 'zod';
import {QuoteNamedSheetReference} from '@/lib/fulfillment-quotes/contracts';
import {SellingPriceMode} from './approved-prices';
const text=z.preprocess(v=>typeof v==='string'&&v.trim()===''?undefined:v,z.string().trim().max(200).optional());
const email=z.preprocess(v=>typeof v==='string'&&v.trim()===''?undefined:v,z.email().optional());
const fields=['quoteRequestId','clientTenantId','registerId','locationId','bookId','bookVersion','priceMode','expectedSubtotalCents','fulfillmentMethod','region','linesJson','customerName','customerEmail','customerPhone','addressLine1','addressLine2','addressCity','addressPostalCode'] as const;
export const ApprovedQuoteInput=z.object({quoteRequestId:z.uuid(),clientTenantId:z.uuid(),registerId:z.uuid(),locationId:z.uuid(),bookId:z.uuid(),bookVersion:z.coerce.number().int().positive(),priceMode:SellingPriceMode.refine(v=>v!=='tier_3'),expectedSubtotalCents:z.coerce.number().int().positive().max(2000000000),fulfillmentMethod:z.enum(['local_handover','shipment']),region:z.string().trim().regex(/^[a-z]{2}$/i).transform(v=>v.toUpperCase()),linesJson:z.string().max(30000),customerName:z.string().trim().min(1).max(200),customerEmail:email,customerPhone:text,addressLine1:text,addressLine2:text,addressCity:text,addressPostalCode:text});
const linesSchema=z.array(z.object({variant_id:z.uuid(),batch_id:z.uuid(),quantity:z.number().int().positive().max(1000000)}).strict()).min(1).max(100);
export function parseApprovedQuoteForm(form:FormData){
 if(fields.some(key=>form.getAll(key).length!==1))return null;
 if(form.getAll('shippingCents').length>1||form.getAll('namedSheetJson').length>1)return null;
 const shippingText=form.has('shippingCents')?form.get('shippingCents'):'0';
 if(typeof shippingText!=='string'||!/^(0|[1-9]\d{0,8})$/.test(shippingText)||Number(shippingText)>100000000)return null;
 // Actual cost and browser-supplied unit amounts never enter this price lane.
 if(['discountCents','unitPriceCents','actualCost','organizationAccountId'].some(key=>form.has(key)))return null;
 const parsed=ApprovedQuoteInput.safeParse(Object.fromEntries(fields.map(key=>[key,form.get(key)])));
 if(!parsed.success)return null;
 let namedSheet:ReturnType<typeof QuoteNamedSheetReference.parse>|null=null;
 if(parsed.data.priceMode==='top_tier'){try{namedSheet=QuoteNamedSheetReference.parse(JSON.parse(String(form.get('namedSheetJson'))));}catch{return null;}}else if(form.has('namedSheetJson'))return null;
 let raw:unknown;try{raw=JSON.parse(parsed.data.linesJson);}catch{return null;}
 const lines=linesSchema.safeParse(raw);if(!lines.success)return null;
 if(parsed.data.fulfillmentMethod==='shipment'&&(!parsed.data.customerEmail||!parsed.data.addressLine1||!parsed.data.addressCity||!parsed.data.addressPostalCode))return null;
 if(parsed.data.fulfillmentMethod==='local_handover'&&Number(shippingText)!==0)return null;
 return {...parsed.data,namedSheet,lines:lines.data,shippingCents:Number(shippingText)};
}

// Mirrors the SQL quote's normalized request, including the customer and exact
// batch allocations. A recovered receipt must match the whole original input.
export function approvedQuoteRequestPayload(input:NonNullable<ReturnType<typeof parseApprovedQuoteForm>>){
 const customer={name:input.customerName,email:input.customerEmail?.toLowerCase()??null,phone:input.customerPhone??null,organization:null,
  address:input.fulfillmentMethod==='shipment'?{name:input.customerName,line1:input.addressLine1,line2:input.addressLine2??null,city:input.addressCity,region:input.region,postal_code:input.addressPostalCode,country:'US',fulfillment_method:'shipment'}:{name:input.customerName,fulfillment_method:'local_handover'}};
 return {...(input.priceMode==='top_tier'?{named_sheet:input.namedSheet}:{}),client:input.clientTenantId,register:input.registerId,location:input.locationId,method:input.fulfillmentMethod,country:'US',region:input.region,lines:input.lines,discount:0,shipping_cents:input.shippingCents,organization:null,customer,price_mode:input.priceMode,book_id:input.bookId,book_version:input.bookVersion,expected_subtotal:input.expectedSubtotalCents};
}
export function parseShippingCharge(value:string){
 if(!/^(0|[1-9]\d{0,6})(\.\d{1,2})?$/.test(value))return null;
 const [dollars,fraction='']=value.split('.'),cents=Number(dollars)*100+Number(fraction.padEnd(2,'0'));
 return cents<=100000000?cents:null;
}
