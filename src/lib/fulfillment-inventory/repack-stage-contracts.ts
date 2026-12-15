import {z} from "zod";
import {RepackPlanSchema,equalEvidence,type RepackPlan} from "./repack-work-contracts";
const positive=z.number().int().min(1).max(2147483647),stamp=z.iso.datetime({offset:true});
const reference=z.string().trim().min(1).max(120).regex(/^[^\x00-\x1f\x7f]+$/);
export const RepackSelectionSchema=z.object({owner:z.uuid(),custodian:z.uuid().nullable(),location:z.uuid(),batch:z.uuid(),packages:positive,target:z.union([z.literal(1),z.literal(6),z.literal(10),z.literal(12),z.literal(100)]),targets:positive});
export type RepackSelection=z.infer<typeof RepackSelectionSchema>;
export function matchesSelection(plan:RepackPlan,selection:RepackSelection) {
 return plan.owner_tenant_id===selection.owner&&plan.custodian_provider_id===selection.custodian&&plan.location_id===selection.location&&plan.source.batch_id===selection.batch&&
  plan.source.package_count===selection.packages&&plan.outputs.find(o=>o.units_per_pack===selection.target)?.package_count===selection.targets;
}
export const StageResultSchema=z.object({work_id:z.uuid(),status_at_stage:z.literal("staged"),version_at_stage:z.literal(1),source_batch_status_at_stage:z.literal("held"),
 hold_saved:z.literal(true),inventory_deducted:z.literal(false),owner_tenant_id:z.uuid(),custodian_provider_id:z.uuid().nullable(),location_id:z.uuid(),source_batch_id:z.uuid(),
 operation_reference:reference,held_batch_updated_at:stamp,balance_version_at_stage:positive,full_batch_packages_held:positive,plan_at_stage:RepackPlanSchema,replayed:z.boolean()})
 .refine(r=>r.owner_tenant_id===r.plan_at_stage.owner_tenant_id&&r.custodian_provider_id===r.plan_at_stage.custodian_provider_id&&r.location_id===r.plan_at_stage.location_id&&
  r.source_batch_id===r.plan_at_stage.source.batch_id&&r.full_batch_packages_held===r.plan_at_stage.source.source_quantity_available&&r.balance_version_at_stage===r.plan_at_stage.source.balance_version);
export type StageState={saved?:z.infer<typeof StageResultSchema>;error?:string;stale?:boolean;uncertain?:boolean};
export function parseStageForm(form:FormData) {
 const get=(key:string)=>form.getAll(key).length===1?form.get(key):null;
 const raw=get("plan");if(typeof raw!=="string"||raw.length>20000)return null;
 let plan;try{plan=RepackPlanSchema.safeParse(JSON.parse(raw));}catch{return null;}if(!plan.success)return null;
 const number=(key:string)=>{const value=get(key);return typeof value==='string'&&/^[1-9][0-9]{0,9}$/.test(value)?Number(value):NaN;};
 const input=z.object({request:z.uuid(),reference:reference.transform(s=>s.toUpperCase()).pipe(reference),notes:z.string().trim().min(1).max(2000)}).safeParse({request:get('requestId'),reference:get('operationReference'),notes:get('notes')});
 const selection=RepackSelectionSchema.safeParse({owner:get('ownerTenantId'),custodian:get('custodianProviderId')||null,location:get('locationId'),batch:get('batchId'),packages:number('packageCount'),target:number('targetSize'),targets:number('targetCount')});
 if(!input.success||!selection.success||form.getAll('custodianProviderId').length!==1||!matchesSelection(plan.data,selection.data)||
  !['identityChecked','physicalWorkNotStarted','wholeBatchAcknowledged'].every(key=>get(key)==='yes'))return null;
 return {...selection.data,...input.data,plan:plan.data,data:{package_count:selection.data.packages,target_size:selection.data.target,target_count:selection.data.targets,
  operation_reference:input.data.reference,notes:input.data.notes,identity_checked:true,physical_work_not_started:true}};
}
export const sameStagePlan=(a:unknown,b:unknown)=>equalEvidence(a,b);
