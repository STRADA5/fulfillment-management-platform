import "server-only";
import {getFulfillmentSession} from "@/lib/fulfillment-operations/data";
import {RepackPlanSchema} from "./repack-work-contracts";
import {RepackSelectionSchema,matchesSelection,type RepackSelection} from "./repack-stage-contracts";
import {RepackWorkUnavailable} from "./repack-work";
export async function previewRepackStage(selection:RepackSelection) {
 const s=RepackSelectionSchema.parse(selection),{client}=await getFulfillmentSession();let response;
 try{response=await client.rpc('preview_fulfillment_package_repack',{p_owner:s.owner,p_custodian:s.custodian,p_location:s.location,p_batch:s.batch,p_package_count:s.packages,p_target_size:s.target,p_target_count:s.targets});}
 catch{throw new RepackWorkUnavailable('unavailable');}
 if(response.error)throw new RepackWorkUnavailable(response.error.code==='42501'?'denied':['42883','PGRST202'].includes(response.error.code)?'missing':'unavailable');
 const parsed=RepackPlanSchema.safeParse(response.data);if(!parsed.success||!matchesSelection(parsed.data,s))throw new RepackWorkUnavailable('unavailable');return parsed.data;
}
