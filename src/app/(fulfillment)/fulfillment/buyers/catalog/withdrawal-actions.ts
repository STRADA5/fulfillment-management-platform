'use server';
import {revalidatePath} from 'next/cache';
import {getCustomerPortalSession} from '@/lib/customer-portal/data';
import {parseBuyerCatalogWithdrawalForm,BuyerCatalogWithdrawalResultSchema,BuyerCatalogWithdrawalEventSchema,type BuyerCatalogWithdrawalState} from '@/lib/customer-portal/catalog-withdrawal-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
export async function withdrawBuyerCatalogAction(_previous:BuyerCatalogWithdrawalState,form:FormData):Promise<BuyerCatalogWithdrawalState> {
 const input=parseBuyerCatalogWithdrawalForm(form);
 if(!input)return {error:'Review the exact buyer offering and withdrawal effect, with a reference and every check. Nothing was confirmed.'};
 const unknown=():BuyerCatalogWithdrawalState=>({uncertain:true,error:'The saved withdrawal evidence could not be verified. Keep this exact review and retry key unchanged; do not start another withdrawal.'});
 try {
  const {client,user}=await getCustomerPortalSession(),response=await client.rpc('withdraw_fulfillment_buyer_catalog',{p_owner:input.owner,p_account:input.account,p_variant:input.variant,
   p_batch:input.batch,p_snapshot:input.snapshot,p_review:input.review,p_request:input.request});
  if(response.error){const code=response.error.code;
   if(code==='42501')return {error:'Current business-admin, catalog and pricing authority are required. No access was granted.'};
   if(code==='40001')return {stale:true,error:'This offering changed or is busy. Reload its current details for a fresh withdrawal review.'};
   if(code==='23505')return {error:'This retry key conflicts with another request. Keep any uncertain original withdrawal locked; do not replace its key.'};
   if(code==='23514'&&response.error.message==='fulfillment_catalog_withdrawal_version_exhausted')return {error:'This catalog has reached its version limit. Stop and request operator review; no withdrawal was saved.'};
   if(['22023','23514'].includes(code))return {error:'A matching reviewed active offering is required. An already inactive offering needs no new withdrawal.'};
   if(['PGRST202','42883'].includes(code))return {error:'Reviewed catalog withdrawal is not installed. Hosted installation requires separate approval.'};return unknown();
  }
  const parsed=BuyerCatalogWithdrawalResultSchema.safeParse(response.data);if(!parsed.success)return unknown();const saved=parsed.data;
  if(saved.owner_tenant_id!==input.owner||saved.account_id!==input.account||saved.variant_id!==input.variant||saved.batch_id!==input.batch||saved.actor_user_id!==user.id||!equalEvidence(saved.snapshot,input.snapshot))return unknown();
  const follow=await client.rpc('read_fulfillment_buyer_catalog_withdrawal_event',{p_owner:input.owner,p_event:saved.catalog_event_id}),proof=BuyerCatalogWithdrawalEventSchema.safeParse(follow.data);
  if(follow.error||!proof.success||proof.data.id!==saved.catalog_event_id||proof.data.request_id!==input.request||proof.data.actor_user_id!==user.id||
   !equalEvidence(proof.data.snapshot,input.snapshot)||!equalEvidence(proof.data.review,input.review)||!equalEvidence(proof.data.result,{...saved,replayed:false}))return unknown();
  revalidatePath('/fulfillment/buyers');revalidatePath('/fulfillment/buyers/catalog');revalidatePath('/order');revalidatePath('/fulfillment/buyers/catalog/withdrawal');return {saved};
 }catch{return unknown();}
}
