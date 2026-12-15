import {z} from "zod";
import {PackSizeSchema} from "./packs";
import {RepackWorkSchema,RepackReasonSchema,type RepackWork,equalEvidence} from "./repack-work-contracts";
const qty=z.number().int().nonnegative().max(2147483647),positive=qty.min(1),stamp=z.iso.datetime({offset:true});
const text=z.string().trim().min(1).max(120).regex(/^[^\x00-\x1f\x7f]+$/),notes=z.string().trim().min(1).max(2000);
const scope={owner_tenant_id:z.uuid(),custodian_provider_id:z.uuid().nullable(),location_id:z.uuid()};
const held=z.enum(['held','recalled','expired']);
export const RecoveryCountsSchema=z.object({'1':qty,'6':qty,'10':qty,'12':qty,'100':qty.optional()}).strict();
export const recoverySizes=[1,6,10,12,100] as const;
const pack={variant_id:z.uuid(),sku:z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,31}-(S1|K6|K10|K12|K100)$/),units_per_pack:PackSizeSchema,package_count:positive,item_count:positive};
const proposal=z.object({...pack,required_hold_status:held,quantity_available:z.literal(0)}).refine(o=>o.item_count===o.package_count*o.units_per_pack&&o.sku.endsWith(o.units_per_pack===1?'-S1':`-K${o.units_per_pack}`));
export const RecoveryPreviewSchema=z.object({...scope,preview_only:z.literal(true),inventory_changed:z.literal(false),reconciliation_saved:z.literal(false),resolution_supported:z.literal(false),quality_release_supported:z.literal(false),requires_reconciliation:z.literal(true),
 work_id:z.uuid(),work_version:positive,exception_event_id:z.uuid(),reason:RepackReasonSchema,product_id:z.uuid(),family_code:text,
 source:z.object({...pack,receipt_id:z.uuid(),batch_id:z.uuid(),historical_quality_event_id:z.uuid(),supplier_lot_number:text,manufactured_at:z.iso.date().nullable(),expires_at:z.iso.date().nullable(),current_status:held,current_batch_updated_at:stamp,held_batch_updated_at_at_stage:stamp,balance_version:positive}),
 observed_counts:RecoveryCountsSchema,counted_item_count:positive,required_hold_status:held,proposed_outputs:z.array(proposal).min(1).max(5),
}).refine(p=>p.source.item_count===p.source.package_count*p.source.units_per_pack&&p.counted_item_count===p.source.item_count&&
 recoverySizes.reduce((n,s)=>n+(p.observed_counts[s]??0)*s,0)===p.counted_item_count&&
 p.proposed_outputs.reduce((n,o)=>n+o.item_count,0)===p.counted_item_count&&new Set(p.proposed_outputs.map(o=>o.variant_id)).size===p.proposed_outputs.length&&
 equalEvidence(p.proposed_outputs.map(o=>o.units_per_pack),recoverySizes.filter(s=>(p.observed_counts[s]??0)>0))&&
 p.proposed_outputs.every(o=>o.package_count===(p.observed_counts[o.units_per_pack]??0)&&o.required_hold_status===p.required_hold_status&&o.sku===`${p.family_code}-${o.units_per_pack===1?'S1':`K${o.units_per_pack}`}`)&&
 p.source.sku===`${p.family_code}-${p.source.units_per_pack===1?'S1':`K${p.source.units_per_pack}`}`&&
 (p.source.current_status==='recalled'?p.required_hold_status==='recalled':p.source.current_status==='expired'?p.required_hold_status==='expired':true));
export type RecoveryPreview=z.infer<typeof RecoveryPreviewSchema>;
const output=z.object({...proposal.shape,batch_id:z.uuid(),internal_lot_number:z.string(),status_at_repack:held,quantity_available_at_repack:z.literal(0)})
 .refine(o=>o.item_count===o.package_count*o.units_per_pack&&o.internal_lot_number===`REPACK-${o.batch_id}`&&o.status_at_repack===o.required_hold_status);
