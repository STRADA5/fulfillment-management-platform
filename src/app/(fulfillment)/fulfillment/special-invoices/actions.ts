'use server';
import {isDeepStrictEqual} from 'node:util';
import {revalidatePath} from 'next/cache';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {SpecialInvoiceInput,SpecialInvoiceReceipt,type SpecialInvoiceState} from '@/lib/fulfillment-quotes/special-invoices';
export async function issueSpecialInvoice(input:unknown):Promise<SpecialInvoiceState>{
 const p=SpecialInvoiceInput.safeParse(input);if(!p.success)return{status:'invalid'};const v=p.data;
 try{
  const {client,user}=await getFulfillmentAccessSession();
  let data:unknown,error:{code?:string}|null=null;
  try{const r=await client.rpc('issue_fulfillment_special_invoice_with_stock',{p_tenant:v.tenant,p_book:v.book,p_version:v.version,p_mode:v.mode,p_request:v.request,p_data:v.data});data=r.data;error=r.error;}catch{error={};}
  const match=(raw:unknown)=>{const r=SpecialInvoiceReceipt.safeParse(raw);return r.success&&r.data.actor_user_id===user.id&&isDeepStrictEqual(r.data.request_input,v)?r.data:null;};
  let receipt=match(data);
  if(!receipt&&!['42501','40001','22023','23514'].includes(error?.code??'')){
   try{const recovery=await client.rpc('read_fulfillment_special_invoice',{p_tenant:v.tenant,p_invoice:null,p_request:v.request});if(!recovery.error)receipt=match(recovery.data);}catch{/* Original request remains uncertain. */}
  }
  if(receipt){revalidatePath('/fulfillment/special-invoices');revalidatePath('/fulfillment/quotes');return{status:'saved',receipt};}
  return{status:error?.code==='42501'?'denied':error?.code==='40001'?'changed':['22023','23514'].includes(error?.code??'')?'invalid':'uncertain'};
 }catch{return{status:'uncertain'};}
}
