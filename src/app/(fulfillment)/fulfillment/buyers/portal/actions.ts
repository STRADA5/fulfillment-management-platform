'use server';
import {revalidatePath} from 'next/cache';
import {getCustomerApprovalSession} from '@/lib/customer-portal/access-approval';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
import {parseReviewedBuyerPortalSettingsForm,BuyerPortalSettingsResultSchema,BuyerPortalSettingsLookupSchema,retainBuyerPortalSettingsUncertainty,type BuyerPortalSettingsState} from '@/lib/customer-portal/portal-settings-contracts';
export async function confirmBuyerPortalSettingsAction(previous:BuyerPortalSettingsState,form:FormData):Promise<BuyerPortalSettingsState>{
 const reply=(next:BuyerPortalSettingsState)=>retainBuyerPortalSettingsUncertainty(previous,next),value=parseReviewedBuyerPortalSettingsForm(form);
 if(!value)return reply({error:'Review the exact portal identity and availability choice explicitly before confirmation.'});
 const unknown=()=>reply({uncertain:true,error:'The original portal-settings outcome is unverified. Keep its input, review and request key; inspect original evidence without submitting a replacement.'});
 try{const{client,user}=await getCustomerApprovalSession();if(user.id!==value.context.reviewing_actor_id)return reply({error:'The original verified staff reviewer is required.'});
  const r=await client.rpc('confirm_fulfillment_buyer_portal_settings',{p_owner:value.owner,p_input:value.input,p_context:value.context,p_review:value.review,p_request:value.request});
  if(r.error){if(r.error.code==='40001')return reply({stale:true,error:'The portal review changed or is busy. Keep any earlier uncertain request locked.'});
   if(['42501','22023','23505','23514','PGRST202','42883'].includes(r.error.code))return reply({error:'Current staff authority, exact changed settings, existing pricing approval when enabling and installed reviewed setup are required. No saved portal change was verified.'});return unknown();}
  const p=BuyerPortalSettingsResultSchema.safeParse(r.data);if(!p.success)return unknown();const saved=p.data;
  if(saved.owner_tenant_id!==value.owner||saved.actor_user_id!==user.id||saved.request_id!==value.request||!equalEvidence(saved.input,value.input)||!equalEvidence(saved.context,value.context)||!equalEvidence(saved.review,value.review))return unknown();
  const f=await client.rpc('read_fulfillment_buyer_portal_settings',{p_owner:value.owner,p_request:value.request}),proof=BuyerPortalSettingsLookupSchema.safeParse(f.data);
  if(f.error||!proof.success||proof.data.owner_tenant_id!==value.owner||proof.data.actor_user_id!==user.id||proof.data.request_id!==value.request||!proof.data.event||!equalEvidence(proof.data.event.result,{...saved,replayed:false}))return unknown();
  revalidatePath('/fulfillment/buyers');revalidatePath('/order');return{saved};
 }catch{return unknown();}
}
