'use server';
import {redirect} from 'next/navigation';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {StockAdjustmentReview,StockDecreaseReceipt} from '@/lib/fulfillment-inventory/stock-adjustment';
export async function decreaseReviewedStock(form:FormData){
 const p=z.object({owner:z.uuid(),batch:z.uuid(),request:z.uuid()}).safeParse(Object.fromEntries(['owner','batch','request'].map(k=>[k,form.get(k)])));let verified=false;
 if(!p.success)redirect('/fulfillment');
 try{
  const expected=StockAdjustmentReview.parse(JSON.parse(z.string().max(20000).parse(form.get('snapshot')))),count=z.string().regex(/^(0|[1-9]\d{0,8})$/).transform(Number).parse(form.get('count')),reason=z.string().trim().min(1).max(500).parse(form.get('reason'));
  const{client,user}=await getFulfillmentAccessSession();
  if(expected.owner_id!==p.data.owner||expected.batch_id!==p.data.batch||expected.actor_id!==user.id||form.get('reviewed')!=='yes')throw Error('Stock review changed');
  try{await client.rpc('confirm_fulfillment_stock_decrease',{p_owner:p.data.owner,p_batch:p.data.batch,p_request:p.data.request,p_expected:expected,p_count:count,p_reason:reason,p_reviewed:true});}catch{/* Read the immutable original result. */}
  const r=await client.rpc('read_fulfillment_stock_decrease',{p_owner:p.data.owner,p_batch:p.data.batch,p_request:p.data.request}),proof=StockDecreaseReceipt.safeParse(r.data);
  verified=!r.error&&proof.success&&proof.data.owner_id===p.data.owner&&proof.data.batch_id===p.data.batch&&proof.data.actor_id===user.id&&proof.data.request_id===p.data.request&&proof.data.before_packages===expected.packages_on_hand&&proof.data.after_packages===count&&proof.data.units_per_pack===expected.units_per_pack&&proof.data.reason===reason;
 }catch{/* Keep the original request if current proof is unavailable. */}
 redirect(`/fulfillment/inventory/adjustments?owner=${p.data.owner}&batch=${p.data.batch}&request=${p.data.request}${verified?'':'&check=yes'}`);
}
