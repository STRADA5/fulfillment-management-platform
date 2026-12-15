import {z} from "zod";
import {PackSizeSchema} from "./packs";
const count=z.number().int().nonnegative().max(2147483647),positive=count.min(1);
const stamp=z.iso.datetime({offset:true}).refine(v=>Number.isFinite(Date.parse(v)));
const reference=z.string().trim().min(1).max(120).regex(/^[^\x00-\x1f\x7f]+$/);
const notes=z.string().trim().min(1).max(2000);
const sku=z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,31}-(S1|K6|K10|K12|K100)$/);
const scope={owner_tenant_id:z.uuid(),custodian_provider_id:z.uuid().nullable(),location_id:z.uuid()};
const batchStatus=z.enum(["available","held","quarantined","recalled","expired","depleted"]);
const pack={variant_id:z.uuid(),sku,units_per_pack:PackSizeSchema,package_count:positive};
const packMatches=(v:{sku:string;units_per_pack:number})=>v.sku.endsWith(v.units_per_pack===1?"-S1":`-K${v.units_per_pack}`);
const planOutput=z.object(pack).refine(packMatches);
export const RepackPlanSchema=z.object({...scope,preview_only:z.literal(true),inventory_changed:z.literal(false),product_id:z.uuid(),family_code:reference,
 source:z.object({...pack,receipt_id:z.uuid(),batch_id:z.uuid(),quality_event_id:z.uuid(),batch_quantity_available:positive,source_quantity_available:positive,
  batch_updated_at:stamp,balance_version:positive,supplier_lot_number:reference,manufactured_at:z.iso.date().nullable(),expires_at:z.iso.date()}).refine(packMatches),
 input_item_count:positive,output_item_count:positive,outputs:z.array(planOutput).min(1).max(2),remaining_source_packages:count,
}).refine(v=>v.input_item_count===v.output_item_count&&v.input_item_count===v.source.package_count*v.source.units_per_pack&&
 v.outputs.reduce((sum,o)=>sum+o.package_count*o.units_per_pack,0)===v.input_item_count&&
 new Set(v.outputs.map(o=>o.variant_id)).size===v.outputs.length&&new Set(v.outputs.map(o=>o.units_per_pack)).size===v.outputs.length&&
 v.source.batch_quantity_available===v.source.source_quantity_available&&v.source.package_count+v.remaining_source_packages===v.source.source_quantity_available&&
 v.source.sku===(v.source.units_per_pack===1?`${v.family_code}-S1`:`${v.family_code}-K${v.source.units_per_pack}`)&&
 v.outputs.every(o=>o.sku===(o.units_per_pack===1?`${v.family_code}-S1`:`${v.family_code}-K${o.units_per_pack}`)));
export type RepackPlan=z.infer<typeof RepackPlanSchema>;
const shared={...scope,work_id:z.uuid(),status:z.enum(["staged","completed","cancelled","reconciled"]),version:positive,created_by:z.uuid(),operation_reference:reference,
 source_batch_id:z.uuid(),full_batch_packages_held_at_stage:positive,requires_reconciliation:z.boolean(),plan_at_stage:RepackPlanSchema};
const samePlanScope=(v:{owner_tenant_id:string;custodian_provider_id:string|null;location_id:string;source_batch_id:string;full_batch_packages_held_at_stage:number;plan_at_stage:RepackPlan})=>
 v.owner_tenant_id===v.plan_at_stage.owner_tenant_id&&v.custodian_provider_id===v.plan_at_stage.custodian_provider_id&&v.location_id===v.plan_at_stage.location_id&&
 v.source_batch_id===v.plan_at_stage.source.batch_id&&v.full_batch_packages_held_at_stage===v.plan_at_stage.source.source_quantity_available;
const eventSchema=z.object({event_id:z.uuid(),event_type:z.enum(["staged","completed","cancelled_untouched","exception_reported","reconciled"]),
 version:positive,actor_user_id:z.uuid(),created_at:stamp,evidence:z.record(z.string(),z.unknown())});
export const RepackWorkSchema=z.object({...shared,current_batch_status:batchStatus,current_batch_quantity:count,current_batch_updated_at:stamp,
 current_source_quantity:count,current_balance_version:positive,events:z.array(eventSchema).min(1).max(10),
}).refine(samePlanScope).refine(v=>v.events.length===v.version&&new Set(v.events.map(e=>e.event_id)).size===v.events.length&&
 v.events.every((e,n)=>e.version===n+1)&&v.events[0].event_type==="staged"&&v.events[0].actor_user_id===v.created_by&&
 v.events.at(-1)?.event_type===(v.status==="staged"?(v.requires_reconciliation?"exception_reported":"staged"):v.status==="cancelled"?"cancelled_untouched":v.status)&&
 (!v.requires_reconciliation||v.status==="staged"));
