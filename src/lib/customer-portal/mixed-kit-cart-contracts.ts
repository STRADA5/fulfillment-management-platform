import {z} from 'zod';
import {MixedKitBoundPolicySchema} from './mixed-kit-policy-binding';
import {CustomerProductSpecificationSchema} from './product-specification-contracts';
const uuid=z.uuid(),count=z.number().int().min(1),cents=z.number().int().min(0).max(2000000000);
const base={account_id:uuid,actor_user_id:uuid,read_only:z.literal(true),order_ready:z.literal(false),after:uuid.nullable()};
export const MixedKitCartItemSchema=z.strictObject({id:uuid,variant_id:uuid,batch_id:uuid,product_id:uuid,units_per_pack:z.union([z.literal(6),z.literal(10),z.literal(12)]),
 pack_price_event_id:uuid,catalog_version:count,product_name:z.string().min(1).max(1024),variant_name:z.string().min(1).max(1024),sku:z.string().max(1024).nullable(),
 unit_price_cents:cents.min(1).max(100000000),minimum_quantity:z.literal(1),quantity_increment:z.literal(1),maximum_quantity:count.max(100000),
 quantity_available:count,image_url:z.string().nullable(),customer_specification:CustomerProductSpecificationSchema.optional()});
const context={account_id:uuid,actor_user_id:uuid,read_only:z.literal(true),order_ready:z.literal(false),package_scope:z.literal('reviewed_mixed_kits_only'),
 portal:z.strictObject({slug:z.string().regex(/^[a-z0-9][a-z0-9-]{2,62}$/),name:z.string()}),
 account:z.strictObject({id:uuid,name:z.string(),currency:z.literal('USD'),shipping_cents:cents,tax_basis_points:z.number().int().min(0).max(10000)}),
 record:MixedKitBoundPolicySchema};
// Displayed context only. This has no pagination/completeness claim and is
// never policy authority; a current authenticated database review is required.
export const MixedKitCartContextSchema=z.strictObject(context).refine(v=>v.account_id===v.account.id&&v.account_id===v.record.policy.account_id);
export const MixedKitCartDiscoverySchema=z.discriminatedUnion('status',[
 z.strictObject({...base,status:z.literal('not_scoped')}),
 z.strictObject({...base,status:z.literal('policy_unavailable'),reason:z.enum(['revoked','review_required'])}),
 z.strictObject({...base,...context,status:z.literal('mixed_cart_context'),catalog:z.array(MixedKitCartItemSchema).max(10),next_cursor:uuid.nullable()})
]).refine(value=>{
 if(value.status!=='mixed_cart_context')return true;
 const ids=value.catalog.map(it=>it.id.toLowerCase());
 return value.account_id===value.account.id&&value.account_id===value.record.policy.account_id&&new Set(ids).size===ids.length&&
  new Set(value.catalog.map(it=>`${it.variant_id.toLowerCase()}/${it.batch_id.toLowerCase()}`)).size===value.catalog.length&&
  ids.every((id,n)=>(!value.after||id>value.after.toLowerCase())&&(n===0||id>ids[n-1]))&&
  (value.next_cursor===null||value.catalog.length===10&&value.next_cursor.toLowerCase()===ids[9]);
});
export type MixedKitCartDiscovery=z.infer<typeof MixedKitCartDiscoverySchema>;
// Discovery is a current read, not policy authority supplied by a shopper,
// reservation, quote, proof that the whole catalog was returned or a fallback.
