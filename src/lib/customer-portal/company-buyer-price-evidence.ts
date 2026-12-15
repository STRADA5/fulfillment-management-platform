import {z}from'zod';
import {PackTierPolicySchema}from'@/lib/fulfillment-inventory/pack-tier-price-contracts';
const id=z.uuid(),version=z.number().int().positive(),cents=z.number().int().min(1).max(100000000);
const units=z.union([z.literal(1),z.literal(6),z.literal(10),z.literal(12),z.literal(100)]);
const plan=z.enum(['retail','tier_2','top_tier','internal_cost']);
const internal=z.strictObject({price_mode:z.literal('internal_cost'),route_id:id,route_version:version,product_id:id,pack_count:units,
 purchase_basis:z.strictObject({purchase_units:z.number().int().min(1).max(100000),purchase_cost_cents:cents}),unit_price_cents:cents})
 .refine(v=>v.unit_price_cents===Math.round(v.purchase_basis.purchase_cost_cents*v.pack_count/v.purchase_basis.purchase_units));
const selling=z.strictObject({price_mode:z.enum(['retail','tier_2','top_tier']),book_id:id,book_version:version,link_version:version,
 pack_count:units,offer_kind:z.literal('standard'),unit_price_cents:cents,named_source_index:z.number().int().nonnegative().optional(),
 named_sheet:z.strictObject({owner_tenant_id:id,plan_key:z.literal('top-tier'),version,source_sha256:z.string().regex(/^[a-f0-9]{64}$/)}).optional()})
 .refine(v=>(v.price_mode==='top_tier')===(v.named_sheet!==undefined&&v.named_source_index!==undefined));
export const CompanyBuyerPriceEvidenceSchema=z.strictObject({anchor_id:id,route_id:id,route_version:version,plan,
 selection:z.union([internal,selling]),terms:PackTierPolicySchema})
 .refine(v=>v.plan===v.selection.price_mode&&v.terms.unit_price_cents===v.selection.unit_price_cents&&
  (v.selection.price_mode!=='internal_cost'||(v.route_id===v.selection.route_id&&v.route_version===v.selection.route_version)));
