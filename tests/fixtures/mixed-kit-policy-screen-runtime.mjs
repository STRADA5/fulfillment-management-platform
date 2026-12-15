import {mixedKitStaffEvent} from './mixed-kit-staff.mjs';
// Explicit isolated-browser read fixture, never a successful policy write stub.
export function mixedKitPolicyScreenRuntime(actor){
 const event=mixedKitStaffEvent(1,'reviewed',actor),scope={owner_tenant_id:event.owner_tenant_id,account_id:event.account_id,actor_user_id:actor};
 const context={...scope,read_only:true,order_ready:false,context:{...event.request_proof.payload.context,previous_policy_id:event.id,previous_policy_version:event.policy_version}};
 const history={...scope,read_only:true,order_ready:false,before:null,latest:event,items:[event],next_cursor:null};
 return {handle(name,args){
  if(args.p_owner!==scope.owner_tenant_id||args.p_account!==scope.account_id)return null;
  if(name==='read_fulfillment_mixed_kit_policy_context')return{status:200,data:structuredClone(context)};
  if(name==='list_fulfillment_mixed_kit_policy_history'&&args.p_before===null)return{status:200,data:structuredClone(history)};
  if(name==='read_fulfillment_mixed_kit_policy_request'&&typeof args.p_request==='string'&&/^[0-9a-f-]{36}$/.test(args.p_request))return{status:200,data:{...scope,read_only:true,order_ready:false,request_id:args.p_request,event:args.p_request===event.request_id?structuredClone(event):null}};
  if(['review_fulfillment_mixed_kit_policy','revoke_fulfillment_mixed_kit_policy'].includes(name))return{status:400,data:{code:'P0001',message:'Synthetic policy writes deliberately unavailable'}};
  return null;
 }};
}

