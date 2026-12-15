'use server';
import {redirect} from 'next/navigation';
import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {parseApprovedQuoteForm,approvedQuoteRequestPayload} from '@/lib/fulfillment-pos/approved-quote-input';
import {isDeepStrictEqual} from 'node:util';
import {ApprovedPosReceipt} from '@/lib/fulfillment-pos/approved-prices';

export async function createApprovedPosQuoteAction(form:FormData){
 const tenant=z.uuid().safeParse(form.get('clientTenantId'));
 const base=tenant.success?`/fulfillment/pos?client=${tenant.data}`:'/fulfillment/pos';
 function go(kind:'error'|'updated',code:string):never{redirect(`${base}${base.includes('?')?'&':'?'}${kind}=${code}`);}
 const input=parseApprovedQuoteForm(form);if(!input)go('error','invalid');
 const {client,user}=await getFulfillmentAccessSession();
 const expectedRequest=approvedQuoteRequestPayload(input);
 const args={p_client:input.clientTenantId,p_register:input.registerId,p_location:input.locationId,p_method:input.fulfillmentMethod,p_country:'US',p_region:input.region,p_lines:input.lines,p_discount:0,p_shipping:input.shippingCents,
  p_customer:{name:input.customerName,email:input.customerEmail??null,phone:input.customerPhone??null,address:{name:input.customerName,line1:input.addressLine1??null,line2:input.addressLine2??null,city:input.addressCity??null,region:input.region,postal_code:input.addressPostalCode??null,country:'US'}},
  p_organization:null,p_price_mode:input.priceMode,p_book:input.bookId,p_book_version:input.bookVersion,p_expected_subtotal:input.expectedSubtotalCents,p_request:input.quoteRequestId,p_named_sheet:input.namedSheet};
 let data:unknown,error:{code?:string;message?:string}|null=null;
 try{const result=await client.rpc('pos_quote_with_named_sheet',args);data=result.data;error=result.error;}
 catch{error={message:'unconfirmed'};}
 function matches(value:unknown){
  const result=ApprovedPosReceipt.safeParse(value);
  return result.success&&isDeepStrictEqual(result.data.request_input,expectedRequest)&&result.data.shipping_cents===input!.shippingCents&&result.data.seller_tenant_id===input!.clientTenantId&&result.data.actor_user_id===user.id&&result.data.request_id===input!.quoteRequestId&&result.data.book_id===input!.bookId&&result.data.price_mode===input!.priceMode&&result.data.subtotal_cents===input!.expectedSubtotalCents&&(input!.priceMode!=='top_tier'||isDeepStrictEqual(result.data.named_sheet,input!.namedSheet));
 }
 // Check the original request on an uncertain response. This is a read, not a
 // second mutation with a fresh key, and cannot create another quote or sale.
 if(!matches(data)&&!['40001','23505','42501','22023','23514'].includes(error?.code??'')){
  try{const recovery=await client.rpc('read_approved_pos_quote_receipt',{p_seller:input.clientTenantId,p_request:input.quoteRequestId});if(!recovery.error&&matches(recovery.data))data=recovery.data;}catch{/* keep original error */}
 }
 if(!matches(data))go('error',error?.code==='40001'?'changed':error?.message==='item_tax_review_required'?'item-tax-review-required':['item_tax_collection_settings_required','pos_tax_coverage_required'].includes(error?.message??'')?'tax-settings-required':'approved-price-required');
 revalidatePath('/fulfillment/pos');go('updated','quote-created');
}

export async function configureShippingTaxAction(form:FormData){
 const fields=['clientTenantId','region','treatment','reference','expectedVersion','requestId'];
 if(fields.some(key=>form.getAll(key).length!==1))redirect('/fulfillment/pos?error=invalid');
 const parsed=z.object({clientTenantId:z.uuid(),region:z.string().trim().regex(/^[A-Za-z]{2}$/).transform(v=>v.toUpperCase()),treatment:z.enum(['taxable','exempt']),reference:z.string().trim().min(1).max(500),expectedVersion:z.coerce.number().int().nonnegative().max(2147483646),requestId:z.uuid()}).safeParse(Object.fromEntries(fields.map(k=>[k,form.get(k)])));
 if(!parsed.success)redirect('/fulfillment/pos?error=invalid');
 const {client,user}=await getFulfillmentAccessSession();
 const result=await client.rpc('configure_pos_shipping_tax_policy',{p_client:parsed.data.clientTenantId,p_region:parsed.data.region,p_treatment:parsed.data.treatment,p_reference:parsed.data.reference,p_version:parsed.data.expectedVersion,p_request:parsed.data.requestId});
 const receipt=z.object({client_tenant_id:z.uuid(),region:z.string(),tax_treatment:z.string(),version:z.number().int(),request_id:z.uuid(),actor_user_id:z.uuid()}).safeParse(result.data);
 const valid=!result.error&&receipt.success&&receipt.data.client_tenant_id===parsed.data.clientTenantId&&receipt.data.region===parsed.data.region&&receipt.data.tax_treatment===parsed.data.treatment&&receipt.data.version===parsed.data.expectedVersion+1&&receipt.data.request_id===parsed.data.requestId&&receipt.data.actor_user_id===user.id;
 revalidatePath('/fulfillment/pos');redirect(`/fulfillment/pos?client=${parsed.data.clientTenantId}&${valid?'updated=shipping-policy-updated':'error=shipping-policy-unconfirmed'}`);
}
