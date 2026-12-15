import {z} from 'zod';
export const BuyerCatalogSyncReview=z.object({owner_id:z.uuid(),actor_id:z.uuid(),account_id:z.uuid(),account_name:z.string(),pricing_tier:z.string(),
 items:z.array(z.object({product:z.object({name:z.string()}).passthrough(),pack:z.object({sku:z.string(),units_per_pack:z.number().int().positive()}).passthrough(),
  pricing:z.object({approved_pack_terms:z.object({unit_price_cents:z.number().int().positive()}).passthrough()}).passthrough()}).passthrough()).max(1000),
 blocked:z.array(z.object({product_name:z.string(),batch_id:z.uuid(),variant_id:z.uuid()})).max(1000)});
export const BuyerCatalogSyncResult=z.object({owner_id:z.uuid(),account_id:z.uuid(),actor_id:z.uuid(),request_id:z.uuid(),saved_count:z.number().int().nonnegative(),
 catalog:z.array(z.object({catalog_id:z.uuid(),catalog_event_id:z.uuid()})),inventory_changed:z.literal(false),payment_changed:z.literal(false)}).refine(v=>v.catalog.length===v.saved_count);
