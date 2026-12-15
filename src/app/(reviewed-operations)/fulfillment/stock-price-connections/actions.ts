'use server';
import {redirect} from 'next/navigation';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {StockPriceIdentityReview,StockPriceIdentityResult} from '@/lib/fulfillment-pos/price-identities';
export async function approveStockPriceConnections(form:FormData){
 const keys=['client','request','snapshot','reference','reviewed'];
 const raw=Object.fromEntries(keys.map(k=>[k,form.getAll(k).length===1?form.get(k):null]));
 const p=z.object({client:z.uuid(),request:z.uuid(),snapshot:z.string().max(1500000),reference:z.string().trim().min(1).max(120),reviewed:z.literal('yes')}).safeParse(raw);
 if(!p.success)redirect('/fulfillment');let verified=false;
 try{
  const expected=StockPriceIdentityReview.parse(JSON.parse(p.data.snapshot)),{client,user}=await getFulfillmentAccessSession();
  if(expected.client_id!==p.data.client||expected.actor_id!==user.id)throw Error('Price identity scope changed');
  try{await client.rpc('approve_shared_stock_price_identities',{p_client:p.data.client,p_request:p.data.request,
   p_expected:expected,p_reference:p.data.reference,p_reviewed:true});}catch{/* Recover the original request only. */}
  const r=await client.rpc('read_shared_stock_price_identity_exact_result',{p_client:p.data.client,p_request:p.data.request,p_expected:expected,p_reference:p.data.reference}),proof=StockPriceIdentityResult.safeParse(r.data);
  verified=!r.error&&proof.success&&proof.data.client_id===p.data.client&&proof.data.actor_id===user.id&&proof.data.request_id===p.data.request&&
   proof.data.reference===p.data.reference&&proof.data.reviewed_rows===expected.items.length;
 }catch{/* No successful link is inferred from an unavailable read. */}
 redirect(`/fulfillment/stock-price-connections?client=${p.data.client}&request=${p.data.request}&check=${verified?'saved':'unverified'}`);
}
