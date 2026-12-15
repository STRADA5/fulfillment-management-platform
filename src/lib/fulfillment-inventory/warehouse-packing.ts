import 'server-only';
import {z} from 'zod';
import {getFulfillmentSession} from '@/lib/fulfillment-operations/data';
const uuid=z.uuid();
const scope=z.strictObject({client:uuid,order:uuid,booking:uuid,provider:uuid,location:uuid,relationship:uuid,request:uuid});
const setup=z.strictObject({client_tenant_id:uuid,order_id:uuid,booking_id:uuid,provider_id:uuid,location_id:uuid,relationship_id:uuid,
 order_number:z.string().min(1).max(160),warehouse_name:z.string().min(1).max(120),prepared:z.boolean(),inventory_changed:z.literal(false)});
const receipt=z.strictObject({client_tenant_id:uuid,order_id:uuid,booking_id:uuid,provider_id:uuid,location_id:uuid,linked_order_id:uuid,request_id:uuid,packing_source_ready:z.literal(true),ready_for_dispatch:z.literal(false)});
export type WarehousePackingSetup=z.infer<typeof setup>;
export type WarehousePackingResult={saved?:z.infer<typeof receipt>;error?:string};
function errorMessage(error:{code?:string;message?:string}|null){
 if(error?.code==='42501')return 'Your account needs current warehouse packing access for this order.';
 if(error?.message==='warehouse_packing_verified_payment_required')return 'Payment must be verified in full, with no refund, dispute or open review, before packing.';
 if(error?.message==='warehouse_packing_relationship_required')return 'The warehouse connection needs approval before packing.';
 if(error?.code==='40001')return 'The order is busy or changed. Reload it to check the saved packing setup.';
 return 'Packing could not be confirmed. Reload this order before trying again.';
}
export async function readWarehousePackingSetup(clientId:string,orderId:string){
 if(![clientId,orderId].every(v=>uuid.safeParse(v).success))return{error:'Choose an order from your workspace.'};
 const{client}=await getFulfillmentSession();
 try{
  const result=await client.rpc('read_warehouse_booking_packing_setup',{p_client:clientId,p_order:orderId});
  if(result.error)return{error:errorMessage(result.error)};
  const parsed=setup.safeParse(result.data);if(!parsed.success||parsed.data.client_tenant_id!==clientId||parsed.data.order_id!==orderId)return{error:'Packing setup could not be verified.'};
  return{setup:parsed.data};
 }catch{return{error:'Packing setup is unavailable. Reload this order to try again.'};}
}
export async function prepareWarehousePacking(input:unknown):Promise<WarehousePackingResult>{
 const parsed=scope.safeParse(input);if(!parsed.success)return{error:'Reopen this order before preparing packing.'};
 const s=parsed.data,{client}=await getFulfillmentSession();
 try{
  const result=await client.rpc('prepare_warehouse_booking_packing',{p_client:s.client,p_order:s.order,p_relationship:s.relationship,p_request:s.request});
  if(result.error)return{error:errorMessage(result.error)};
  const p=receipt.safeParse(result.data);
  if(!p.success||p.data.client_tenant_id!==s.client||p.data.order_id!==s.order||p.data.booking_id!==s.booking||p.data.provider_id!==s.provider||p.data.location_id!==s.location||p.data.request_id!==s.request)return{error:'The packing handoff is unconfirmed. Reload this order to check its saved setup.'};
  return{saved:p.data};
 }catch{return{error:'The packing handoff is unconfirmed. Reload this order to check its saved setup.'};}
}