export type RepackWork=z.infer<typeof RepackWorkSchema>;
export const RepackWorkListSchema=z.object({...scope,items:z.array(z.object({...shared,status:z.literal("staged"),created_at:stamp}).refine(samePlanScope)).max(50),has_more:z.boolean(),
 next_cursor:z.object({before_created_at:stamp,before_id:z.uuid()}).nullable(),
}).refine(v=>new Set(v.items.map(i=>i.work_id)).size===v.items.length&&v.items.every(i=>i.owner_tenant_id===v.owner_tenant_id&&i.custodian_provider_id===v.custodian_provider_id&&i.location_id===v.location_id)&&
 (v.has_more?v.items.length===50&&v.next_cursor?.before_id===v.items.at(-1)?.work_id&&v.next_cursor?.before_created_at===v.items.at(-1)?.created_at:v.next_cursor===null));
export const CancelWorkResultSchema=z.object({work_id:z.uuid(),status_at_cancel:z.literal("cancelled"),version_at_cancel:positive,source_batch_status_at_cancel:z.literal("available"),
 source_batch_id:z.uuid(),source_quantity_at_cancel:positive,inventory_deducted:z.literal(false),replayed:z.boolean()});
const conversionOutput=z.object({...pack,batch_id:z.uuid(),internal_lot_number:z.string(),item_count:positive,status_at_repack:z.literal("quarantined"),quantity_available_at_repack:z.literal(0)})
 .refine(v=>packMatches(v)&&v.item_count===v.units_per_pack*v.package_count&&v.internal_lot_number===`REPACK-${v.batch_id}`);
export const CompleteWorkResultSchema=z.object({work_id:z.uuid(),status_at_completion:z.literal("completed"),version_at_completion:positive,
 source_batch_status_at_completion:z.enum(["available","depleted"]),inventory_deducted:z.literal(true),replayed:z.boolean(),
 conversion:z.object({...scope,repack_event_id:z.uuid(),source_batch_id:z.uuid(),source_receipt_id:z.uuid(),product_id:z.uuid(),source_sku:sku,
  source_units_per_pack:PackSizeSchema,source_package_count:positive,input_item_count:positive,output_item_count:positive,
  source_batch_quantity_available_at_repack:count,source_quantity_available_at_repack:count,supplier_lot_number:reference,manufactured_at:z.iso.date().nullable(),expires_at:z.iso.date(),
  operation_reference:reference,notes,outputs:z.array(conversionOutput).min(1).max(2),replayed:z.literal(false)}),
}).refine(v=>v.conversion.input_item_count===v.conversion.source_package_count*v.conversion.source_units_per_pack&&
 v.conversion.output_item_count===v.conversion.input_item_count&&v.conversion.outputs.reduce((sum,o)=>sum+o.item_count,0)===v.conversion.input_item_count&&
 new Set(v.conversion.outputs.map(o=>o.batch_id)).size===v.conversion.outputs.length&&new Set(v.conversion.outputs.map(o=>o.variant_id)).size===v.conversion.outputs.length&&
 v.conversion.source_batch_quantity_available_at_repack===v.conversion.source_quantity_available_at_repack&&
 v.source_batch_status_at_completion===(v.conversion.source_quantity_available_at_repack===0?"depleted":"available"));
export const RepackReasonSchema=z.enum(["interrupted","count_discrepancy","identity_uncertain","condition_damage","expiry_uncertain"]);
export const ReportWorkResultSchema=z.object({...scope,work_id:z.uuid(),exception_event_id:z.uuid(),status_at_report:z.literal("staged"),version_at_report:positive,
 requires_reconciliation:z.literal(true),source_batch_id:z.uuid(),reason:RepackReasonSchema,stock_changed:z.literal(false),
 recorded_batch_status_at_report:batchStatus,recorded_batch_quantity_at_report:count,recorded_source_quantity_at_report:count,batch_updated_at_report:stamp,balance_version_at_report:positive,replayed:z.boolean()});
export const WorkSavedSchema=z.discriminatedUnion("operation",[
 z.object({operation:z.literal("complete"),result:CompleteWorkResultSchema}),z.object({operation:z.literal("cancel"),result:CancelWorkResultSchema}),z.object({operation:z.literal("report"),result:ReportWorkResultSchema}),
]);
export type WorkState={error?:string;uncertain?:boolean;stale?:boolean;saved?:z.infer<typeof WorkSavedSchema>};
export function equalEvidence(a:unknown,b:unknown) {return JSON.stringify(a,(_key,v)=>v&&typeof v==="object"&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)===
 JSON.stringify(b,(_key,v)=>v&&typeof v==="object"&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);}
