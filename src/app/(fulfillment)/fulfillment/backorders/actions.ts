'use server';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
const id=z.uuid(),selection=z.record(id,id).refine(v=>Object.keys(v).length>0&&Object.keys(v).length<=50);
export async function allocateBackorderAction(input:{actor:string;owner:string;order:string;request:string;selection:Record<string,string>}):Promise<{saved?:boolean;error?:string;uncertain?:boolean}>{
 const parsed=z.object({actor:id,owner:id,order:id,request:id,selection}).safeParse(input);if(!parsed.success)return {error:'Choose one released lot for every ordered package.'};
 const value=parsed.data,{client,user}=await getFulfillmentAccessSession();if(user.id!==value.actor)return {error:'Sign-in changed. Keep the original allocation.'};
 try{await client.rpc('allocate_supplier_backorder',{p_owner:value.owner,p_order:value.order,p_selection:value.selection,p_request:value.request});}catch{/* Read immutable proof even if response was lost. */}
 try{
  const result=await client.rpc('read_supplier_backorder_allocation',{p_owner:value.owner,p_order:value.order,p_request:value.request});
  const proof=z.object({order_id:id,request_id:id,actor_id:id,selection,status:z.literal('stock_allocated')}).safeParse(result.data);
  if(!result.error&&proof.success&&proof.data.order_id===value.order&&proof.data.request_id===value.request&&proof.data.actor_id===user.id&&
   Object.keys(proof.data.selection).length===Object.keys(value.selection).length&&Object.entries(value.selection).every(([k,v])=>proof.data.selection[k]===v))return {saved:true};
 }catch{/* Never substitute a new request after a lost response. */}
 return {uncertain:true,error:'Allocation is unconfirmed. Keep these lots and retry this original request. Payment or released stock may need review.'};
}
