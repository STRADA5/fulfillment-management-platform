import "server-only";
import {z} from "zod";
import {getFulfillmentSession} from "@/lib/fulfillment-operations/data";
import {RepackWorkSchema,RepackWorkListSchema} from "./repack-work-contracts";
export class RepackWorkUnavailable extends Error {
 constructor(public reason:"missing"|"denied"|"unavailable"){super("Repack work is unavailable.");}
}
async function read(name:string,args:Record<string,unknown>) {
 const {client}=await getFulfillmentSession();let response;
 try {response=await client.rpc(name,args);}catch {throw new RepackWorkUnavailable("unavailable");}
 if(response.error)throw new RepackWorkUnavailable(response.error.code==="42501"?"denied":["PGRST202","42883"].includes(response.error.code)?"missing":"unavailable");
 return response.data;
}
export async function readRepackWork(owner:string,location:string,custodian:string|null,work:string) {
 [owner,location,work].forEach(v=>z.uuid().parse(v));z.uuid().nullable().parse(custodian);
 const parsed=RepackWorkSchema.safeParse(await read("read_fulfillment_repack_work",{p_owner:owner,p_custodian:custodian,p_location:location,p_work:work}));
 if(!parsed.success||parsed.data.owner_tenant_id!==owner||parsed.data.custodian_provider_id!==custodian||parsed.data.location_id!==location||parsed.data.work_id!==work)throw new RepackWorkUnavailable("unavailable");
 return parsed.data;
}
export async function listRepackWork(owner:string,location:string,custodian:string|null,before?:{time:string;id:string}) {
 [owner,location].forEach(v=>z.uuid().parse(v));z.uuid().nullable().parse(custodian);if(before){z.iso.datetime({offset:true}).parse(before.time);z.uuid().parse(before.id);}
 const parsed=RepackWorkListSchema.safeParse(await read("list_fulfillment_repack_work",{p_owner:owner,p_custodian:custodian,p_location:location,p_before_created_at:before?.time??null,p_before_id:before?.id??null}));
 if(!parsed.success||parsed.data.owner_tenant_id!==owner||parsed.data.custodian_provider_id!==custodian||parsed.data.location_id!==location)throw new RepackWorkUnavailable("unavailable");
 return parsed.data;
}
