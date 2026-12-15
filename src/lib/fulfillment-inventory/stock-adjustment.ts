import {z} from 'zod';
const count=z.number().int().nonnegative();
export const StockAdjustmentReview=z.object({owner_id:z.uuid(),batch_id:z.uuid(),actor_id:z.uuid(),product_id:z.uuid(),product_name:z.string(),variant_id:z.uuid(),sku:z.string(),units_per_pack:z.number().int().positive(),location_id:z.uuid(),custodian_id:z.uuid().nullable(),lot:z.string(),expiry:z.string().nullable(),packages_on_hand:count.positive(),balance_version:count,batch_updated_at:z.string()});
export const StockDecreaseReceipt=z.object({owner_id:z.uuid(),batch_id:z.uuid(),actor_id:z.uuid(),request_id:z.uuid(),before_packages:count.positive(),after_packages:count,units_per_pack:count.positive(),reason:z.string(),payment_changed:z.literal(false)}).refine(v=>v.after_packages<v.before_packages);
