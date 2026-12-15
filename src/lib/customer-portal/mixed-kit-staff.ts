import 'server-only';
import {z} from 'zod';
import {getCustomerApprovalSession} from './access-approval';
import {MixedKitStaffScopeSchema,MixedKitStaffContextReadSchema,MixedKitStaffHistorySchema,MixedKitStaffRequestReadSchema} from './mixed-kit-staff-contracts';
import {MixedKitGenerationSchema} from './mixed-kit-minimum';
const unavailable=()=>Error('Mixed-kit staff evidence is unavailable. No policy change, empty history, replacement key or fallback is authorized.');
export async function readMixedKitStaffContext(value:unknown){
 const p=MixedKitStaffScopeSchema.safeParse(value);if(!p.success)throw unavailable();
 try{const {client,user}=await getCustomerApprovalSession();if(user.id!==p.data.actor_user_id)throw unavailable();
  const r=await client.rpc('read_fulfillment_mixed_kit_policy_context',{p_owner:p.data.owner_tenant_id,p_account:p.data.account_id}),v=MixedKitStaffContextReadSchema.safeParse(r.data);
  if(r.error||!v.success||Object.entries(p.data).some(([k,id])=>v.data[k as keyof typeof p.data]!==id))throw unavailable();return v.data;
 }catch{throw unavailable();}
}
export async function listMixedKitStaffHistory(value:unknown){
 const p=MixedKitStaffScopeSchema.extend({before:MixedKitGenerationSchema.refine(v=>v!=='0').nullable().optional()}).safeParse(value);if(!p.success)throw unavailable();
 try{const {client,user}=await getCustomerApprovalSession();if(user.id!==p.data.actor_user_id)throw unavailable();
  const r=await client.rpc('list_fulfillment_mixed_kit_policy_history',{p_owner:p.data.owner_tenant_id,p_account:p.data.account_id,p_before:p.data.before??null}),v=MixedKitStaffHistorySchema.safeParse(r.data);
  if(r.error||!v.success||v.data.owner_tenant_id!==p.data.owner_tenant_id||v.data.account_id!==p.data.account_id||v.data.actor_user_id!==p.data.actor_user_id||v.data.before!==(p.data.before??null))throw unavailable();return v.data;
 }catch{throw unavailable();}
}
export async function readMixedKitStaffRequest(value:unknown){
 const p=MixedKitStaffScopeSchema.extend({request_id:z.uuid()}).safeParse(value);if(!p.success)throw unavailable();
 try{const {client,user}=await getCustomerApprovalSession();if(user.id!==p.data.actor_user_id)throw unavailable();
  const r=await client.rpc('read_fulfillment_mixed_kit_policy_request',{p_owner:p.data.owner_tenant_id,p_account:p.data.account_id,p_request:p.data.request_id}),v=MixedKitStaffRequestReadSchema.safeParse(r.data);
  if(r.error||!v.success||Object.entries(p.data).some(([k,id])=>v.data[k as keyof typeof p.data]!==id))throw unavailable();return v.data;
 }catch{throw unavailable();}
}
