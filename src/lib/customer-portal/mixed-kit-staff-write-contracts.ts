import {z} from 'zod';
import {MixedKitStaffScopeSchema,MixedKitStaffReviewContextSchema,MixedKitStaffRequestReadSchema} from './mixed-kit-staff-contracts';
import {equalEvidence} from '../fulfillment-inventory/repack-work-contracts';
const id=MixedKitStaffScopeSchema.shape.account_id;
const reference=z.string().min(1).max(120).refine(v=>v===v.trim()&&!/[\x00-\x1f\x7f\u2028\u2029]/.test(v));
export const MixedKitStaffReviewWriteSchema=MixedKitStaffScopeSchema.extend({decision:z.literal('reviewed'),request_id:id,context:MixedKitStaffReviewContextSchema,
 review:z.strictObject({reference,account_source_checked:z.literal(true),quantity_rule_checked:z.literal(true),independent_price_terms_required:z.literal(true)})})
 .refine(v=>v.owner_tenant_id===v.context.owner_tenant_id&&v.account_id===v.context.account_id&&v.actor_user_id===v.context.reviewing_actor_id);
export const MixedKitStaffRevokeWriteSchema=MixedKitStaffScopeSchema.extend({decision:z.literal('revoked'),request_id:id,expected_policy_id:id,reference});
export const MixedKitStaffWriteSchema=z.union([MixedKitStaffReviewWriteSchema,MixedKitStaffRevokeWriteSchema]);
export type MixedKitStaffWrite=z.infer<typeof MixedKitStaffWriteSchema>;
export function mixedKitStaffWritePayload(v:MixedKitStaffWrite){
 return v.decision==='reviewed'?{owner_tenant_id:v.owner_tenant_id,account_id:v.account_id,context:v.context,review:v.review}:
  {owner_tenant_id:v.owner_tenant_id,account_id:v.account_id,expected_policy_id:v.expected_policy_id,reference:v.reference};
}
export function matchesMixedKitStaffWrite(value:unknown,input:MixedKitStaffWrite){
 const parsed=MixedKitStaffRequestReadSchema.safeParse(value);if(!parsed.success)return false;
 const v=parsed.data,e=v.event;
 return !!e&&v.owner_tenant_id===input.owner_tenant_id&&v.account_id===input.account_id&&v.actor_user_id===input.actor_user_id&&v.request_id===input.request_id&&
  e.decision===input.decision&&equalEvidence(e.request_proof.payload,mixedKitStaffWritePayload(input));
}
