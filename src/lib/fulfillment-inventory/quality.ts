import "server-only";
import {z} from "zod";
import {getFulfillmentSession} from "@/lib/fulfillment-operations/data";
import {QualityPreviewSchema} from "./quality-contracts";
export class QualityUnavailable extends Error {
  constructor(public reason:"missing"|"denied"|"unavailable") {super("Quality review is unavailable.");}
}
export async function readQualityPreview(owner:string,location:string,custodian:string|null,receipt:string) {
  [owner,location,receipt].forEach(value=>z.uuid().parse(value));z.uuid().nullable().parse(custodian);
  const {client}=await getFulfillmentSession();let response;
  try {response=await client.rpc("read_fulfillment_package_quality",{p_owner:owner,p_custodian:custodian,p_location:location,p_receipt:receipt});}
  catch {throw new QualityUnavailable("unavailable");}
  if(response.error)throw new QualityUnavailable(response.error.code==="42501"?"denied":["PGRST202","42883"].includes(response.error.code)?"missing":"unavailable");
  const parsed=QualityPreviewSchema.safeParse(response.data);
  if(!parsed.success||parsed.data.owner_tenant_id!==owner||parsed.data.location_id!==location||parsed.data.custodian_provider_id!==custodian||parsed.data.receipt_id!==receipt)throw new QualityUnavailable("unavailable");
  return parsed.data;
}
