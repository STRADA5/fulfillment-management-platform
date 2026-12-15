'use server';
import {getCustomerApprovalSession} from '@/lib/customer-portal/access-approval';
import {parseReviewedBuyerSourceForm} from '@/lib/customer-portal/account-source-contracts';
import {BuyerSourceIntentLookupSchema,parseSourceAbandonForm,retainSourceIntentUncertainty,type SourceIntentState} from '@/lib/customer-portal/source-intent-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
export async function prepareBuyerSourceIntentAction(previous:SourceIntentState,form:FormData):Promise<SourceIntentState>{
 const reply=(v:SourceIntentState)=>retainSourceIntentUncertainty(previous,v),input=parseReviewedBuyerSourceForm(form);
 if(!input)return reply({error:'Review the exact account, target source and unchanged existing-order reservations before saving this draft.'});
 const unknown=()=>reply({uncertain:true,error:'Draft save is unverified. Keep this exact review and original request key; do not create a replacement.'});
 try{const{client,user}=await getCustomerApprovalSession();if(user.id!==input.context.reviewing_actor_id)return reply({error:'The original reviewing staff identity is required.'});
  const r=await client.rpc('register_fulfillment_buyer_account_source_intent',{p_owner:input.owner,p_input:input.input,p_context:input.context,p_review:input.review,p_request:input.request});
  if(r.error){if(r.error.code==='40001')return reply({stale:true,error:'The draft context changed or is busy. Keep any earlier uncertain request locked.'});if(['42501','23505','23514','22023','PGRST202','42883'].includes(r.error.code))return reply({error:'Current permission, exact unused request and installed reviewed setup are required. No draft save was verified.'});return unknown();}
  const p=BuyerSourceIntentLookupSchema.safeParse(r.data);if(!p.success||!p.data.intent||p.data.owner_tenant_id!==input.owner||p.data.account_id!==input.input.account_id||p.data.actor_user_id!==user.id||p.data.request_id!==input.request||
   !equalEvidence(p.data.intent.input,input.input)||!equalEvidence(p.data.intent.context,input.context)||!equalEvidence(p.data.intent.review,input.review))return unknown();
  const follow=await client.rpc('read_fulfillment_buyer_account_source_intent',{p_owner:input.owner,p_account:input.input.account_id,p_request:input.request}),proof=BuyerSourceIntentLookupSchema.safeParse(follow.data);
  if(follow.error||!proof.success||!equalEvidence(proof.data,p.data))return unknown();return{lookup:proof.data};
 }catch{return unknown();}
}
export async function abandonBuyerSourceIntentAction(previous:SourceIntentState,form:FormData):Promise<SourceIntentState>{
 const reply=(v:SourceIntentState)=>retainSourceIntentUncertainty(previous,v),input=parseSourceAbandonForm(form);if(!input)return reply({error:'A reason and explicit abandonment review are required.'});
 const unknown=()=>reply({uncertain:true,error:'Abandonment is unverified. Keep the original draft locked and read its saved evidence.'});
 try{const{client,user}=await getCustomerApprovalSession(),r=await client.rpc('abandon_fulfillment_buyer_account_source_intent',{p_owner:input.owner,p_account:input.account,p_request:input.request,p_reason:input.reason});
  if(r.error)return ['42501','40001','23505','23514','22023','40400','PGRST202','42883'].includes(r.error.code)?reply({error:'The original draft could not be abandoned. Read its current saved evidence; a completed source change cannot be abandoned.'}):unknown();
  const p=BuyerSourceIntentLookupSchema.safeParse(r.data);if(!p.success||p.data.owner_tenant_id!==input.owner||p.data.account_id!==input.account||p.data.actor_user_id!==user.id||p.data.request_id!==input.request||p.data.intent?.terminal?.status!=='abandoned'||p.data.intent.terminal.reason!==input.reason)return unknown();
  const f=await client.rpc('read_fulfillment_buyer_account_source_intent',{p_owner:input.owner,p_account:input.account,p_request:input.request}),proof=BuyerSourceIntentLookupSchema.safeParse(f.data);if(f.error||!proof.success||!equalEvidence(proof.data,p.data))return unknown();return{lookup:proof.data};
 }catch{return unknown();}
}
