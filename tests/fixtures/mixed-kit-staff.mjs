import {mixedKitCartFixture} from './mixed-kit-cart.mjs';
import {mixedKitId as id} from './mixed-kit-minimum.mjs';
export function mixedKitStaffEvent(n=1,decision='reviewed',actor=id(99)){
 const f=mixedKitCartFixture(),binding=f.page.record.binding,owner=binding.context.owner_tenant_id,account=binding.context.account_id;
 const review=decision==='reviewed'?{reference:'SYNTHETIC-POLICY-REVIEW',account_source_checked:true,quantity_rule_checked:true,independent_price_terms_required:true}:{reference:'SYNTHETIC-POLICY-REVOCATION'};
 const result={status:decision==='reviewed'?'mixed_kit_policy_review_saved':'mixed_kit_policy_revocation_saved',policy_event_id:id(700+n),policy_version:String(n),
  owner_tenant_id:owner,account_id:account,actor_user_id:actor,request_id:id(800+n),audit_id:id(900+n),historical:true,order_ready:false,inventory_changed:false,price_terms_changed:false,payment_changed:false,replayed:false};
 const context={owner_tenant_id:owner,account_id:account,reviewing_actor_id:actor,binding,previous_policy_id:n===1?null:id(700+n-1),previous_policy_version:String(n-1)};
 return {id:result.policy_event_id,owner_tenant_id:owner,account_id:account,source_location_id:binding.context.source_location_id,policy_version:String(n),previous_policy_id:context.previous_policy_id,
  decision,actor_user_id:actor,request_id:result.request_id,audit_id:result.audit_id,binding,review,result,created_at:'2026-10-24T14:40:00.123456Z',
  request_proof:{action:decision==='reviewed'?'review_mixed_kit_policy':'revoke_mixed_kit_policy',payload:decision==='reviewed'?{owner_tenant_id:owner,account_id:account,context,review}:{owner_tenant_id:owner,account_id:account,expected_policy_id:context.previous_policy_id,reference:review.reference},result:structuredClone(result)}};
}
export function mixedKitStaffFixture(){
 const event=mixedKitStaffEvent(),scope={owner_tenant_id:event.owner_tenant_id,account_id:event.account_id,actor_user_id:event.actor_user_id};
 const context={...scope,read_only:true,order_ready:false,context:{...event.request_proof.payload.context,previous_policy_id:event.id,previous_policy_version:event.policy_version}};
 return {scope,event,context,history:{...scope,read_only:true,order_ready:false,before:null,latest:event,items:[event],next_cursor:null},lookup:{...scope,request_id:event.request_id,read_only:true,order_ready:false,event}};
}

