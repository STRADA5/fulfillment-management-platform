"use server";
import {revalidatePath} from "next/cache";
import {getFulfillmentSession} from "@/lib/fulfillment-operations/data";
import {parseOutputQualityForm,OutputQualityResultSchema,type OutputQualityState} from "@/lib/fulfillment-inventory/output-quality-contracts";
export async function reviewOutputQualityAction(_previous:OutputQualityState,form:FormData):Promise<OutputQualityState> {
  const input=parseOutputQualityForm(form);
  if(!input||form.getAll("reviewed").length!==1||form.get("reviewed")!=="yes")return {error:"Check the full package count, inspection evidence and decision, then review before confirming."};
  const uncertain:OutputQualityState={error:"The save could not be verified. Retry only this same decision; do not start another release.",uncertain:true};
  let response;
  try {const {client}=await getFulfillmentSession();response=await client.rpc("review_fulfillment_repack_output_quality",{p_owner:input.owner,p_custodian:input.custodian,
    p_location:input.location,p_batch:input.batch,p_expected_updated_at:input.expected,p_expected_generation:input.generation,p_data:input.data,p_request:input.request});}catch {return uncertain;}
  if(response.error) {
    if(["PGRST202","42883"].includes(response.error.code))return {error:"Output quality release is not installed. Its hosted database update requires separate owner approval."};
    if(response.error.code==="42501")return {error:"Current manager-location and stock authority are required. No access was granted."};
    if(response.error.code==="40001")return {error:"Stock, parent safety or authority changed, or another operation is busy. Reload and inspect before a new decision.",stale:true};
    if(response.error.code==="23505")return uncertain;
    if(["22023","23514"].includes(response.error.code))return {error:"The count, inspection or safety rules did not pass. Read the current lot before trying again."};
    return uncertain;
  }
  const parsed=OutputQualityResultSchema.safeParse(response.data);if(!parsed.success)return uncertain;
  const saved=parsed.data;
  if(saved.owner_tenant_id!==input.owner||saved.custodian_provider_id!==input.custodian||saved.location_id!==input.location||saved.batch_id!==input.batch||
    saved.repack_event_id!==input.event||saved.variant_id!==input.variant||saved.sku!==input.sku||saved.units_per_pack!==input.size||saved.package_count!==input.packages||
    saved.parent_generation!==input.generation||saved.decision!==input.data.decision||saved.inspection_reference!==input.data.inspection_reference||saved.review_notes!==input.data.review_notes)return uncertain;
  revalidatePath("/fulfillment/output-quality");revalidatePath("/fulfillment/inventory");return {saved};
}
