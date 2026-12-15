import 'server-only';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {SharedPosCatalog,SharedSaleReceipt,SharedSaleStateView} from './shared-sales';
export async function readSharedPosCatalog(clientId:string){
 z.uuid().parse(clientId);const {client}=await getFulfillmentAccessSession();
 try{const r=await client.rpc('read_shared_pos_catalog',{p_client:clientId}),p=SharedPosCatalog.safeParse(r.data);
  return !r.error&&p.success&&p.data.client_id===clientId?p.data:null;
 }catch{return null;}
}
export async function readSharedPosSale(clientId:string,saleId:string){
 z.uuid().parse(clientId);z.uuid().parse(saleId);const {client}=await getFulfillmentAccessSession();
 const r=await client.rpc('read_shared_pos_sale',{p_client:clientId,p_sale:saleId,p_request:null}),p=SharedSaleReceipt.safeParse(r.data);
 return !r.error&&p.success&&p.data.client_id===clientId&&p.data.sale_id===saleId?p.data:null;
}
export async function listSharedPosSales(clientId:string){
 z.uuid().parse(clientId);const {client}=await getFulfillmentAccessSession();
 try{const r=await client.rpc('list_shared_pos_sales',{p_client:clientId}),p=SharedSaleReceipt.array().max(50).safeParse(r.data);
  return !r.error&&p.success&&p.data.every(v=>v.client_id===clientId)&&new Set(p.data.map(v=>v.sale_id)).size===p.data.length?p.data:null;
 }catch{return null;}
}
export async function readSharedPosSaleState(clientId:string,saleId:string){
 const {client,user}=await getFulfillmentAccessSession();const r=await client.rpc('read_shared_pos_sale_state',{p_client:clientId,p_sale:saleId}),p=SharedSaleStateView.safeParse(r.data);
 if(r.error||!p.success||p.data.client_id!==clientId||p.data.sale_id!==saleId||p.data.actor_id!==user.id)return null;
 return p.data;
}

export async function readSharedPosOrder(clientId:string,orderId:string){
 z.uuid().parse(clientId);z.uuid().parse(orderId);const {client,user}=await getFulfillmentAccessSession();
 try{const r=await client.rpc('read_shared_pos_order',{p_client:clientId,p_order:orderId}),p=z.object({invoice:SharedSaleReceipt,state:SharedSaleStateView.nullable()}).safeParse(r.data);
  if(r.error||!p.success||p.data.invoice.client_id!==clientId||p.data.invoice.order_id!==orderId||
   (p.data.state&&(p.data.state.client_id!==clientId||p.data.state.sale_id!==p.data.invoice.sale_id||p.data.state.actor_id!==user.id)))return null;
  return p.data;
 }catch{return null;}
}
export async function listSharedPosOrders(clientId:string){
 z.uuid().parse(clientId);const {client,user}=await getFulfillmentAccessSession();
 try{const r=await client.rpc('list_shared_pos_orders',{p_client:clientId}),p=z.array(z.object({invoice:SharedSaleReceipt,state:SharedSaleStateView.nullable()})).max(50).safeParse(r.data);
  return !r.error&&p.success&&p.data.every(v=>v.invoice.client_id===clientId&&(!v.state||(v.state.client_id===clientId&&v.state.sale_id===v.invoice.sale_id&&v.state.order_id===v.invoice.order_id&&v.state.actor_id===user.id)))&&new Set(p.data.map(v=>v.invoice.order_id)).size===p.data.length?p.data:null;
 }catch{return null;}
}
