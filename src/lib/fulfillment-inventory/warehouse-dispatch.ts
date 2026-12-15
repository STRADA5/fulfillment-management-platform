import 'server-only';
import {z} from 'zod';
import {getFulfillmentSession} from '@/lib/fulfillment-operations/data';
import {WarehouseDispatchView,WarehouseDispatchOperation,WarehouseDispatchReceipt,type DispatchResult} from './warehouse-dispatch-contracts';
function message(error:{code?:string;message?:string}|null){
 if(error?.code==='42501')return 'Your account needs current shipping and warehouse access for this order.';
 if(error?.message==='warehouse_dispatch_all_packages_required')return 'Check every package before recording dispatch.';
 if(error?.message==='warehouse_packing_verified_payment_required')return 'Payment must be clear before dispatch. A refund, dispute or open review needs staff attention.';
 if(error?.code==='40001')return 'The order changed or another save is finishing. Reload its status before continuing.';
 return 'Dispatch could not be confirmed. Reload this order to check its recorded tracking.';
}
export async function readWarehouseDispatch(clientId:string,orderId:string){
 if(![clientId,orderId].every(v=>z.uuid().safeParse(v).success))return{error:'Choose an order from your workspace.'};
 const{client,user}=await getFulfillmentSession();
 try{
  const result=await client.rpc('read_warehouse_booking_dispatch',{p_client:clientId,p_order:orderId});if(result.error)return{error:message(result.error)};
  const p=WarehouseDispatchView.safeParse(result.data);if(!p.success||p.data.client_tenant_id!==clientId||p.data.order_id!==orderId)return{error:'The order’s dispatch details could not be verified.'};
  return{data:p.data,reviewer:user.id};
 }catch{return{error:'Dispatch details are unavailable. Reload this order to try again.'};}
}
export async function recordWarehouseDispatch(input:unknown):Promise<DispatchResult>{
 const p=WarehouseDispatchOperation.safeParse(input);if(!p.success)return{error:'Enter the carrier and tracking number, and confirm the physical handoff.'};
 const v=p.data,{client,user}=await getFulfillmentSession();if(user.id!==v.reviewer)return{error:'Your sign-in changed. Reopen the order before recording dispatch.'};
 try{
  const result=await client.rpc('dispatch_warehouse_booking',{p_client:v.client,p_order:v.order,p_review:v.review,p_carrier:v.carrier,p_tracking:v.tracking,p_dispatched:true,p_request:v.request});
  if(result.error)return{error:message(result.error),uncertain:!['42501','40001','23514','23505','22023'].includes(result.error.code??'')};
  const r=WarehouseDispatchReceipt.safeParse(result.data);
  if(!r.success||r.data.client_tenant_id!==v.client||r.data.order_id!==v.order||r.data.booking_id!==v.booking||r.data.request_id!==v.request||r.data.carrier!==v.carrier||r.data.tracking_number!==v.tracking)return{error:'The dispatch save is unconfirmed. Reload this order before making another change.',uncertain:true};
  return{saved:r.data};
 }catch{return{error:'The dispatch save is unconfirmed. Reload this order before making another change.',uncertain:true};}
}
