import 'server-only';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {rankWarehousesForPostalOrder} from './zip-area-routing';

const uuid=z.uuid(),capacity=z.strictObject({variant_id:uuid,quantity:z.number().int().min(0).max(2147483647)});
const RouteRead=z.strictObject({
 client_tenant_id:uuid,order_id:uuid,order_updated_at:z.iso.datetime({offset:true}),assignment:z.enum(['fixed','unassigned']),
 destination:z.strictObject({postal_code:z.string().max(100),country_code:z.string().max(100)}),
 lines:z.array(capacity.extend({quantity:z.number().int().min(1).max(2147483647)})).min(1).max(100),
 warehouses:z.array(z.strictObject({location_id:uuid,provider_id:uuid,name:z.string().min(1).max(120),postal_code:z.string().max(20),country_code:z.literal('US'),available:z.array(capacity).min(1).max(100)})).max(1000),
});
export class OrderRoutingError extends Error{constructor(){super('Order warehouse suggestions are unavailable.');}}
export async function readOrderWarehouseSuggestions(clientTenantId:string,orderId:string){
 if(!uuid.safeParse(clientTenantId).success||!uuid.safeParse(orderId).success)throw new OrderRoutingError();
 const {client}=await getFulfillmentAccessSession();
 let response:{data:unknown;error:unknown};
 try{response=await client.rpc('read_fulfillment_order_route',{p_client:clientTenantId,p_order:orderId});}catch{throw new OrderRoutingError();}
 const {data,error}=response;
 const parsed=RouteRead.safeParse(data);
 if(error||!parsed.success||parsed.data.client_tenant_id!==clientTenantId||parsed.data.order_id!==orderId)throw new OrderRoutingError();
 const route=parsed.data,variants=new Set(route.lines.map(l=>l.variant_id));
 if(variants.size!==route.lines.length||new Set(route.warehouses.map(w=>w.location_id)).size!==route.warehouses.length)throw new OrderRoutingError();
 for(const warehouse of route.warehouses){
  if(warehouse.available.length!==variants.size||new Set(warehouse.available.map(a=>a.variant_id)).size!==variants.size||warehouse.available.some(a=>!variants.has(a.variant_id)))throw new OrderRoutingError();
 }
 if(route.assignment==='fixed'){
  if(route.warehouses.length)throw new OrderRoutingError();
  return{reason:'already-assigned' as const,orderUpdatedAt:route.order_updated_at,warehouses:[],reserved:false as const};
 }
 const ranked=rankWarehousesForPostalOrder({postalCode:route.destination.postal_code,countryCode:route.destination.country_code},route.lines.map(l=>({sku:l.variant_id,quantity:l.quantity})),route.warehouses.map(w=>({locationId:w.location_id,postalCode:w.postal_code,countryCode:w.country_code,available:new Map(w.available.map(a=>[a.variant_id,a.quantity]))})));
 const byId=new Map(route.warehouses.map(w=>[w.location_id,w]));
 return{reason:ranked.reason,orderUpdatedAt:route.order_updated_at,warehouses:ranked.locationIds.map(locationId=>{const w=byId.get(locationId)!;return{locationId,name:w.name,providerId:w.provider_id};}),reserved:false as const};
}
export type OrderWarehouseSuggestions=Awaited<ReturnType<typeof readOrderWarehouseSuggestions>>;
