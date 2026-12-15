import {z} from 'zod';
const text=(max:number)=>z.string().min(1).max(max).refine(s=>s===s.trim()&&!/[\x00-\x1f\x7f]/.test(s));
const cents=z.number().int().min(1).max(1000000000);
const packPrices=z.strictObject({single:cents,six:cents,ten:cents,twelve:cents});
export const DraftPrices=z.strictObject({tier_2:packPrices,tier_3:packPrices,retail:packPrices});
export const CostRow=z.strictObject({id:z.uuid(),owner_tenant_id:z.uuid(),source_code:text(80),name:text(200),specification:text(300),
 source_pack_count:z.number().int().min(1).max(100000).nullable(),actual_cost_cents:z.number().int().min(1).max(100000000),
 version:z.number().int().positive(),draft_prices:DraftPrices.nullable(),source_row:z.number().int().positive().nullable(),review_notes:z.array(z.string().max(1000)).max(30)});
export type PricingCostRow=z.infer<typeof CostRow>;
export const ApprovedPriceRow=z.strictObject({source_code:text(80),name:text(200),specification:text(300),
 tier_2:packPrices,tier_3:packPrices,review_notes:z.array(z.string().max(1000)).max(30)});
export const PreservedPriceRow=z.strictObject({source_code:text(80),name:text(200),specification:text(300),individual_cents:cents,source_package_label:text(120)});
export const PricingWorksheet=z.strictObject({owner_tenant_id:z.uuid(),owner_name:text(200),can_edit_costs:z.boolean(),
 approved_wholesale:z.array(ApprovedPriceRow).max(1000),preserved_prices:z.array(PreservedPriceRow).max(1000).default([]),cost_rows:z.array(CostRow).max(1000),retail_multiplier:z.union([z.literal(6),z.literal(7)]),retail_approved:z.literal(false)})
 .refine(x=>x.can_edit_costs||x.cost_rows.length===0);
export const CostEdit=z.strictObject({ownerTenantId:z.uuid(),rowId:z.uuid(),requestId:z.uuid(),expectedVersion:z.number().int().min(0).max(2147483646),
 sourceCode:text(80),name:text(200),specification:text(300),sourcePackCount:z.number().int().min(1).max(100000).nullable(),actualCostCents:z.number().int().min(1).max(100000000)});
export const CostEditReceipt=z.strictObject({owner_tenant_id:z.uuid(),request_id:z.uuid(),actor_user_id:z.uuid(),row:CostRow,
 status:z.literal('cost_saved_prices_are_drafts'),prices_published:z.literal(false),inventory_changed:z.literal(false),payments_changed:z.literal(false),replayed:z.boolean()})
 .refine(x=>x.row.owner_tenant_id===x.owner_tenant_id);
export type CostEditState={saved?:z.infer<typeof CostEditReceipt>;error?:string;uncertain?:boolean;stale?:boolean};
