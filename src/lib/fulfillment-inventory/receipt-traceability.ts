import {z} from 'zod';
const count=z.number().int().nonnegative();
export const ReceiptTraceabilityResult=z.object({correction_id:z.uuid(),receipt_id:z.uuid(),batch_id:z.uuid(),actor_id:z.uuid(),request_id:z.uuid(),
 owner_id:z.uuid(),custodian_id:z.uuid().nullable(),location_id:z.uuid(),version:count.min(1),old_supplier_lot:z.string(),supplier_lot:z.string(),
 reference:z.string(),reason:z.string(),package_count:count.min(1),units_per_pack:count.min(1),expires_at:z.string().nullable(),batch_updated_at:z.string()});
export const ReceiptTraceabilityReview=z.object({actor_id:z.uuid(),owner_id:z.uuid(),custodian_id:z.uuid().nullable(),location_id:z.uuid(),
 receipt_id:z.uuid(),batch_id:z.uuid(),variant_id:z.uuid(),sku:z.string(),package_count:count.min(1),units_per_pack:count.min(1),expires_at:z.string().nullable(),
 internal_batch_reference:z.string(),original_supplier_lot:z.string(),supplier_lot:z.string(),version:count,batch_updated_at:z.string(),eligible:z.boolean(),
 last_correction:ReceiptTraceabilityResult.nullable()});
export type ReceiptTraceabilityReview=z.infer<typeof ReceiptTraceabilityReview>;
