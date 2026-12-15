"use server";
import {revalidatePath} from "next/cache";
import {getFulfillmentSession} from "@/lib/fulfillment-operations/data";
import {parseWorkForm,RepackWorkSchema,WorkSavedSchema,equalEvidence,unchangedWork,type WorkState} from "@/lib/fulfillment-inventory/repack-work-contracts";
export async function reviewRepackWorkAction(_previous:WorkState,form:FormData):Promise<WorkState> {
 const input=parseWorkForm(form);
 if(!input||form.getAll("reviewed").length!==1||form.get("reviewed")!=="yes")return {error:"Choose an operation and enter every required physical count, check and evidence reference, then review before confirming."};
 if(input.operation!=="report"&&!unchangedWork(input.snapshot))return {error:"The saved source no longer matches its original hold. Keep the goods held and report the problem.",stale:true};
 const uncertain:WorkState={uncertain:true,error:"The saved result could not be fully verified. Keep the goods protected and retry only this same request; do not start another operation."};
 const {snapshot:work}=input,plan=work.plan_at_stage;
 try {
  const {client,user}=await getFulfillmentSession();
  const name=input.operation==="complete"?"complete_fulfillment_repack_work":input.operation==="cancel"?"cancel_untouched_fulfillment_repack_work":"report_fulfillment_repack_work_exception";
  const args={p_owner:input.owner,p_custodian:input.custodian,p_location:input.location,p_work:input.work,p_expected_version:input.version,p_data:input.data,p_request:input.request};
  const response=await client.rpc(name,args);
  if(response.error){
   if(["PGRST202","42883"].includes(response.error.code))return {error:"Repack work is not installed. Hosted installation requires separate owner approval."};
   if(response.error.code==="42501")return {error:"Current stock and manager-location authority are required. No permissions were changed."};
   if(response.error.code==="40001")return {stale:true,error:"Work or stock changed after this review. Keep the goods held and explicitly reload the current job."};
   if(response.error.code==="23505")return uncertain;
   if(["22023","23514"].includes(response.error.code))return {error:"The work, counts or safety rules did not pass. Do not force completion or release the goods; read the current job and report a problem if needed."};
   return uncertain;
  }
  const parsed=WorkSavedSchema.safeParse({operation:input.operation,result:response.data});if(!parsed.success)return uncertain;
  const saved=parsed.data,result=saved.result;
  if(result.work_id!==input.work)return uncertain;
  if(saved.operation==="complete") {
   const r=saved.result,c=r.conversion;
   if(r.version_at_completion!==input.version+1||c.owner_tenant_id!==input.owner||c.custodian_provider_id!==input.custodian||c.location_id!==input.location||
    c.source_batch_id!==work.source_batch_id||c.source_receipt_id!==plan.source.receipt_id||c.product_id!==plan.product_id||c.source_sku!==plan.source.sku||
    c.source_units_per_pack!==plan.source.units_per_pack||c.source_package_count!==plan.source.package_count||c.input_item_count!==plan.input_item_count||
    c.source_quantity_available_at_repack!==plan.remaining_source_packages||c.supplier_lot_number!==plan.source.supplier_lot_number||c.manufactured_at!==plan.source.manufactured_at||c.expires_at!==plan.source.expires_at||
    c.operation_reference!==work.operation_reference||c.notes!==input.notes||!equalEvidence(c.outputs.map(o=>({variant_id:o.variant_id,sku:o.sku,units_per_pack:o.units_per_pack,package_count:o.package_count})),plan.outputs))return uncertain;
  }else if(saved.operation==="cancel") {
   if(saved.result.version_at_cancel!==input.version+1||saved.result.source_batch_id!==work.source_batch_id||saved.result.source_quantity_at_cancel!==work.full_batch_packages_held_at_stage)return uncertain;
  }else {
   const r=saved.result;
   if(r.version_at_report!==input.version+1||r.owner_tenant_id!==input.owner||r.custodian_provider_id!==input.custodian||r.location_id!==input.location||r.source_batch_id!==work.source_batch_id||r.reason!==input.data.reason)return uncertain;
  }
  // A typed result alone is not proof of this operation's evidence. Read the
  // immutable event with the same authenticated actor before claiming success.
  const recorded=await client.rpc("read_fulfillment_repack_work",{p_owner:input.owner,p_custodian:input.custodian,p_location:input.location,p_work:input.work});
  if(recorded.error)return uncertain;
  const detail=RepackWorkSchema.safeParse(recorded.data);if(!detail.success)return uncertain;
  const job=detail.data,event=job.events.find(e=>e.version===input.version+1&&e.event_type===(input.operation==="cancel"?"cancelled_untouched":input.operation==="report"?"exception_reported":"completed"));
  if(job.work_id!==input.work||job.owner_tenant_id!==input.owner||job.custodian_provider_id!==input.custodian||job.location_id!==input.location||job.source_batch_id!==work.source_batch_id||
   !event||event.actor_user_id!==user.id||!equalEvidence(event.evidence[input.operation==="report"?"report":"review"],input.data)||
   !equalEvidence(event.evidence.result,{...result,replayed:false})||saved.operation==="report"&&event.event_id!==saved.result.exception_event_id)return uncertain;
  revalidatePath("/fulfillment/repack-work");revalidatePath("/fulfillment/output-quality");revalidatePath("/fulfillment/inventory");return {saved};
 } catch {return uncertain;}
}
