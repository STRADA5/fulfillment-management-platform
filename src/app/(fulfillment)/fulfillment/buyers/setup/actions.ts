'use server';
import {revalidatePath} from 'next/cache';
import {getCustomerApprovalSession} from '@/lib/customer-portal/access-approval';
import {BuyerSetupResultSchema,BuyerSetupLookupSchema,parseReviewedBuyerSetupForm,retainBuyerSetupUncertainty,type BuyerSetupState} from '@/lib/customer-portal/account-setup-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
// SQL requires the exact durably registered original draft before creation.
export async function confirmBuyerAccountSetupAction(previous:BuyerSetupState,form:FormData):Promise<BuyerSetupState>{
 const reply=(next:BuyerSetupState)=>retainBuyerSetupUncertainty(previous,next),value=parseReviewedBuyerSetupForm(form);
 if(!value)return reply({error:'Review the exact address, approved terms and stock source before confirming account creation.'});
 const unknown=()=>reply({uncertain:true,error:'The original setup outcome could not be verified. Keep its exact input, review and request key; do not create a replacement account.'});
 try{
  const{client,user}=await getCustomerApprovalSession();if(user.id!==value.context.reviewing_actor_id)return reply({error:'The reviewing staff identity changed. Keep an uncertain original request locked and sign in as its original reviewer.'});
  const r=await client.rpc('confirm_fulfillment_buyer_account_setup',{p_owner:value.owner,p_input:value.input,p_context:value.context,p_review:value.review,p_request:value.request});
  if(r.error){
   if(r.error.code==='42501')return reply({error:'Current verified business-admin access is required. No customer membership was granted.'});
   if(r.error.code==='40001')return reply({stale:true,error:'The setup review changed or is busy. Only a definite first-attempt rejection permits a new review; keep any uncertain original request locked.'});
   if(r.error.code==='23505')return reply({error:'The original request key conflicts with another payload. Do not replace an uncertain key.'});
   if(['22023','23514'].includes(r.error.code))return reply({error:'Exact approved pricing, address, source and explicit review are required. No saved account was verified.'});
   if(['PGRST202','42883'].includes(r.error.code))return reply({error:'Reviewed account setup is not installed. Hosted installation requires separate approval.'});return unknown();
  }
  const parsed=BuyerSetupResultSchema.safeParse(r.data);if(!parsed.success)return unknown();const saved=parsed.data;
  if(saved.owner_tenant_id!==value.owner||saved.actor_user_id!==user.id||saved.request_id!==value.request||!equalEvidence(saved.input,value.input)||!equalEvidence(saved.context,value.context)||!equalEvidence(saved.review,value.review))return unknown();
  const follow=await client.rpc('read_fulfillment_buyer_account_setup',{p_owner:value.owner,p_request:value.request});const proof=BuyerSetupLookupSchema.safeParse(follow.data);
  if(follow.error||!proof.success||proof.data.owner_tenant_id!==value.owner||proof.data.actor_user_id!==user.id||proof.data.request_id!==value.request||!proof.data.event||
   !equalEvidence(proof.data.event.result,{...saved,replayed:false}))return unknown();
  revalidatePath('/fulfillment/buyers');revalidatePath('/order');return{saved};
 }catch{return unknown();}
}