function scalar(form:FormData,key:string){return form.getAll(key).length===1?form.get(key):null;}
function numberField(form:FormData,key:string,zero=false) {const value=scalar(form,key);if(typeof value!=="string"||!(zero?/^(0|[1-9][0-9]{0,9})$/:/^[1-9][0-9]{0,9}$/).test(value)||Number(value)>2147483647)return null;return Number(value);}
function checked(form:FormData,key:string) {return scalar(form,key)==="yes";}
export function parseWorkForm(form:FormData) {
 const base=z.object({owner:z.uuid(),custodian:z.union([z.uuid(),z.literal("")]),location:z.uuid(),work:z.uuid(),request:z.uuid(),operation:z.enum(["complete","cancel","report"]),reference,notes})
  .safeParse(Object.fromEntries([['owner','ownerTenantId'],['custodian','custodianProviderId'],['location','locationId'],['work','workId'],['request','requestId'],['operation','operation'],['reference','inspectionReference'],['notes','notes']].map(([out,key])=>[out,scalar(form,key)])));
 const version=numberField(form,"expectedVersion");if(!base.success||version===null)return null;
 const json=scalar(form,"snapshot");if(typeof json!=="string"||json.length>40000)return null;let snapshot;
 try {snapshot=RepackWorkSchema.safeParse(JSON.parse(json));}catch{return null;}
 if(!snapshot.success)return null;const work=snapshot.data,value=base.data,custodian=value.custodian||null;
 if(work.work_id!==value.work||work.owner_tenant_id!==value.owner||work.custodian_provider_id!==custodian||work.location_id!==value.location||work.version!==version||work.status!=="staged"||work.requires_reconciliation)return null;
 let data:Record<string,unknown>;
 if(value.operation==="report") {
  const reason=RepackReasonSchema.safeParse(scalar(form,"reason")),started=scalar(form,"physicalWorkStarted");
  if(!reason.success||!['yes','no'].includes(String(started)))return null;
  data={reason:reason.data,physical_work_started:started==="yes",incident_reference:value.reference,notes:value.notes};
 } else if(value.operation==="cancel") {
  const qty=numberField(form,"sourceCount");if(qty!==work.full_batch_packages_held_at_stage||!['goodsUntouched','identityChecked','conditionChecked'].every(k=>checked(form,k)))return null;
  data={source_packages_counted:qty,goods_untouched:true,identity_checked:true,condition_checked:true,inspection_reference:value.reference,notes:value.notes};
 } else {
  const remaining=numberField(form,"remainingCount",true);if(remaining!==work.plan_at_stage.remaining_source_packages||!['physicallyRepacked','remainingUntouched','identityChecked','conditionChecked','expiryChecked'].every(k=>checked(form,k)))return null;
  const outputs=work.plan_at_stage.outputs.map((o,n)=>({variant_id:o.variant_id,package_count:numberField(form,`outputCount${n}`)}));
  if(outputs.some((o,n)=>o.package_count!==work.plan_at_stage.outputs[n].package_count))return null;
  data={remaining_source_packages_counted:remaining,outputs_counted:outputs,physically_repacked:true,remaining_packages_untouched:true,identity_checked:true,condition_checked:true,expiry_checked:true,inspection_reference:value.reference,notes:value.notes};
 }
 return {...value,custodian,version,snapshot:work,data};
}
export function unchangedWork(work:RepackWork) {
 const stage=work.events[0]?.evidence.result;
 if(!stage||typeof stage!=="object")return false;
 const parsed=z.object({work_id:z.uuid(),held_batch_updated_at:stamp,balance_version_at_stage:positive,full_batch_packages_held:positive,hold_saved:z.literal(true),inventory_deducted:z.literal(false)}).safeParse(stage);
 return parsed.success&&parsed.data.work_id===work.work_id&&work.status==="staged"&&!work.requires_reconciliation&&work.current_batch_status==="held"&&
 work.current_batch_updated_at===parsed.data.held_batch_updated_at&&work.current_balance_version===parsed.data.balance_version_at_stage&&
 work.current_batch_quantity===work.full_batch_packages_held_at_stage&&work.current_source_quantity===work.full_batch_packages_held_at_stage&&parsed.data.full_batch_packages_held===work.full_batch_packages_held_at_stage;
}
