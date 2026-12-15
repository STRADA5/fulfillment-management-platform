'use server';
import {revalidatePath} from 'next/cache';
import {getCustomerPortalSession} from '@/lib/customer-portal/data';
import {parseBuyerCatalogConfirmationForm,BuyerCatalogConfirmationResultSchema,BuyerCatalogConfirmationEventSchema,type BuyerCatalogConfirmationState} from '@/lib/customer-portal/catalog-confirmation-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';

export async function confirmBuyerCatalogAction(_previous:BuyerCatalogConfirmationState,form:FormData):Promise<BuyerCatalogConfirmationState> {
 const input=parseBuyerCatalogConfirmationForm(form);
 if(!input)return {error:'Review the exact account, source, pack, lot and supplied package terms with a reference and every check. Nothing was confirmed.'};
 const unknown=():BuyerCatalogConfirmationState=>({uncertain:true,error:'The saved catalog evidence could not be verified. Keep this exact review and retry key unchanged; do not start another save.'});
 try {
  const {client,user}=await getCustomerPortalSession(),response=await client.rpc('confirm_fulfillment_buyer_catalog',{p_owner:input.owner,p_account:input.account,
   p_variant:input.variant,p_batch:input.batch,p_snapshot:input.snapshot,p_terms:input.terms,p_review:input.review,p_request:input.request});
  if(response.error){const code=response.error.code;
   if(code==='42501')return {error:'Current business-admin, catalog and pricing authority are required. No access was granted.'};
   if(code==='40001')return {stale:true,error:'The account, source, lot, stock or price review changed or is busy. Reload current details before reviewing again.'};
   if(code==='23505')return {error:'This retry key conflicts with another request. Keep any uncertain original save locked; do not replace its key.'};
   if(code==='23514'&&response.error.message==='fulfillment_catalog_confirmation_version_exhausted')return {error:'This catalog has reached its version limit. Stop and request operator review; no new version was saved.'};
   if(['22023','23514'].includes(code))return {error:'Exact eligible sale stock, an active account source and supplied package terms are required. Organization-tier terms must match the approved pack price exactly.'};
   if(['PGRST202','42883'].includes(code))return {error:'Reviewed catalog confirmation is not installed. Hosted installation requires separate approval.'};
   return unknown();
  }
  const parsed=BuyerCatalogConfirmationResultSchema.safeParse(response.data);if(!parsed.success)return unknown();const saved=parsed.data;
  if(saved.owner_tenant_id!==input.owner||saved.account_id!==input.account||saved.variant_id!==input.variant||saved.batch_id!==input.batch||
   saved.actor_user_id!==user.id||!equalEvidence(saved.snapshot,input.snapshot)||!equalEvidence(saved.terms,input.terms))return unknown();
  const follow=await client.rpc('read_fulfillment_buyer_catalog_event',{p_owner:input.owner,p_event:saved.catalog_event_id});
  const proof=BuyerCatalogConfirmationEventSchema.safeParse(follow.data);
  if(follow.error||!proof.success||proof.data.id!==saved.catalog_event_id||proof.data.request_id!==input.request||proof.data.actor_user_id!==user.id||
   !equalEvidence(proof.data.snapshot,input.snapshot)||!equalEvidence(proof.data.terms,input.terms)||!equalEvidence(proof.data.review,input.review)||
   !equalEvidence(proof.data.result,{...saved,replayed:false}))return unknown();
  revalidatePath('/fulfillment/buyers');revalidatePath('/fulfillment/buyers/catalog');revalidatePath('/order');return {saved};
 }catch{return unknown();}
}
