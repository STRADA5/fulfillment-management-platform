import {z} from 'zod';
const id=z.uuid(),count=z.number().int().nonnegative();
export const SharedSourceReview=z.object({owner_id:id,account_id:id,account_name:z.string(),actor_id:id,pricing_tier:z.string(),
 items:z.array(z.object({name:z.string(),terms:z.looseObject({variant_id:id,product_id:id,size:z.union([z.literal(1),z.literal(6),z.literal(10),z.literal(12),z.literal(100)]),sku:z.string(),publication_id:id,unit_price_cents:count.positive(),minimum_quantity:z.literal(1),quantity_increment:z.literal(1),maximum_quantity:count.positive()})})).max(1000),unpriced_packages:count});
export const SharedSourceApproval=z.object({owner_id:id,account_id:id,actor_id:id,request_id:id,approved_packages:count,unpriced_packages:count,
 prices_changed:z.literal(false),stock_changed:z.literal(false),access_granted:z.literal(false),payments_changed:z.literal(false)});
