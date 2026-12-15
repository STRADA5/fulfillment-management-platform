'use server';
import {isDeepStrictEqual} from 'node:util';
import {z} from 'zod';
import {revalidatePath} from 'next/cache';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {SharedSaleData,SharedSaleReview,SharedSaleReceipt,type SharedSaleState} from '@/lib/fulfillment-pos/shared-sales';
const status=(code?:string):SharedSaleState['status']=>code==='42501'?'denied':code==='40001'?'changed':['22023','23514'].includes(code??'')?'invalid':'uncertain';
export async function reviewSharedPosSale(input:unknown):Promise<SharedSaleState>{
 const p=z.strictObject({client:z.uuid(),data:SharedSaleData}).safeParse(input);if(!p.success)return{status:'invalid'};
 try{const {client}=await getFulfillmentAccessSession();const r=await client.rpc('review_shared_pos_sale',{p_client:p.data.client,p_data:p.data.data});
  const review=SharedSaleReview.safeParse(r.data);
  if(!r.error&&review.success&&review.data.client_id===p.data.client&&isDeepStrictEqual(review.data.request_input,p.data.data))return{status:'reviewed',review:review.data};
  return{status:status(r.error?.code)};
 }catch{return{status:'uncertain'};}
}
export async function issueSharedPosSale(input:unknown):Promise<SharedSaleState>{
 const p=z.strictObject({client:z.uuid(),request:z.uuid(),review:SharedSaleReview}).safeParse(input);
 if(!p.success||p.data.client!==p.data.review.client_id)return{status:'invalid'};
 const v=p.data;
 try{
  const {client,user}=await getFulfillmentAccessSession();let raw:unknown,error:{code?:string}|null=null;
  try{const r=await client.rpc('issue_shared_pos_sale',{p_client:v.client,p_request:v.request,p_review:v.review});raw=r.data;error=r.error;}catch{error={};}
  const match=(value:unknown)=>{const r=SharedSaleReceipt.safeParse(value);return r.success&&r.data.actor_id===user.id&&r.data.request_id===v.request&&isDeepStrictEqual(SharedSaleReview.parse(r.data),v.review)?r.data:null;};
  let receipt=match(raw);
  if(!receipt&&!['42501','40001','22023','23514'].includes(error?.code??'')){
   try{const r=await client.rpc('read_shared_pos_sale',{p_client:v.client,p_sale:null,p_request:v.request});if(!r.error)receipt=match(r.data);}catch{/* Keep the original request for recovery. */}
  }
  if(receipt){revalidatePath('/fulfillment/pos');revalidatePath(`/fulfillment/${v.client}`);revalidatePath(`/fulfillment/${v.client}/inventory`);return{status:'saved',receipt};}
  return{status:status(error?.code)};
 }catch{return{status:'uncertain'};}
}
