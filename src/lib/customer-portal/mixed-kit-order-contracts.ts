import {z} from 'zod';
import {CustomerOrderIntentPayloadSchema,CustomerOrderIntentSchema} from './order-intent-contracts';
import {CustomerOrderConfirmationSchema} from './order-confirmation-contracts';
import {CustomerProductSpecificationSchema} from './product-specification-contracts';
import {MixedKitAccountContextSchema} from './mixed-kit-context-contracts';
import {MixedKitBoundPolicySchema,evaluateBoundMixedKitPolicy} from './mixed-kit-policy-binding';
import {MixedKitRequestedLinesSchema} from './mixed-kit-minimum';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
const uuid=z.uuid(),cents=z.number().int().min(0).max(2000000000);
export const MixedKitTaxReviewSchema=z.strictObject({job_id:uuid,request_id:uuid,source_hash:z.string().regex(/^[a-f0-9]{64}$/),engine:z.enum(['manual','stripe_tax'])});
const resolved=z.strictObject({status:z.literal('mixed_kit_policy_resolved'),read_only:z.literal(true),order_ready:z.literal(false),
 current_context:MixedKitAccountContextSchema,record:MixedKitBoundPolicySchema,evaluation:z.unknown()})
 .refine(v=>{const computed=evaluateBoundMixedKitPolicy(v.record,v.current_context);return computed.status==='minimum_met'&&equalEvidence(computed,v.evaluation);});
const item=MixedKitRequestedLinesSchema.element.extend({catalog_id:uuid,catalog_version:z.number().int().positive(),product_id:uuid,
 units_per_pack:z.union([z.literal(6),z.literal(10),z.literal(12)]),pack_price_event_id:uuid,unit_price_cents:cents.min(1).max(100000000),
 minimum_quantity:z.literal(1),quantity_increment:z.literal(1),maximum_quantity:z.number().int().min(1).max(100000),
 product_name:z.string().min(1).max(1024),variant_name:z.string().min(1).max(1024),sku:z.string().max(1024).nullable(),customer_specification:CustomerProductSpecificationSchema.optional()});
export const MixedKitOrderReviewSchema=z.strictObject({status:z.literal('mixed_order_review'),read_only:z.literal(true),order_ready:z.literal(false),
 input:CustomerOrderIntentPayloadSchema,policy_context:resolved,items:z.array(item).min(1).max(50),
 totals:z.strictObject({subtotal_cents:cents,shipping_cents:cents,tax_cents:cents,total_cents:cents}),tax_review:MixedKitTaxReviewSchema.optional()})
 .refine(v=>equalEvidence(v.input.lines,v.policy_context.current_context.lines)&&v.items.length===v.input.lines.length&&v.items.every((it,n)=>{
  const line=v.input.lines[n],registered=v.policy_context.current_context.catalog.find(c=>c.variant_id===it.variant_id&&c.batch_id===it.batch_id);
  return line.variant_id===it.variant_id&&line.batch_id===it.batch_id&&line.quantity===it.quantity&&it.quantity<=it.maximum_quantity&&registered&&
   registered.product_id===it.product_id&&registered.units_per_pack===it.units_per_pack&&registered.pack_price_event_id===it.pack_price_event_id;
 })&&v.totals.subtotal_cents===v.items.reduce((sum,it)=>sum+it.unit_price_cents*it.quantity,0)&&
  v.totals.total_cents===v.totals.subtotal_cents+v.totals.shipping_cents+v.totals.tax_cents&&v.totals.total_cents===v.input.expected_total);
export type MixedKitOrderReview=z.infer<typeof MixedKitOrderReviewSchema>;
const document=z.strictObject({base_intent:CustomerOrderIntentSchema,review:MixedKitOrderReviewSchema,policy_event_id:uuid,confirmation:CustomerOrderConfirmationSchema.nullable()})
 .refine(v=>v.policy_event_id===v.review.policy_context.record.policy.policy_id&&v.base_intent.actor_user_id===v.review.policy_context.current_context.actor_user_id&&
  v.base_intent.account_id===v.review.policy_context.current_context.account_id&&v.base_intent.tenant_id===v.review.policy_context.current_context.context.owner_tenant_id&&equalEvidence(v.base_intent.payload,v.review.input)&&
  equalEvidence(v.base_intent.labels,v.review.items.map(it=>({variant_id:it.variant_id,batch_id:it.batch_id,quantity:it.quantity,product_name:it.product_name,variant_name:it.variant_name,sku:it.sku,
   ...(it.customer_specification?{customer_specification:it.customer_specification}:{})})))&&
  (v.base_intent.state==='submitted'?v.confirmation!==null&&equalEvidence(v.confirmation,v.base_intent.confirmation)&&
   v.confirmation.snapshot.source_location_id===v.review.policy_context.current_context.context.source_location_id&&
   v.confirmation.snapshot.provider_id===v.review.policy_context.current_context.dependencies.source_context.provider_id&&
   v.confirmation.payload.lines.every(line=>v.review.items.some(it=>it.variant_id===line.variant_id&&it.batch_id===line.batch_id&&it.product_id===line.product_id&&
    it.quantity===line.quantity&&it.unit_price_cents===line.unit_price_cents&&line.pricing_basis==='registered_pack_tier'&&it.pack_price_event_id===line.pack_price_event_id)):
   v.confirmation===null));
export const MixedKitOrderRequestReadSchema=z.strictObject({account_id:uuid,actor_user_id:uuid,request_id:uuid,read_only:z.literal(true),order_ready:z.literal(false),request:document.nullable()})
 .refine(v=>!v.request||(v.account_id===v.request.base_intent.account_id&&v.actor_user_id===v.request.base_intent.actor_user_id&&v.request_id===v.request.base_intent.request_id));
export const MixedKitOrderSubmittedSchema=z.strictObject({status:z.literal('mixed_order_submitted'),replayed:z.boolean(),historical:z.literal(true),order_ready:z.literal(false),document:MixedKitOrderRequestReadSchema})
 .refine(v=>v.document.request?.base_intent.state==='submitted'&&v.document.request.confirmation!==null);
// These are staged proof contracts, not actions or a customer checkout route.
// Missing request evidence is uncertainty, never proof of rollback or a new key.
