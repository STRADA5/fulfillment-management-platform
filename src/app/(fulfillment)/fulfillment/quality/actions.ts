"use server";
import {revalidatePath} from "next/cache";
import {getFulfillmentSession} from "@/lib/fulfillment-operations/data";
import {parseQualityForm,QualityResultSchema,type QualityState} from "@/lib/fulfillment-inventory/quality-contracts";
export async function reviewPackageQualityAction(_previous:QualityState,form:FormData):Promise<QualityState> {
  const input=parseQualityForm(form);
  if(!input||form.getAll("reviewed").length!==1||form.get("reviewed")!=="yes")return {error:"Check the exact package count, decision, evidence and attestations, then review before confirming."};
  const uncertain:QualityState={error:"Could not verify the quality decision. Keep this review locked and retry the same save; do not submit a new release.",uncertain:true};
  const {client}=await getFulfillmentSession();let response;
  try {response=await client.rpc("review_fulfillment_package_quality",{p_owner:input.owner,p_custodian:input.custodian,p_location:input.location,
    p_receipt:input.receipt,p_expected_updated_at:input.expected,p_data:input.data,p_request:input.request});}
  catch {return uncertain;}
  if(response.error) {
    if(["PGRST202","42883"].includes(response.error.code))return {error:"Quality review is not installed. Its separate database update requires owner approval."};
    if(response.error.code==="42501")return {error:"Active stock and manager-location authority are required. No permissions have been granted."};
    if(response.error.code==="40001")return {error:"The batch changed after this preview. Reload the current review before making a new decision.",stale:true};
    if(response.error.code==="23505")return {...uncertain,error:"This receipt or retry key already has a decision. Retry only the original save or review the recorded decision; do not release again."};
    if(["22023","23514"].includes(response.error.code))return {error:"The batch, expiry, source, count or attestations failed a review rule. No stock release was confirmed. Check the current review."};
    return uncertain;
  }
  const parsed=QualityResultSchema.safeParse(response.data);
  if(!parsed.success)return uncertain;
  const saved=parsed.data;
  if(saved.owner_tenant_id!==input.owner||saved.custodian_provider_id!==input.custodian||saved.location_id!==input.location||saved.receipt_id!==input.receipt||
    saved.batch_id!==input.batch||saved.variant_id!==input.variant||saved.sku!==input.sku||saved.units_per_pack!==input.size||saved.package_count!==input.packages||
    saved.decision!==input.data.decision||saved.inspection_reference!==input.data.inspection_reference||saved.review_notes!==input.data.review_notes)return uncertain;
  revalidatePath("/fulfillment/quality");revalidatePath("/fulfillment/receiving");revalidatePath("/fulfillment/inventory");
  return {saved};
}
