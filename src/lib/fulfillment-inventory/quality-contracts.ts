import { z } from "zod";
import { PackSizeSchema, parsePackageCount } from "./packs";

const count=z.number().int().nonnegative().max(2147483647);
const positive=count.min(1);
const stamp=z.iso.datetime({offset:true}).refine(value=>Number.isFinite(Date.parse(value)));
const day=z.iso.date();
const text=z.string().trim().min(1).max(120).regex(/^[^\x00-\x1f\x7f]+$/);
const sku=z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,31}-(S1|K6|K10|K12|K100)$/);
const identity={receipt_id:z.uuid(),batch_id:z.uuid(),owner_tenant_id:z.uuid(),custodian_provider_id:z.uuid().nullable(),
  location_id:z.uuid(),variant_id:z.uuid(),sku,units_per_pack:PackSizeSchema,package_count:positive,
  item_count:z.number().int().positive().max(25769803764)};
const consistentPack=(value:{sku:string;units_per_pack:number;package_count:number;item_count:number})=>
  value.item_count===value.package_count*value.units_per_pack&&value.sku.endsWith(value.units_per_pack===1?"-S1":`-K${value.units_per_pack}`);
export const QualityPreviewSchema=z.object({...identity,supplier_lot_number:text,receiving_reference:text,
  manufactured_at:day.nullable(),expires_at:day.nullable(),condition_notes:z.string().max(2000),batch_updated_at:stamp,
  current_batch_status:z.enum(["quarantined","available","held","recalled","expired","depleted"]),current_batch_quantity_available:count,current_source_quantity:count,
  review:z.object({quality_event_id:z.uuid(),decision:z.enum(["release","hold"]),inspection_reference:text,review_notes:z.string().min(1).max(2000),actor_user_id:z.uuid(),reviewed_at:stamp}).nullable(),
}).refine(consistentPack);
export type QualityPreview=z.infer<typeof QualityPreviewSchema>;
export const QualityResultSchema=z.object({...identity,quality_event_id:z.uuid(),decision:z.enum(["release","hold"]),
  batch_status_at_review:z.enum(["available","held"]),quantity_available_at_review:count,source_quantity_at_review:count,
  inspection_reference:text,review_notes:z.string().min(1).max(2000),replayed:z.boolean(),
}).refine(consistentPack).refine(value=>value.decision==="release"?
  value.batch_status_at_review==="available"&&value.quantity_available_at_review===value.package_count&&value.source_quantity_at_review===value.package_count:
  value.batch_status_at_review==="held"&&value.quantity_available_at_review===0&&value.source_quantity_at_review===0);
export type QualityResult=z.infer<typeof QualityResultSchema>;
export type QualityState={error?:string;uncertain?:boolean;stale?:boolean;saved?:QualityResult};

const scalar=z.object({ownerTenantId:z.uuid(),custodianProviderId:z.union([z.uuid(),z.literal("")]),locationId:z.uuid(),receiptId:z.uuid(),
  batchId:z.uuid(),variantId:z.uuid(),sku,unitsPerPack:z.enum(["1","6","10","12"]),packageCount:z.string(),reviewedCount:z.string(),
  requestId:z.uuid(),expectedUpdatedAt:stamp,decision:z.enum(["release","hold"]),inspectionReference:text,reviewNotes:z.string().trim().min(1).max(2000)});
export function parseQualityForm(form:FormData) {
  const keys=["ownerTenantId","custodianProviderId","locationId","receiptId","batchId","variantId","sku","unitsPerPack","packageCount","reviewedCount",
    "requestId","expectedUpdatedAt","decision","inspectionReference","reviewNotes"] as const;
  const parsed=scalar.safeParse(Object.fromEntries(keys.map(key=>[key,form.getAll(key).length===1?form.get(key):null])));
  if(!parsed.success)return null;
  const value=parsed.data,packages=parsePackageCount(value.packageCount),reviewed=parsePackageCount(value.reviewedCount),size=Number(value.unitsPerPack);
  if(packages===null||reviewed!==packages||!value.sku.endsWith(size===1?"-S1":`-K${size}`))return null;
  const flags:Record<string,boolean>={};
  for(const key of ["identityChecked","conditionChecked","expiryChecked"]) {
    const entries=form.getAll(key);
    if(entries.length>1||(entries.length===1&&entries[0]!=="yes"))return null;
    flags[key]=entries.length===1;
  }
  if(value.decision==="release"&&!Object.values(flags).every(Boolean))return null;
  return {owner:value.ownerTenantId,custodian:value.custodianProviderId||null,location:value.locationId,receipt:value.receiptId,
    batch:value.batchId,variant:value.variantId,sku:value.sku,size,packages,request:value.requestId,expected:value.expectedUpdatedAt,
    data:{decision:value.decision,inspection_reference:value.inspectionReference,review_notes:value.reviewNotes,package_count:reviewed,
      identity_checked:flags.identityChecked,condition_checked:flags.conditionChecked,expiry_checked:flags.expiryChecked}};
}
