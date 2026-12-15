"use server";
import { revalidatePath } from "next/cache";
import { getFulfillmentSession } from "@/lib/fulfillment-operations/data";
import { parseReceivingForm, ReceivingResultSchema, type ReceivingState } from "@/lib/fulfillment-inventory/receiving-contracts";

export async function receivePackagesAction(_previous:ReceivingState,form:FormData):Promise<ReceivingState> {
  const input=parseReceivingForm(form);
  if(!input || form.getAll("reviewed").length!==1 || form.get("reviewed")!=="yes") return {error:"Check the SKU, source, package count, lot and date choices, then review the receipt before saving."};
  const {client}=await getFulfillmentSession();
  const uncertain:ReceivingState={error:"Could not confirm the receipt. Retry the same save; do not receive this delivery line again.",uncertain:true};
  let response;
  try { response=await client.rpc("receive_fulfillment_product_packages",{p_owner:input.owner,p_custodian:input.custodian,p_location:input.location,p_data:input.data,p_request:input.request}); }
  catch { return uncertain; }
  if(response.error) {
    if(["PGRST202","42883"].includes(response.error.code)) return {error:"Receiving is not installed. A separately approved database update is required."};
    if(response.error.code==="42501") return {error:"Your active stock and receiving-location permissions are required. No access was granted automatically."};
    if(response.error.code==="23505") return {...uncertain,error:"This delivery reference or retry key is already recorded. Keep these details and review the original receipt before starting another."};
    if(["22023","23514"].includes(response.error.code)) return {error:"The source, SKU, count or dates could not be accepted. Check the details and current location status."};
    return uncertain;
  }
  const parsed=ReceivingResultSchema.safeParse(response.data);
  if(!parsed.success) return uncertain;
  const saved=parsed.data;
  if(saved.owner_tenant_id!==input.owner || saved.custodian_provider_id!==input.custodian || saved.location_id!==input.location ||
    !Object.entries(input.data).every(([key,value])=>saved[key as keyof typeof saved]===value)) return uncertain;
  revalidatePath("/fulfillment/receiving");
  return {saved};
}
