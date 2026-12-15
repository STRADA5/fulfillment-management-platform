import {z} from "zod";
import {PackSizeSchema} from "./packs";
import {parseQualityForm} from "./quality-contracts";
const count=z.number().int().nonnegative().max(2147483647),positive=count.min(1);
const stamp=z.iso.datetime({offset:true}).refine(value=>Number.isFinite(Date.parse(value)));
// Decimal text preserves PostgreSQL bigint without rounding or throwing on
// malformed input while refinements are being evaluated.
const generation=z.string().regex(/^(0|[1-9][0-9]{0,18})$/).refine(value=>value.length<19||value<="9223372036854775807");
const sku=z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,31}-(S1|K6|K10|K12|K100)$/);
const status=z.enum(["quarantined","available","held","recalled","expired","depleted"]);
const pack={sku,units_per_pack:PackSizeSchema,package_count:positive,item_count:z.number().int().positive().max(25769803764)};
const consistent=(v:{sku:string;units_per_pack:number;package_count:number;item_count:number})=>v.item_count===v.units_per_pack*v.package_count&&v.sku.endsWith(v.units_per_pack===1?"-S1":`-K${v.units_per_pack}`);
const scope={owner_tenant_id:z.uuid(),custodian_provider_id:z.uuid().nullable(),location_id:z.uuid()};
export const OutputQualityResultSchema=z.object({...scope,...pack,quality_event_id:z.uuid(),batch_id:z.uuid(),repack_event_id:z.uuid(),variant_id:z.uuid(),parent_generation:generation,
  decision:z.enum(["release","hold"]),batch_status_at_review:z.enum(["available","held"]),quantity_available_at_review:count,source_quantity_at_review:count,
  inspection_reference:z.string().trim().min(1).max(120),review_notes:z.string().trim().min(1).max(2000),replayed:z.boolean(),
}).refine(consistent).refine(v=>v.decision==="release"?v.batch_status_at_review==="available"&&v.quantity_available_at_review===v.package_count&&v.source_quantity_at_review===v.package_count:
  v.batch_status_at_review==="held"&&v.quantity_available_at_review===0&&v.source_quantity_at_review===0);
export const OutputQualityPreviewSchema=z.object({...scope,review_only:z.literal(true),inventory_changed:z.literal(false),quality_release_supported:z.literal(true),
  repack_event_id:z.uuid(),parent_generation:generation,blockers:z.array(z.string().min(1).max(120)).max(30),
  output:z.object({...pack,batch_id:z.uuid(),variant_id:z.uuid(),current_status:status,current_quantity_available:count,current_updated_at:stamp,
    manufactured_at:z.iso.date().nullable(),expires_at:z.iso.date().nullable()}).refine(consistent),
  parent:z.object({batch_id:z.uuid(),receipt_id:z.uuid(),sku,supplier_lot_number:z.string().min(1).max(120),current_status:status,
    current_quantity_available:count,history_complete_at_conversion:z.boolean()}),
  work:z.object({work_id:z.uuid(),status:z.enum(["staged","completed","cancelled","reconciled"]),version:positive}).nullable(),
  review:z.object({quality_event_id:z.uuid(),decision:z.enum(["release","hold"]),actor_user_id:z.uuid(),reviewed_at:stamp,result:OutputQualityResultSchema}).nullable(),
}).refine(v=>!v.review||(v.review.result.batch_id===v.output.batch_id&&v.review.result.repack_event_id===v.repack_event_id&&v.review.result.owner_tenant_id===v.owner_tenant_id&&
  v.review.result.custodian_provider_id===v.custodian_provider_id&&v.review.result.location_id===v.location_id&&v.review.result.quality_event_id===v.review.quality_event_id&&v.review.result.decision===v.review.decision&&
  v.review.result.sku===v.output.sku&&v.review.result.variant_id===v.output.variant_id&&v.review.result.units_per_pack===v.output.units_per_pack&&v.review.result.package_count===v.output.package_count));
export type OutputQualityPreview=z.infer<typeof OutputQualityPreviewSchema>;
export type OutputQualityState={error?:string;uncertain?:boolean;stale?:boolean;saved?:z.infer<typeof OutputQualityResultSchema>};
export const OutputQualityListSchema=z.object({...scope,items:z.array(z.object({batch_id:z.uuid(),repack_event_id:z.uuid(),created_at:stamp,sku,units_per_pack:PackSizeSchema,
  package_count:positive,status,review_decision:z.enum(["release","hold"]).nullable(),operation_reference:z.string().min(1).max(120)})
  .refine(v=>v.sku.endsWith(v.units_per_pack===1?"-S1":`-K${v.units_per_pack}`))).max(50),has_more:z.boolean()})
  .refine(v=>new Set(v.items.map(item=>item.batch_id)).size===v.items.length&&(!v.has_more||v.items.length===50));
export function parseOutputQualityForm(form:FormData) {
  if(form.getAll("repackEventId").length!==1||form.getAll("parentGeneration").length!==1)return null;
  const event=z.uuid().safeParse(form.get("repackEventId")),gen=generation.safeParse(form.get("parentGeneration"));if(!event.success||!gen.success)return null;
  // Reuse the strict complete-package inspection parser, never a client total.
  const copy=new FormData();for(const [key,value] of form)copy.append(key,value);copy.set("receiptId",event.data);
  const parsed=parseQualityForm(copy);return parsed?{...parsed,event:event.data,generation:gen.data}:null;
}
