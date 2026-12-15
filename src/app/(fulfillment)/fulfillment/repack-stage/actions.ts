"use server";
import {getFulfillmentSession} from "@/lib/fulfillment-operations/data";
import {parseStageForm,StageResultSchema,sameStagePlan,type StageState} from "@/lib/fulfillment-inventory/repack-stage-contracts";
import {RepackWorkSchema,equalEvidence} from "@/lib/fulfillment-inventory/repack-work-contracts";
export async function stageRepackAction(_previous:StageState,form:FormData):Promise<StageState> {
 const input=parseStageForm(form);if(!input||form.getAll('reviewed').length!==1||form.get('reviewed')!=='yes')return {error:'Review the exact plan, work reference and all three checks before confirming. Do not open goods yet.'};
 const uncertain:StageState={uncertain:true,error:'The saved hold could not be verified. Do not open goods. Keep this request and retry only the same hold, or read existing work in another tab.'};
 try {
  const {client,user}=await getFulfillmentSession(),response=await client.rpc('stage_fulfillment_repack_work',{p_owner:input.owner,p_custodian:input.custodian,p_location:input.location,p_batch:input.batch,
   p_expected_updated_at:input.plan.source.batch_updated_at,p_expected_balance_version:input.plan.source.balance_version,p_data:input.data,p_request:input.request});
  if(response.error) {
   if(response.error.code==='42501')return {error:'Current stock and manager-location authority are required. No access was granted.'};
   if(['PGRST202','42883'].includes(response.error.code))return {error:'Repack staging is not installed. Hosted installation needs separate owner approval.'};
   if(response.error.code==='40001')return {stale:true,error:'Stock or safety changed after the preview. Do not open goods; explicitly reload and review again.'};
   if(['22023','23514'].includes(response.error.code))return {error:'The source, counts or safety rules did not pass. Do not open goods or bypass a hold.'};
   return uncertain;
  }
  const parsed=StageResultSchema.safeParse(response.data);if(!parsed.success)return uncertain;const result=parsed.data;
  if(!sameStagePlan(result.plan_at_stage,input.plan)||result.operation_reference!==input.reference)return uncertain;
  const followup=await client.rpc('read_fulfillment_repack_work',{p_owner:input.owner,p_custodian:input.custodian,p_location:input.location,p_work:result.work_id});
  if(followup.error)return uncertain;const detail=RepackWorkSchema.safeParse(followup.data);if(!detail.success)return uncertain;
  const work=detail.data,event=work.events[0];
  if(work.work_id!==result.work_id||work.created_by!==user.id||work.owner_tenant_id!==input.owner||work.custodian_provider_id!==input.custodian||work.location_id!==input.location||
   work.source_batch_id!==input.batch||!sameStagePlan(work.plan_at_stage,input.plan)||work.operation_reference!==input.reference||event.actor_user_id!==user.id||
   !equalEvidence(event.evidence.input,input.data)||!equalEvidence(event.evidence.result,{...result,replayed:false}))return uncertain;
  // The preview page becomes ineligible after the hold. Do not revalidate and
  // unmount its frozen retry payload; the explicit job link reads fresh state.
  return {saved:result};
 }catch{return uncertain;}
}
