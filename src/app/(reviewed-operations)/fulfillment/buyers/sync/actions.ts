'use server';
import {redirect} from 'next/navigation';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {BuyerCatalogSyncReview,BuyerCatalogSyncResult} from '@/lib/fulfillment-inventory/buyer-catalog-sync';
export async function synchronizeBuyerCatalog(form:FormData){
 const names=['snapshot','request','reference','reviewed'],raw=Object.fromEntries(names.map(k=>[k,form.getAll(k).length===1?form.get(k):null]));
 const p=z.object({snapshot:z.string().max(2000000),request:z.uuid(),reference:z.string().trim().min(1).max(120),reviewed:z.literal('yes')}).safeParse(raw);
 let review:z.infer<typeof BuyerCatalogSyncReview>|null=null,verified=false;
 if(p.success)try{
  review=BuyerCatalogSyncReview.parse(JSON.parse(p.data.snapshot));const{client,user}=await getFulfillmentAccessSession();
  if(review.actor_id!==user.id||review.blocked.length)throw Error('Current catalog review required');
  const scope={p_owner:review.owner_id,p_account:review.account_id,p_request:p.data.request};
  try{await client.rpc('confirm_fulfillment_buyer_catalog_sync',{...scope,p_expected:review,p_reference:p.data.reference,p_reviewed:true});}catch{/* Independently recover the original outcome. */}
  const r=await client.rpc('read_fulfillment_buyer_catalog_sync_exact_result',{...scope,p_expected:review,p_reference:p.data.reference}),v=BuyerCatalogSyncResult.safeParse(r.data);
  verified=!r.error&&v.success&&v.data.actor_id===user.id&&v.data.owner_id===review.owner_id&&v.data.account_id===review.account_id&&v.data.request_id===p.data.request&&v.data.saved_count===review.items.length;
 }catch{/* No unverified success. */}
 if(!review)redirect('/fulfillment/buyers');
 redirect(`/fulfillment/buyers/sync?owner=${review.owner_id}&account=${review.account_id}&request=${p.success?p.data.request:''}&check=${verified?'saved':'unverified'}`);
}
