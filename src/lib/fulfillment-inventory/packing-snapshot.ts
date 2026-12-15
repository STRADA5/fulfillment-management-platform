import {z} from 'zod';
import {PackSizeSchema} from './packs';
const count=z.number().int().nonnegative().max(2147483647);
const timestamp=z.iso.datetime({offset:true});
const line=z.strictObject({reservation_id:z.uuid(),order_item_id:z.uuid(),variant_id:z.uuid(),batch_id:z.uuid(),
 sku:z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,31}-(S1|K6|K10|K12|K100)$/),units_per_pack:PackSizeSchema,
 allocated_packages:count.refine(n=>n>0),allocated_contents:z.number().int().positive().max(2147483647*12),
 reservation_updated_at:timestamp,item_updated_at:timestamp,batch_updated_at:timestamp,balance_version:count.refine(n=>n>0),
 source_available_packages:count,batch_available_packages:count,lot_number:z.string().min(1),supplier_lot_number:z.string().min(1),
 manufactured_at:z.iso.date().nullable(),expires_at:z.iso.date()})
 .refine(v=>v.allocated_contents===v.allocated_packages*v.units_per_pack&&v.sku.endsWith(v.units_per_pack===1?'-S1':`-K${v.units_per_pack}`));
export const PackingSnapshotSchema=z.strictObject({preview_only:z.literal(true),inventory_changed:z.literal(false),packing_saved:z.literal(false),confirmation_supported:z.literal(false),
 owner_tenant_id:z.uuid(),custodian_provider_id:z.uuid().nullable(),location_id:z.uuid(),order_id:z.uuid(),order_updated_at:timestamp,
 linked_order_id:z.uuid(),linked_order_version:count.refine(n=>n>0),lines:z.array(line).min(1).max(200)})
 .refine(v=>new Set(v.lines.map(l=>l.reservation_id)).size===v.lines.length&&new Set(v.lines.map(l=>l.order_item_id)).size===v.lines.length&&
   v.lines.every(l=>v.lines.filter(other=>other.sku===l.sku).every(other=>other.variant_id===l.variant_id&&other.units_per_pack===l.units_per_pack)));
export type PackingSnapshot=z.infer<typeof PackingSnapshotSchema>;
// This read has no packed-count persistence. Never turn allocated_packages into
// "remaining to scan" or a successful packed result without the future commit.
