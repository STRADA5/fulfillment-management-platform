import "server-only";
import {z} from "zod";
import {getFulfillmentSession} from "@/lib/fulfillment-operations/data";
import {OutputQualityPreviewSchema,OutputQualityListSchema} from "./output-quality-contracts";
import {QualityUnavailable} from "./quality";
async function read(name:string,args:Record<string,unknown>) {
  const {client}=await getFulfillmentSession();let response;
  try {response=await client.rpc(name,args);}catch {throw new QualityUnavailable("unavailable");}
  if(response.error)throw new QualityUnavailable(response.error.code==="42501"?"denied":["PGRST202","42883"].includes(response.error.code)?"missing":"unavailable");
  return response.data;
}
export async function readOutputQuality(owner:string,location:string,custodian:string|null,batch:string) {
  [owner,location,batch].forEach(value=>z.uuid().parse(value));z.uuid().nullable().parse(custodian);
  const parsed=OutputQualityPreviewSchema.safeParse(await read("read_fulfillment_repack_output_quality_v2",{p_owner:owner,p_custodian:custodian,p_location:location,p_batch:batch}));
  if(!parsed.success||parsed.data.owner_tenant_id!==owner||parsed.data.location_id!==location||parsed.data.custodian_provider_id!==custodian||parsed.data.output.batch_id!==batch)throw new QualityUnavailable("unavailable");
  return parsed.data;
}
export async function listOutputQuality(owner:string,location:string,custodian:string|null,before?:{time:string;batch:string}) {
  [owner,location].forEach(value=>z.uuid().parse(value));z.uuid().nullable().parse(custodian);
  if(before){z.iso.datetime({offset:true}).parse(before.time);z.uuid().parse(before.batch);}
  const parsed=OutputQualityListSchema.safeParse(await read("list_fulfillment_repack_output_quality",{p_owner:owner,p_custodian:custodian,p_location:location,
    p_before_time:before?.time??null,p_before_batch:before?.batch??null}));
  if(!parsed.success||parsed.data.owner_tenant_id!==owner||parsed.data.location_id!==location||parsed.data.custodian_provider_id!==custodian)throw new QualityUnavailable("unavailable");
  return parsed.data;
}
