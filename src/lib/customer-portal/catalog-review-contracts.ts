import {z} from 'zod';
import {BuyerAccountPricePlan} from './buyer-price-plans';
import {PackSizeSchema} from '@/lib/fulfillment-inventory/packs';
import {ProductClassificationSchema} from '@/lib/fulfillment-inventory/product-setup-contracts';
import {PackTierPolicySchema} from '@/lib/fulfillment-inventory/pack-tier-price-contracts';
const stamp=z.iso.datetime({offset:true}).refine(value=>Number.isFinite(Date.parse(value)));
const positive=z.number().int().min(1).max(2147483647);
const price=z.number().int().min(1).max(100000000);
const tier=BuyerAccountPricePlan;
const approved=PackTierPolicySchema.safeExtend({price_event_id:z.uuid(),pricing_tier:tier});
const catalog=z.strictObject({id:z.uuid(),version:positive,active:z.boolean(),unit_price_cents:price,
 minimum_quantity:positive,quantity_increment:positive,maximum_quantity:z.number().int().min(1).max(100000),
 price_tiers:z.array(z.strictObject({minimum_quantity:positive,unit_price_cents:price})).max(20),pack_price_event_id:z.uuid().nullable()})
 .refine(value=>value.minimum_quantity<=value.maximum_quantity);
export const BuyerCatalogRowSchema=catalog;
export const BuyerCatalogReviewSchema=z.strictObject({preview_only:z.literal(true),inventory_changed:z.literal(false),catalog_saved:z.literal(false),owner_tenant_id:z.uuid(),
 account:z.strictObject({id:z.uuid(),name:z.string().min(2).max(120),commercial_version:positive,currency:z.literal('USD'),pricing_tier:tier.nullable()}),
 source:z.strictObject({location_id:z.uuid(),location_name:z.string().min(2).max(120),location_version:positive,custodian_provider_id:z.uuid().nullable(),
  balance_id:z.uuid(),balance_version:positive,available_packages:positive,batch_available_packages:positive}),
 product:z.strictObject({id:z.uuid(),name:z.string().min(1).max(120),family_code:z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,31}$/).refine(value=>value.trim()===value),
  classification:ProductClassificationSchema,requires_age_gate:z.boolean(),compliance_summary:z.string().nullable(),updated_at:stamp}),
 pack:z.strictObject({variant_id:z.uuid(),name:z.string().min(1),sku:z.string().max(36),units_per_pack:PackSizeSchema,inventory_only:z.literal(false),
  currency:z.literal('USD'),base_price_cents:price,updated_at:stamp}),
 lot:z.strictObject({batch_id:z.uuid(),lot_number:z.string().min(1),supplier_lot_number:z.string().min(1),manufactured_at:z.iso.date().nullable(),expires_at:z.iso.date(),
  origin:z.enum(['receipt','repack']),source_receipt_id:z.uuid(),quality_event_id:z.uuid(),parent_batch_id:z.uuid().nullable(),
  parent_generation:z.string().refine(value=>value.length<=19&&value.trim()===value&&/^(0|[1-9]\d*)$/.test(value)&&BigInt(value)<=BigInt('9223372036854775807')).nullable(),updated_at:stamp}),
 pricing:z.strictObject({mode:z.enum(['standard','organization_tier']),approved_by:z.uuid(),approval_reference:z.string().min(1),created_at:stamp,approved_pack_terms:approved.nullable()}),
 existing_catalog:catalog.nullable(),
}).refine(value=>value.pack.sku===value.product.family_code+(value.pack.units_per_pack===1?'-S1':'-K'+value.pack.units_per_pack))
 .refine(value=>value.lot.origin==='receipt'?value.lot.parent_batch_id===null&&value.lot.parent_generation===null:
  value.lot.parent_batch_id!==null&&value.lot.parent_generation!==null&&value.lot.parent_batch_id!==value.lot.batch_id)
 .refine(value=>value.pricing.mode==='standard'?value.pricing.approved_pack_terms===null:
  value.pricing.approved_pack_terms!==null&&value.pricing.approved_pack_terms.pricing_tier===value.account.pricing_tier);
export type BuyerCatalogReview=z.infer<typeof BuyerCatalogReviewSchema>;
