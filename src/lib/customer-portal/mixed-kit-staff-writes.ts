import 'server-only';
import {getCustomerApprovalSession} from './access-approval';
import {readMixedKitStaffRequest} from './mixed-kit-staff';
import {MixedKitStaffWriteSchema,matchesMixedKitStaffWrite,type MixedKitStaffWrite} from './mixed-kit-staff-write-contracts';
type Document=Awaited<ReturnType<typeof readMixedKitStaffRequest>>;
export type MixedKitStaffWriteResult={status:'not_sent'|'uncertain';error:string}|{status:'verified';document:Document};
const uncertain=():MixedKitStaffWriteResult=>({status:'uncertain',error:'Original policy outcome is unverified. Keep the exact account, actor, full review and original key; no replacement or activation is inferred.'});
const notSent=():MixedKitStaffWriteResult=>({status:'not_sent',error:'Exact reviewed policy input and current staff identity are required. No mutation was sent by this attempt; prior uncertainty remains locked.'});
async function original(input:MixedKitStaffWrite):Promise<MixedKitStaffWriteResult>{
 try{const document=await readMixedKitStaffRequest({owner_tenant_id:input.owner_tenant_id,account_id:input.account_id,actor_user_id:input.actor_user_id,request_id:input.request_id});
  return matchesMixedKitStaffWrite(document,input)?{status:'verified',document}:uncertain();
 }catch{return uncertain();}
}
export async function recoverMixedKitStaffPolicy(value:unknown):Promise<MixedKitStaffWriteResult>{
 const p=MixedKitStaffWriteSchema.safeParse(value);return p.success?original(p.data):uncertain();
}
// Not imported by a route/action/UI yet. Never trust the mutation pointer or
// retry automatically; independently read the exact own original after dispatch.
export async function saveMixedKitStaffPolicy(value:unknown):Promise<MixedKitStaffWriteResult>{
 const p=MixedKitStaffWriteSchema.safeParse(value);if(!p.success)return notSent();const input=p.data;
 let session:Awaited<ReturnType<typeof getCustomerApprovalSession>>;
 try{session=await getCustomerApprovalSession();if(session.user.id!==input.actor_user_id)return notSent();}catch{return notSent();}
 try{if(input.decision==='reviewed')await session.client.rpc('review_fulfillment_mixed_kit_policy',{p_owner:input.owner_tenant_id,p_account:input.account_id,p_context:input.context,p_review:input.review,p_request:input.request_id});
  else await session.client.rpc('revoke_fulfillment_mixed_kit_policy',{p_owner:input.owner_tenant_id,p_account:input.account_id,p_expected_policy:input.expected_policy_id,p_reference:input.reference,p_request:input.request_id});
 }catch{/* Lost or failed dispatch still requires independent same-original proof. */}
 return original(input);
}
