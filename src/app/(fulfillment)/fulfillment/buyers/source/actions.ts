'use server';
import {revalidatePath} from 'next/cache';
import {getCustomerApprovalSession} from '@/lib/customer-portal/access-approval';
import {BuyerSourceResultSchema,BuyerSourceLookupSchema,parseReviewedBuyerSourceForm,retainBuyerSourceUncertainty,type BuyerSourceState} from '@/lib/customer-portal/account-source-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
export async function confirmBuyerAccountSourceAction(previous:BuyerSourceState,form:FormData):Promise<BuyerSourceState>{
 const reply=(next:BuyerSourceState)=>retainBuyerSourceUncertainty(previous,next),v=parseReviewedBuyerSourceForm(form);
 if(!v)return reply({error:'Review the exact account, changed source and unchanged existing-order reservations before confirming.'});
 const unknown=()=>reply({uncertain:true,error:'The original source change could not be verified. Keep its exact account, review and request key; do not create a replacement change.'});
 try{
  const{client,user}=await getCustomerApprovalSession();if(user.id!==v.context.reviewing_actor_id)return reply({error:'The original reviewing staff identity is required. Keep any uncertain request locked.'});
  const r=await client.rpc('confirm_fulfillment_buyer_account_source',{p_owner:v.owner,p_input:v.input,p_context:v.context,p_review:v.review,p_request:v.request});
  if(r.error){
   if(r.error.code==='40001')return reply({stale:true,error:'The exact source review changed or is busy. Keep an uncertain original change locked; do not replace its key.'});
   if(['42501','23505','23514','22023','40400'].includes(r.error.code))return reply({error:'Current business authority, exact account/source scope, unused key and explicit review are required. No saved source change was verified.'});
   if(['PGRST202','42883'].includes(r.error.code))return reply({error:'Reviewed source changes are not installed. Hosted installation requires separate approval.'});return unknown();
  }
  const p=BuyerSourceResultSchema.safeParse(r.data);if(!p.success)return unknown();const saved=p.data;
  if(saved.owner_tenant_id!==v.owner||saved.account_id!==v.input.account_id||saved.actor_user_id!==user.id||saved.request_id!==v.request||!equalEvidence(saved.input,v.input)||!equalEvidence(saved.context,v.context)||!equalEvidence(saved.review,v.review))return unknown();
  const f=await client.rpc('read_fulfillment_buyer_account_source',{p_owner:v.owner,p_account:v.input.account_id,p_request:v.request}),proof=BuyerSourceLookupSchema.safeParse(f.data);
  if(f.error||!proof.success||proof.data.owner_tenant_id!==v.owner||proof.data.account_id!==v.input.account_id||proof.data.actor_user_id!==user.id||proof.data.request_id!==v.request||!proof.data.event||!equalEvidence(proof.data.event.result,{...saved,replayed:false}))return unknown();
  revalidatePath('/fulfillment/buyers');revalidatePath('/order');return{saved};
 }catch{return unknown();}
}
