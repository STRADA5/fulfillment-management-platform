import 'server-only';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {PricingWorksheet,CostEditReceipt} from './contracts';
import {calculateWorksheetPrices} from './worksheet';
export class PricingWorksheetUnavailable extends Error{
 constructor(public reason:'denied'|'missing'|'unavailable'){super('The pricing worksheet is unavailable.');}
}
function failed(error:{code?:string}){return new PricingWorksheetUnavailable(error.code==='42501'?'denied':['42883','PGRST202','23514'].includes(error.code??'')?'missing':'unavailable');}
export async function listPricingWorksheetOwners(){
 const {client}=await getFulfillmentAccessSession();const result=await client.rpc('list_fulfillment_pricing_worksheets');
 if(result.error)throw failed(result.error);
 const parsed=z.array(z.strictObject({owner_tenant_id:z.uuid(),name:z.string().min(1).max(200)})).max(1000).safeParse(result.data);
 if(!parsed.success||new Set(parsed.data.map(x=>x.owner_tenant_id)).size!==parsed.data.length)throw new PricingWorksheetUnavailable('unavailable');return parsed.data;
}
export async function readPricingWorksheet(owner:string){
 z.uuid().parse(owner);const {client}=await getFulfillmentAccessSession();
 const response=await client.rpc('read_fulfillment_pricing_worksheet',{p_owner:owner});
 if(response.error)throw failed(response.error);
 const parsed=PricingWorksheet.safeParse(response.data);
 if(!parsed.success||parsed.data.owner_tenant_id!==owner||parsed.data.cost_rows.some(row=>row.owner_tenant_id!==owner||
  JSON.stringify(row.draft_prices)!==JSON.stringify(calculateWorksheetPrices(row.actual_cost_cents,row.source_pack_count))))
  throw new PricingWorksheetUnavailable('unavailable');
 return parsed.data;
}
export async function readPricingCostReceipt(owner:string,request:string){
 z.uuid().parse(owner);z.uuid().parse(request);const {client,user}=await getFulfillmentAccessSession();
 const response=await client.rpc('read_fulfillment_pricing_cost_receipt',{p_owner:owner,p_request:request});
 if(response.error)throw failed(response.error);if(response.data===null)return null;
 const result=CostEditReceipt.safeParse(response.data);
 if(!result.success||result.data.owner_tenant_id!==owner||result.data.request_id!==request||result.data.actor_user_id!==user.id)
  throw new PricingWorksheetUnavailable('unavailable');
 return result.data;
}