export const RecoveryResultSchema=z.object({work_id:z.uuid(),status_at_reconciliation:z.literal('reconciled'),version_at_reconciliation:positive,exception_event_id:z.uuid(),requires_reconciliation:z.literal(false),reconciliation_saved:z.literal(true),inventory_deducted:z.literal(true),quality_released:z.literal(false),source_batch_status_at_reconciliation:held,replayed:z.boolean(),
 conversion:z.object({...scope,repack_event_id:z.uuid(),source_batch_id:z.uuid(),source_receipt_id:z.uuid(),product_id:z.uuid(),source_sku:text,source_units_per_pack:PackSizeSchema,source_package_count:positive,input_item_count:positive,output_item_count:positive,source_batch_quantity_available_at_repack:z.literal(0),source_quantity_available_at_repack:z.literal(0),supplier_lot_number:text,manufactured_at:z.iso.date().nullable(),expires_at:z.iso.date().nullable(),operation_reference:text,notes,outputs:z.array(output).min(1).max(5),replayed:z.literal(false)}),
}).refine(r=>r.conversion.input_item_count===r.conversion.source_units_per_pack*r.conversion.source_package_count&&r.conversion.input_item_count===r.conversion.output_item_count&&r.conversion.outputs.reduce((n,o)=>n+o.item_count,0)===r.conversion.input_item_count&&new Set(r.conversion.outputs.map(o=>o.batch_id)).size===r.conversion.outputs.length&&new Set(r.conversion.outputs.map(o=>o.variant_id)).size===r.conversion.outputs.length);
export type RecoveryState={preview?:RecoveryPreview;saved?:z.infer<typeof RecoveryResultSchema>;error?:string;stale?:boolean;uncertain?:boolean};
export function parseRecoveryForm(form:FormData) {
 const get=(key:string)=>form.getAll(key).length===1?form.get(key):null;
 const raw=get('snapshot');if(typeof raw!=='string'||raw.length>50000)return null;let parsed;
 try{parsed=RepackWorkSchema.safeParse(JSON.parse(raw));}catch{return null;}if(!parsed.success)return null;const work=parsed.data;
 if(work.status!=='staged'||!work.requires_reconciliation||!held.safeParse(work.current_batch_status).success)return null;
 const counts=RecoveryCountsSchema.safeParse(Object.fromEntries(recoverySizes.filter(size=>size!==100||form.has('count100')).map(size=>{const value=get(`count${size}`);return [size,typeof value==='string'&&/^(0|[1-9][0-9]{0,9})$/.test(value)?Number(value):NaN];})));
 const values=z.object({request:z.uuid(),reference:text,notes}).safeParse({request:get('requestId'),reference:get('inspectionReference'),notes:get('notes')});
 if(!counts.success||!values.success||!['allContentsCounted','identityChecked','lotIdentityChecked','restrictionsAcknowledged'].every(key=>get(key)==='yes')||
  recoverySizes.reduce((n,s)=>n+(counts.data[s]??0)*s,0)!==work.full_batch_packages_held_at_stage*work.plan_at_stage.source.units_per_pack)return null;
 return {...values.data,work,counts:counts.data,data:{counts:counts.data,all_contents_counted:true,identity_checked:true,lot_identity_checked:true,restrictions_acknowledged:true,inspection_reference:values.data.reference,notes:values.data.notes}};
}
export function matchesRecoveryWork(p:RecoveryPreview,w:RepackWork,counts:z.infer<typeof RecoveryCountsSchema>) {
 const s=w.plan_at_stage.source,event=w.events.find(e=>e.event_type==='exception_reported'),stage=w.events[0]?.evidence.result;
 return p.work_id===w.work_id&&p.work_version===w.version&&p.owner_tenant_id===w.owner_tenant_id&&p.custodian_provider_id===w.custodian_provider_id&&p.location_id===w.location_id&&
 p.product_id===w.plan_at_stage.product_id&&p.family_code===w.plan_at_stage.family_code&&p.exception_event_id===event?.event_id&&p.reason===(event?.evidence.report as Record<string,unknown>|undefined)?.reason&&
 p.source.batch_id===w.source_batch_id&&p.source.receipt_id===s.receipt_id&&p.source.variant_id===s.variant_id&&p.source.sku===s.sku&&p.source.units_per_pack===s.units_per_pack&&
 p.source.historical_quality_event_id===s.quality_event_id&&p.source.supplier_lot_number===s.supplier_lot_number&&p.source.manufactured_at===s.manufactured_at&&p.source.expires_at===s.expires_at&&
 p.source.package_count===w.full_batch_packages_held_at_stage&&p.source.current_status===w.current_batch_status&&p.source.current_batch_updated_at===w.current_batch_updated_at&&p.source.balance_version===w.current_balance_version&&
 p.source.held_batch_updated_at_at_stage===(stage as Record<string,unknown>|undefined)?.held_batch_updated_at&&equalEvidence(p.observed_counts,counts);
}
