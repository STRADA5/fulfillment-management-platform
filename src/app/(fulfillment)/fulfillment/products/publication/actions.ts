'use server';
import {revalidatePath} from 'next/cache';
import {getFulfillmentSession} from '@/lib/fulfillment-operations/data';
import {parseProductPublicationForm,ProductPublicationEventSchema,ProductPublicationResultSchema,type ProductPublicationState} from '@/lib/fulfillment-inventory/product-publication-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
export async function markProductCatalogReadyAction(_previous:ProductPublicationState,form:FormData):Promise<ProductPublicationState> {
 const input=parseProductPublicationForm(form);if(!input)return {error:'Review the exact product, every pack price and classification, with a reference and all checks. Nothing is marked ready.'};
 const unknown=():ProductPublicationState=>({uncertain:true,error:'The saved catalog-readiness evidence could not be verified. Keep this review and retry key unchanged; do not start another publication.'});
 try {
  const {client,user}=await getFulfillmentSession(),response=await client.rpc('mark_fulfillment_product_catalog_ready',{p_owner:input.owner,p_product:input.product,p_snapshot:input.snapshot,p_review:input.review,p_request:input.request});
  if(response.error){const code=response.error.code;
   if(code==='42501')return {error:'Current business-admin, catalog and pricing authority are required. No access was granted.'};
   if(code==='40001')return {stale:true,error:'Product review changed or is busy. Reload the current draft before another review.'};
   if(['22023','23514'].includes(code))return {error:'An initial hidden draft, reviewed prices and an already approved business pricing basis are required, including each applicable pack-tier approval. No stock or pricing setup was approved.'};
   if(['PGRST202','42883'].includes(code))return {error:'Catalog-readiness review is not installed. Hosted installation requires separate approval.'};
   return unknown();
  }
  const parsed=ProductPublicationResultSchema.safeParse(response.data);if(!parsed.success)return unknown();const r=parsed.data;
  if(r.owner_tenant_id!==input.owner||r.product_id!==input.product||r.actor_user_id!==user.id||!equalEvidence(r.snapshot,input.snapshot))return unknown();
  const followup=await client.rpc('read_fulfillment_product_publication_event',{p_owner:input.owner,p_event:r.publication_event_id});
  const proof=ProductPublicationEventSchema.safeParse(followup.data);
  if(followup.error||!proof.success||proof.data.id!==r.publication_event_id||proof.data.request_id!==input.request||proof.data.actor_user_id!==user.id||
   !equalEvidence(proof.data.snapshot,input.snapshot)||!equalEvidence(proof.data.review,input.review)||!equalEvidence(proof.data.result,{...r,replayed:false}))return unknown();
  revalidatePath('/fulfillment/products');revalidatePath('/fulfillment/buyers');revalidatePath('/order');revalidatePath('/fulfillment/products/publication');return {saved:r};
 }catch{return unknown();}
}
