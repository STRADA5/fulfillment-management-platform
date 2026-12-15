"use server";
import {revalidatePath} from "next/cache";
import {getFulfillmentSession} from "@/lib/fulfillment-operations/data";
import {RecoveryPreviewSchema,RecoveryResultSchema,parseRecoveryForm,matchesRecoveryWork,type RecoveryState} from "@/lib/fulfillment-inventory/repack-recovery-contracts";
import {RepackWorkSchema,equalEvidence} from "@/lib/fulfillment-inventory/repack-work-contracts";
function failure(code:string,save=false):RecoveryState {
 if(code==='42501')return {error:'Current exact-source stock and manager authority are required. No access was granted.'};
 if(['PGRST202','42883'].includes(code))return {error:'Incident recovery is not installed. Hosted installation needs separate owner approval.'};
 if(code==='40001')return {stale:true,error:'Work, source or safety changed. Keep goods protected and explicitly reload before reviewing again.'};
 if(['22023','23514'].includes(code))return {error:'Recovery counts, identities or safety rules did not pass. Keep goods held; do not force losses, surplus or release.'};
 return save?{uncertain:true,error:'The saved recovery could not be verified. Keep all goods unavailable and retry only this same recovery request.'}:{error:'The read-only recovery preview could not be verified. Nothing is confirmed saved; keep goods held.'};
}
export async function previewRecoveryAction(_previous:RecoveryState,form:FormData):Promise<RecoveryState> {
 const input=parseRecoveryForm(form);if(!input)return {error:'Enter explicit counts for all four pack sizes, including zero, and every evidence field/check. Account for the whole held source without loss or surplus.'};
 try {
  const {client}=await getFulfillmentSession(),w=input.work;
  const response=await client.rpc('preview_fulfillment_repack_reconciliation',{p_owner:w.owner_tenant_id,p_custodian:w.custodian_provider_id,p_location:w.location_id,p_work:w.work_id,p_expected_version:w.version,p_counts:input.counts});
  if(response.error)return failure(response.error.code);
  const parsed=RecoveryPreviewSchema.safeParse(response.data);if(!parsed.success)return failure('unverified');
  if(!matchesRecoveryWork(parsed.data,w,input.counts))return {stale:true,error:'The preview no longer matches the reviewed incident/source. Keep goods protected and explicitly reload.'};
  return {preview:parsed.data};
 }catch{return failure('unavailable');}
}
export async function saveRecoveryAction(_previous:RecoveryState,form:FormData):Promise<RecoveryState> {
 const input=parseRecoveryForm(form),raw=form.get('preview');let parsed;
 if(typeof raw==='string'&&raw.length<=30000&&form.getAll('preview').length===1)try{parsed=RecoveryPreviewSchema.safeParse(JSON.parse(raw));}catch{}
 if(!input||!parsed?.success||form.getAll('reviewed').length!==1||form.get('reviewed')!=='yes'||!matchesRecoveryWork(parsed.data,input.work,input.counts))return {error:'Obtain and review a matching read-only recovery preview before confirming.'};
 const p=parsed.data,w=input.work,uncertain=()=>failure('unverified',true);
 try {
  const {client,user}=await getFulfillmentSession(),scope={p_owner:w.owner_tenant_id,p_custodian:w.custodian_provider_id,p_location:w.location_id,p_work:w.work_id};
  const response=await client.rpc('reconcile_fulfillment_repack_work',{...scope,p_expected_version:w.version,p_expected_updated_at:p.source.current_batch_updated_at,p_expected_balance_version:p.source.balance_version,p_data:input.data,p_request:input.request});
  if(response.error)return failure(response.error.code,true);
  const result=RecoveryResultSchema.safeParse(response.data);if(!result.success)return uncertain();const r=result.data,c=r.conversion;
  if(r.work_id!==w.work_id||r.version_at_reconciliation!==w.version+1||r.exception_event_id!==p.exception_event_id||r.source_batch_status_at_reconciliation!==p.source.current_status||
   c.owner_tenant_id!==w.owner_tenant_id||c.custodian_provider_id!==w.custodian_provider_id||c.location_id!==w.location_id||c.source_batch_id!==w.source_batch_id||c.source_receipt_id!==p.source.receipt_id||
   c.product_id!==p.product_id||c.source_sku!==p.source.sku||c.source_units_per_pack!==p.source.units_per_pack||c.source_package_count!==p.source.package_count||c.input_item_count!==p.counted_item_count||
   c.supplier_lot_number!==p.source.supplier_lot_number||c.manufactured_at!==p.source.manufactured_at||c.expires_at!==p.source.expires_at||c.notes!==input.notes||c.operation_reference!==`RECONCILE-${w.work_id}`||
   !equalEvidence(c.outputs.map(o=>({variant_id:o.variant_id,sku:o.sku,units_per_pack:o.units_per_pack,package_count:o.package_count,item_count:o.item_count,required_hold_status:o.required_hold_status,quantity_available:o.quantity_available})),p.proposed_outputs))return uncertain();
  const followup=await client.rpc('read_fulfillment_repack_work',scope);if(followup.error)return uncertain();const detail=RepackWorkSchema.safeParse(followup.data);if(!detail.success)return uncertain();
  const job=detail.data,event=job.events.find(e=>e.event_type==='reconciled'&&e.version===w.version+1);
  if(job.work_id!==w.work_id||job.owner_tenant_id!==w.owner_tenant_id||job.custodian_provider_id!==w.custodian_provider_id||job.location_id!==w.location_id||job.source_batch_id!==w.source_batch_id||
   job.status!=='reconciled'||job.requires_reconciliation||!job.events.some(e=>e.event_id===p.exception_event_id&&e.event_type==='exception_reported')||!event||event.actor_user_id!==user.id||
   !equalEvidence(event.evidence.review,input.data)||!equalEvidence(event.evidence.result,{...r,replayed:false}))return uncertain();
  // Only verified success refreshes current balances. The page's stable client
  // boundary retains an in-flight review across later unavailable reads.
  revalidatePath('/fulfillment/repack-work');
  return {saved:r};
 }catch{return uncertain();}
}
