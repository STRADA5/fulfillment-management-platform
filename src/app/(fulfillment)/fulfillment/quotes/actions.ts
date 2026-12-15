"use server";
import {revalidatePath} from 'next/cache';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {ClientQuoteInput,ClientQuoteReceipt,QuoteMailInput,QuoteMailSummary,quoteSubtotal,type ClientQuoteState} from '@/lib/fulfillment-quotes/contracts';
import {deliverClientQuote} from '@/lib/fulfillment-quotes/mail';
export async function saveClientQuote(input:unknown):Promise<ClientQuoteState>{
 const parsed=ClientQuoteInput.safeParse(input);if(!parsed.success)return{status:'invalid'};const v=parsed.data;
 try{const {client,user}=await getFulfillmentAccessSession(),r=await client.rpc('create_fulfillment_client_quote',{p_tenant:v.tenant,p_book:v.book,p_version:v.version,p_mode:v.mode,p_request:v.request,p_data:v.quote});if(r.error)return{status:r.error.code==='42501'?'denied':['40001','23505'].includes(r.error.code??'')?'changed':['22023','23514'].includes(r.error.code??'')?'invalid':'uncertain'};
  const p=ClientQuoteReceipt.safeParse(r.data);if(!p.success)return{status:'uncertain'};const q=p.data;
  if(q.tenant_id!==v.tenant||q.actor_user_id!==user.id||q.request_id!==v.request||q.book_id!==v.book||q.binding_version!==v.version||q.price_mode!==v.mode||JSON.stringify(q.named_sheet)!==JSON.stringify(v.quote.named_sheet)||JSON.stringify(q.discount)!==JSON.stringify(v.quote.discount)||q.shipping!==v.quote.shipping||q.shipping_extra_cents!==v.quote.shipping_extra_cents||q.replaces_quote_id!==v.quote.replaces_quote_id||q.customer_name!==v.quote.customer_name||q.customer_email!==v.quote.customer_email||q.notes!==v.quote.notes||q.subtotal_cents!==quoteSubtotal(v.quote.lines)||q.lines.length!==v.quote.lines.length||!q.lines.every((l,i)=>{const x=v.quote.lines[i],s=v.reviewed_sources[i];return l.source_index===x.source_index&&l.units_per_pack===x.units_per_pack&&l.quantity===x.quantity&&l.unit_price_cents===x.unit_price_cents&&l.source_code===s.source_code&&l.name===s.name&&l.specification===s.specification&&l.approved_unit_price_cents===s.approved_unit_price_cents;}))return{status:'uncertain'};
  revalidatePath('/fulfillment/quotes');return{status:'saved',receipt:q};
 }catch{return{status:'uncertain'};}
}
export async function sendClientQuoteEmail(input:unknown){const r=await deliverClientQuote(input);const p=QuoteMailInput.safeParse(input);if(p.success)revalidatePath('/fulfillment/quotes');return r;}
export async function checkClientQuoteEmail(input:unknown){const p=QuoteMailInput.safeParse(input);if(!p.success)return{state:'unconfirmed'} as const;try{const {client}=await getFulfillmentAccessSession(),r=await client.rpc('read_fulfillment_quote_email',{p_tenant:p.data.tenant,p_quote:p.data.quote});return !r.error?QuoteMailSummary.safeParse(r.data).data??{state:'unconfirmed' as const}:{state:'unconfirmed' as const};}catch{return{state:'unconfirmed'} as const;}}
