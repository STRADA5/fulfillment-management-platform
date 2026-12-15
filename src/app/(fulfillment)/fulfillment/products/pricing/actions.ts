'use server';
import {revalidatePath} from 'next/cache';
import {getFulfillmentSession} from '@/lib/fulfillment-operations/data';
import {parsePackTierPriceForm,PackTierPriceResultSchema,PackTierPriceEventSchema,type PackTierPriceState} from '@/lib/fulfillment-inventory/pack-tier-price-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
export async function approvePackTierPriceAction(_previous:PackTierPriceState,form:FormData):Promise<PackTierPriceState> {
 const input=parsePackTierPriceForm(form);if(!input)return {error:'Review the exact pack, positive price and package rules, explicit Tier 3 choice, reference and all checks. No price is approved.'};
 const unknown=():PackTierPriceState=>({uncertain:true,error:'The saved price evidence could not be verified. Keep this exact review and retry key; do not start another approval.'});
 try{
  const {client,user}=await getFulfillmentSession(),response=await client.rpc('approve_fulfillment_pack_tier_price',{
   p_owner:input.owner,p_variant:input.variant,p_snapshot:input.snapshot,p_terms:input.terms,p_review:input.review,p_request:input.request});
  if(response.error){const code=response.error.code;
   if(code==='42501')return {error:'Current business-admin, catalog and pricing authority are required. No access was granted.'};
   if(code==='40001')return {stale:true,error:'Pack or pricing review changed or is busy. Reload the current review before another approval.'};
   if(['22023','23514'].includes(code))return {error:'An eligible registered pack, initial exact prices and an already approved organization-tier basis are required. A saved initial approval cannot be overwritten here.'};
   if(['PGRST202','42883'].includes(code))return {error:'Pack tier price setup is not installed. Hosted installation needs separate approval.'};return unknown();
  }
  const parsed=PackTierPriceResultSchema.safeParse(response.data);if(!parsed.success)return unknown();const result=parsed.data;
  if(result.owner_tenant_id!==input.owner||result.variant_id!==input.variant||result.actor_user_id!==user.id||!equalEvidence(result.snapshot,input.snapshot)||!equalEvidence(result.terms,input.terms))return unknown();
  const followup=await client.rpc('read_fulfillment_pack_tier_price_event',{p_owner:input.owner,p_event:result.price_event_id}),proof=PackTierPriceEventSchema.safeParse(followup.data);
  if(followup.error||!proof.success||proof.data.request_id!==input.request||proof.data.id!==result.price_event_id||proof.data.actor_user_id!==user.id||
   !equalEvidence(proof.data.snapshot,input.snapshot)||!equalEvidence(proof.data.terms,input.terms)||!equalEvidence(proof.data.review,input.review)||!equalEvidence(proof.data.result,{...result,replayed:false}))return unknown();
  for(const path of ['/fulfillment/products','/fulfillment/products/pricing','/fulfillment/products/publication','/fulfillment/buyers','/order'])revalidatePath(path);
  return {saved:result};
 }catch{return unknown();}
}
