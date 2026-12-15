import { z } from "zod";
import { PackSizeSchema, parsePackageCount } from "./packs";

const text = z.string().trim().min(1).max(120).regex(/^[^\x00-\x1f\x7f]+$/);
const quantity = z.number().int().min(1).max(2147483647);
const date = z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/).refine(value => {
  const time = new Date(`${value}T00:00:00Z`);
  return value.slice(0,4) !== "0000" && Number.isFinite(time.getTime()) && time.toISOString().slice(0,10) === value;
});
const fields = ["ownerTenantId", "requestId", "locationId", "custodianProviderId", "variantId", "packageCount",
  "receivingReference", "supplierLot", "manufacturedKnowledge", "manufacturedAt", "expiryKnowledge", "expiresAt", "conditionNotes"] as const;
const input = z.object({
  ownerTenantId: z.uuid(), requestId: z.uuid(), locationId: z.uuid(), custodianProviderId: z.union([z.uuid(),z.literal("")]),
  variantId: z.uuid(), packageCount: z.string(), receivingReference: text, supplierLot: text,
  manufacturedKnowledge: z.enum(["known","unknown"]), manufacturedAt: z.string(),
  expiryKnowledge: z.enum(["known","unknown"]), expiresAt: z.string(), conditionNotes: z.string().trim().max(2000),
});
export function parseReceivingForm(form: FormData) {
  const parsed = input.safeParse(Object.fromEntries(fields.map(key => [key,form.getAll(key).length === 1 ? form.get(key) : null])));
  if (!parsed.success) return null;
  const value = parsed.data;
  const packages = parsePackageCount(value.packageCount);
  if (packages === null) return null;
  const made = value.manufacturedKnowledge === "known" ? date.safeParse(value.manufacturedAt) : null;
  const expiry = value.expiryKnowledge === "known" ? date.safeParse(value.expiresAt) : null;
  if ((made && !made.success) || (expiry && !expiry.success) ||
    (value.manufacturedKnowledge === "unknown" && value.manufacturedAt !== "") ||
    (value.expiryKnowledge === "unknown" && value.expiresAt !== "")) return null;
  const manufactured = made?.success ? made.data : null, expires = expiry?.success ? expiry.data : null;
  if (manufactured && expires && expires < manufactured) return null;
  return { owner: value.ownerTenantId, request: value.requestId, location: value.locationId, custodian: value.custodianProviderId || null,
    data: { variant_id: value.variantId, package_count: packages, receiving_reference: value.receivingReference.toUpperCase(),
      supplier_lot_number: value.supplierLot, manufactured_at: manufactured, expires_at: expires, condition_notes: value.conditionNotes } };
}
const pack = z.object({ variant_id:z.uuid(), product_id:z.uuid(), product_name:z.string().min(1),
  sku:z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,31}-(S1|K6|K10|K12|K100)$/), units_per_pack:PackSizeSchema })
  .refine(value => value.sku.endsWith(value.units_per_pack === 1 ? "-S1" : `-K${value.units_per_pack}`));
export const ReceivingSetupSchema = z.object({ owner_tenant_id:z.uuid(), page:z.number().int().min(1).max(1000000), page_size:z.literal(50),
  total:z.number().int().nonnegative().max(2147483647), packs:z.array(pack).max(50),
  sources:z.array(z.object({ location_id:z.uuid(), custodian_provider_id:z.uuid().nullable(), name:z.string().min(1), code:z.string().min(1) })).max(100),
}).refine(value => value.total >= value.packs.length && new Set(value.packs.map(item=>item.variant_id)).size === value.packs.length &&
  new Set(value.sources.map(item=>item.location_id)).size === value.sources.length);
export type ReceivingSetup = z.infer<typeof ReceivingSetupSchema>;
export const ReceivingResultSchema = z.object({ receipt_id:z.uuid(), batch_id:z.uuid(), owner_tenant_id:z.uuid(),
  custodian_provider_id:z.uuid().nullable(), location_id:z.uuid(), variant_id:z.uuid(), request_id:z.uuid().optional(),
  sku:pack.shape.sku, units_per_pack:PackSizeSchema, package_count:quantity, item_count:z.number().int().positive().max(25769803764),
  receiving_reference:text, supplier_lot_number:text, manufactured_at:date.nullable(), expires_at:date.nullable(), condition_notes:z.string().max(2000),
  status:z.literal("received_into_quarantine"), batch_status_at_receipt:z.literal("quarantined"), quantity_available_at_receipt:z.literal(0),
  expired_at_receipt:z.boolean(), replayed:z.boolean(),
}).refine(value=>value.item_count===value.package_count*value.units_per_pack && value.sku.endsWith(value.units_per_pack===1?"-S1":`-K${value.units_per_pack}`));
export type ReceivingResult = z.infer<typeof ReceivingResultSchema>;
export type ReceivingState = { error?:string; uncertain?:boolean; saved?:ReceivingResult };
// A later denial cannot prove that an earlier uncertain attempt did not commit.
export function retainReceivingOutcome(previous:ReceivingState,next:ReceivingState):ReceivingState {
  return {...next,...(previous.uncertain&&!next.saved?{uncertain:true}:{})};
}
export const ReceiptListSchema=z.object({owner_tenant_id:z.uuid(),custodian_provider_id:z.uuid().nullable(),location_id:z.uuid(),
  page:z.number().int().min(1).max(1000000),page_size:z.literal(50),receipts:z.array(z.object({
    receipt_id:z.uuid(),batch_id:z.uuid(),variant_id:z.uuid(),sku:pack.shape.sku,units_per_pack:PackSizeSchema,package_count:quantity,
    item_count:z.number().int().positive().max(25769803764),receiving_reference:text,supplier_lot_number:text,
    manufactured_at:date.nullable(),expires_at:date.nullable(),expired_at_receipt:z.boolean(),condition_notes:z.string().max(2000),
    actor_user_id:z.uuid(),received_at:z.iso.datetime({offset:true}),current_batch_status:z.enum(['quarantined','available','held','recalled','expired','depleted']),
    current_quantity_available:z.number().int().nonnegative().max(2147483647),
  }).refine(value=>value.item_count===value.package_count*value.units_per_pack)).max(50),
}).refine(value=>new Set(value.receipts.map(item=>item.receipt_id)).size===value.receipts.length);
