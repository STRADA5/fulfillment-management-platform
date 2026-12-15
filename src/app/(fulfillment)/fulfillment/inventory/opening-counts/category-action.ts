"use server";
import {z} from "zod";
import {getFulfillmentAccessSession} from "@/lib/fulfillment-access/data";
import {InventoryCategory} from "@/lib/fulfillment-inventory/categories";
const receipt=z.strictObject({tenant_id:z.uuid(),import_id:z.uuid(),row_number:z.number().int().min(1).max(9999),category:InventoryCategory,category_version:z.number().int().min(1).max(2147483646),request_id:z.uuid()});
export type OpeningCategoryState={saved?:z.infer<typeof receipt>;error?:string;uncertain?:boolean};
export async function setOpeningCategory(_previous:OpeningCategoryState,form:FormData):Promise<OpeningCategoryState>{
 const keys=["tenant","import","row","category","version","request"];
 if(keys.some(k=>form.getAll(k).length!==1)||[...form.keys()].some(k=>!keys.includes(k)&&!k.startsWith("$ACTION_")))return {error:"Check the inventory category."};
 const raw=Object.fromEntries(keys.map(k=>[k,form.get(k)]));
 const count=z.string().regex(/^(0|[1-9][0-9]{0,9})$/).transform(Number).pipe(z.number().int().nonnegative().max(2147483645));
 const p=z.strictObject({tenant:z.uuid(),import:z.uuid(),row:count.pipe(z.number().min(1).max(9999)),category:InventoryCategory,version:count,request:z.uuid()}).safeParse(raw);
 if(!p.success)return {error:"Reload this entry and choose a category."};
 const v=p.data,{client}=await getFulfillmentAccessSession();let response;
 try{response=await client.rpc("set_fulfillment_opening_category",{p_tenant:v.tenant,p_import:v.import,p_row:v.row,p_category:v.category,p_expected_version:v.version,p_request:v.request});}
 catch{return {error:"Save could not be confirmed. Check or finish the same update.",uncertain:true};}
 if(response.error){
  if(response.error.code==="42501")return {error:"Inventory management access is required."};
  if(response.error.code==="40001"||response.error.code==="23505")return {error:"This entry changed. Reload the list before choosing another category."};
  if(response.error.code==="22023")return {error:"Choose an available category."};
  return {error:"Save could not be confirmed. Check or finish the same update.",uncertain:true};
 }
 const saved=receipt.safeParse(response.data);
 if(!saved.success||saved.data.tenant_id!==v.tenant||saved.data.import_id!==v.import||saved.data.row_number!==v.row||saved.data.category!==v.category||saved.data.category_version!==v.version+1||saved.data.request_id!==v.request)return {error:"The save response could not be verified. Retry the same update.",uncertain:true};
 // This dynamic review page reloads on navigation. Keep the current filtered
 // card mounted until its explicit Reload list link is used, so moving it into
 // another category cannot erase the save confirmation before it is read.
 return {saved:saved.data};
}
