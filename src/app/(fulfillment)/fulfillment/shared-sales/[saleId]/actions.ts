'use server';
import {redirect} from 'next/navigation';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {readSharedPosSaleState} from '@/lib/fulfillment-pos/shared-sales-data';
export async function cancelSharedPosInvoice(form:FormData){
 const p=z.object({client:z.uuid(),sale:z.uuid(),request:z.uuid(),reason:z.string().trim().min(1).max(500).regex(/^[^\x00-\x1f\x7f]+$/)}).safeParse(Object.fromEntries(['client','sale','request','reason'].map(k=>[k,form.get(k)])));
 if(!p.success)redirect('/fulfillment/pos');let verified=false;
 try{
  const{client,user}=await getFulfillmentAccessSession();
  try{await client.rpc('cancel_shared_pos_sale',{p_client:p.data.client,p_sale:p.data.sale,p_request:p.data.request,p_reason:p.data.reason});}catch{/* Confirm the original cancellation, never infer rollback. */}
  const saved=await readSharedPosSaleState(p.data.client,p.data.sale),c=saved?.cancellation;
  verified=!!c&&c.actor_id===user.id&&c.request_id===p.data.request&&c.reason===p.data.reason;
 }catch{/* Retain the original cancellation request. */}
 redirect(`/fulfillment/shared-sales/${p.data.sale}?client=${p.data.client}&request=${p.data.request}${verified?'':'&check=yes'}`);
}
