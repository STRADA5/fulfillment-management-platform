import {z} from 'zod';
import {MixedKitGenerationSchema} from './mixed-kit-minimum';
import {MixedKitPolicyBindingSchema} from './mixed-kit-policy-binding';
import {equalEvidence} from '../fulfillment-inventory/repack-work-contracts';
const id=z.uuid().refine(v=>v===v.toLowerCase()),version=MixedKitGenerationSchema.refine(v=>v!=='0');
const clean=z.string().min(1).max(120).refine(v=>v.trim()===v&&!/[\x00-\x1f\x7f\u2028\u2029]/.test(v));
const stamp=z.iso.datetime({precision:6}).refine(v=>!v.startsWith('0000-')&&Number.isFinite(Date.parse(v)));
export const MixedKitStaffScopeSchema=z.strictObject({owner_tenant_id:id,account_id:id,actor_user_id:id});
export const MixedKitStaffReviewContextSchema=z.strictObject({owner_tenant_id:id,account_id:id,reviewing_actor_id:id,binding:MixedKitPolicyBindingSchema,
 previous_policy_id:id.nullable(),previous_policy_version:MixedKitGenerationSchema})
 .refine(v=>v.owner_tenant_id===v.binding.context.owner_tenant_id&&v.account_id===v.binding.context.account_id&&
  (v.previous_policy_id===null?v.previous_policy_version==='0':v.previous_policy_version!=='0'));
const review=z.strictObject({reference:clean,account_source_checked:z.literal(true),quantity_rule_checked:z.literal(true),independent_price_terms_required:z.literal(true)});
const result=z.strictObject({status:z.enum(['mixed_kit_policy_review_saved','mixed_kit_policy_revocation_saved']),policy_event_id:id,policy_version:version,
 owner_tenant_id:id,account_id:id,actor_user_id:id,request_id:id,audit_id:id,historical:z.literal(true),order_ready:z.literal(false),
 inventory_changed:z.literal(false),price_terms_changed:z.literal(false),payment_changed:z.literal(false),replayed:z.literal(false)});
export const MixedKitStaffPolicyEventSchema=z.strictObject({id,owner_tenant_id:id,account_id:id,source_location_id:id,policy_version:version,previous_policy_id:id.nullable(),
 decision:z.enum(['reviewed','revoked']),actor_user_id:id,request_id:id,audit_id:id,binding:MixedKitPolicyBindingSchema,
 review:z.union([review,z.strictObject({reference:clean})]),result,created_at:stamp,
 request_proof:z.strictObject({action:z.enum(['review_mixed_kit_policy','revoke_mixed_kit_policy']),payload:z.unknown(),result})})
 .refine(e=>{
  const r=e.result,reviewed=e.decision==='reviewed';
  if(r.status!==(reviewed?'mixed_kit_policy_review_saved':'mixed_kit_policy_revocation_saved')||r.policy_event_id!==e.id||r.policy_version!==e.policy_version||
   r.owner_tenant_id!==e.owner_tenant_id||r.account_id!==e.account_id||r.actor_user_id!==e.actor_user_id||r.request_id!==e.request_id||r.audit_id!==e.audit_id||
   e.binding.context.owner_tenant_id!==e.owner_tenant_id||e.binding.context.account_id!==e.account_id||e.binding.context.source_location_id!==e.source_location_id||
   !equalEvidence(r,e.request_proof.result)||(e.previous_policy_id===null?(e.policy_version!=='1'||!reviewed):e.policy_version==='1'))return false;
  if(reviewed&&!review.safeParse(e.review).success)return false;
  if(!reviewed&&Object.keys(e.review).length!==1)return false;
  const context={owner_tenant_id:e.owner_tenant_id,account_id:e.account_id,reviewing_actor_id:e.actor_user_id,binding:e.binding,
   previous_policy_id:e.previous_policy_id,previous_policy_version:(BigInt(e.policy_version)-BigInt(1)).toString()};
  const payload=reviewed?{owner_tenant_id:e.owner_tenant_id,account_id:e.account_id,context,review:e.review}:
   {owner_tenant_id:e.owner_tenant_id,account_id:e.account_id,expected_policy_id:e.previous_policy_id,reference:e.review.reference};
  return e.request_proof.action===(reviewed?'review_mixed_kit_policy':'revoke_mixed_kit_policy')&&equalEvidence(e.request_proof.payload,payload);
 });
export type MixedKitStaffPolicyEvent=z.infer<typeof MixedKitStaffPolicyEventSchema>;
const envelope={...MixedKitStaffScopeSchema.shape,read_only:z.literal(true),order_ready:z.literal(false)};
export const MixedKitStaffContextReadSchema=z.strictObject({...envelope,context:MixedKitStaffReviewContextSchema})
 .refine(v=>v.context.owner_tenant_id===v.owner_tenant_id&&v.context.account_id===v.account_id&&v.context.reviewing_actor_id===v.actor_user_id);
export const MixedKitStaffRequestReadSchema=z.strictObject({...envelope,request_id:id,event:MixedKitStaffPolicyEventSchema.nullable()})
 .refine(v=>!v.event||v.event.owner_tenant_id===v.owner_tenant_id&&v.event.account_id===v.account_id&&v.event.actor_user_id===v.actor_user_id&&v.event.request_id===v.request_id);
export const MixedKitStaffHistorySchema=z.strictObject({...envelope,before:version.nullable(),latest:MixedKitStaffPolicyEventSchema.nullable(),
 items:z.array(MixedKitStaffPolicyEventSchema).max(10),next_cursor:version.nullable()})
 .refine(v=>{
  const all=[...v.items,...(v.latest?[v.latest]:[])];
  if(all.some(e=>e.owner_tenant_id!==v.owner_tenant_id||e.account_id!==v.account_id)||new Set(v.items.map(e=>e.id)).size!==v.items.length)return false;
  if(!v.latest)return v.items.length===0&&v.next_cursor===null;
  if(v.before===null&&(v.items.length===0||!equalEvidence(v.latest,v.items[0])))return false;
  if(v.items.some((e,n)=>BigInt(e.policy_version)>BigInt(v.latest!.policy_version)||v.before!==null&&BigInt(e.policy_version)>=BigInt(v.before)||
   n>0&&BigInt(e.policy_version)>=BigInt(v.items[n-1].policy_version)))return false;
  for(let n=0;n<v.items.length-1;n++){const a=v.items[n],b=v.items[n+1];if(a.previous_policy_id!==b.id||BigInt(a.policy_version)!==BigInt(b.policy_version)+BigInt(1)||
   a.decision==='revoked'&&(b.decision!=='reviewed'||!equalEvidence(a.binding,b.binding)))return false;}
  return v.next_cursor===null||v.items.length===10&&v.next_cursor===v.items[9].policy_version;
 });
const query=z.union([z.strictObject({client:id,account:id,before:version.optional()}),z.strictObject({client:id,account:id,request:id})]);
export function parseMixedKitStaffQuery(value:unknown){const p=query.safeParse(value);return p.success?p.data:null;}
export function mixedKitStaffUrl(value:z.infer<typeof query>){const q=query.parse(value);return '/fulfillment/buyers/policy?'+new URLSearchParams(Object.entries(q).filter(([,v])=>v!==undefined) as [string,string][]).toString();}
