import "server-only";
import { z } from "zod";
import { getFulfillmentSession } from "@/lib/fulfillment-operations/data";
import { ReceivingSetupSchema, ReceiptListSchema } from "./receiving-contracts";

export class ReceivingUnavailable extends Error {
  constructor(public reason:"missing"|"denied"|"unavailable"|"limit") { super("Receiving is unavailable."); }
}
export async function readReceivingSetup(owner:string,page=1) {
  z.uuid().parse(owner); z.number().int().min(1).max(1000000).parse(page);
  const {client}=await getFulfillmentSession();
  let response;
  try { response=await client.rpc("read_fulfillment_receiving_setup",{p_owner:owner,p_page:page}); }
  catch { throw new ReceivingUnavailable("unavailable"); }
  if(response.error) throw new ReceivingUnavailable(response.error.code==="42501"?"denied":
    ["PGRST202","42883"].includes(response.error.code)?"missing":response.error.message==="fulfillment_receiving_source_limit"?"limit":"unavailable");
  const parsed=ReceivingSetupSchema.safeParse(response.data);
  if(!parsed.success || parsed.data.owner_tenant_id!==owner || parsed.data.page!==page) throw new ReceivingUnavailable("unavailable");
  return parsed.data;
}
export async function readReceivingReceipts(owner:string,location:string,custodian:string|null,page=1) {
  z.uuid().parse(owner);z.uuid().parse(location);z.uuid().nullable().parse(custodian);z.number().int().min(1).max(1000000).parse(page);
  const {client}=await getFulfillmentSession();
  let response;
  try {response=await client.rpc('read_fulfillment_package_receipts',{p_owner:owner,p_custodian:custodian,p_location:location,p_page:page});}
  catch {throw new ReceivingUnavailable('unavailable');}
  if(response.error)throw new ReceivingUnavailable(response.error.code==='42501'?'denied':'unavailable');
  const parsed=ReceiptListSchema.safeParse(response.data);
  if(!parsed.success||parsed.data.owner_tenant_id!==owner||parsed.data.location_id!==location||parsed.data.custodian_provider_id!==custodian||parsed.data.page!==page)throw new ReceivingUnavailable('unavailable');
  return parsed.data;
}
