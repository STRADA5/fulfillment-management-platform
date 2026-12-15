import 'server-only';
import {z} from 'zod';
import {WarehouseBookingReview,WarehouseBookingReceipt} from './warehouse-booking-contracts';
export {WarehouseBookingReview,WarehouseBookingReceipt} from './warehouse-booking-contracts';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {readOrderWarehouseSuggestions} from './order-routing';

const uuid=z.uuid();
type ErrorKind='invalid'|'changed'|'access'|'stock-unavailable'|'already-assigned'|'payment-review'|'unavailable'|'uncertain';
export class WarehouseBookingError extends Error{constructor(readonly kind:ErrorKind){super('Warehouse booking '+kind);}}
function failure(error:{code?:string;message?:string}|null,write=false):never{
 if(error?.code==='42501')throw new WarehouseBookingError('access');
 if(error?.code==='40001')throw new WarehouseBookingError('changed');
 if(error?.code==='23514'){
  if(['warehouse_booking_single_lot_required','warehouse_booking_stock_unavailable'].includes(error.message??''))throw new WarehouseBookingError('stock-unavailable');
  if(error.message==='warehouse_booking_already_assigned')throw new WarehouseBookingError('already-assigned');
  if(error.message==='warehouse_booking_payment_or_dispatch_review_required')throw new WarehouseBookingError('payment-review');
 }
 throw new WarehouseBookingError(write?'uncertain':'unavailable');
}
export async function readWarehouseBookingReview(clientTenantId:string,orderId:string,locationId:string){
 if(![clientTenantId,orderId,locationId].every(v=>uuid.safeParse(v).success))throw new WarehouseBookingError('invalid');
 const{client}=await getFulfillmentAccessSession();let response;
 try{response=await client.rpc('preview_fulfillment_warehouse_booking',{p_client:clientTenantId,p_order:orderId,p_location:locationId});}catch{throw new WarehouseBookingError('unavailable');}
 if(response.error)failure(response.error);
 const parsed=WarehouseBookingReview.safeParse(response.data);
 if(!parsed.success||parsed.data.client_tenant_id!==clientTenantId||parsed.data.order_id!==orderId||parsed.data.location_id!==locationId)throw new WarehouseBookingError('unavailable');
 return parsed.data;
}
export async function prepareNearestWarehouseBooking(clientTenantId:string,orderId:string){
 const suggestions=await readOrderWarehouseSuggestions(clientTenantId,orderId);
 if(suggestions.reason!=='ranked')return{reason:suggestions.reason,review:null};
 for(const candidate of suggestions.warehouses){
  try{return{reason:'review-ready' as const,review:await readWarehouseBookingReview(clientTenantId,orderId,candidate.locationId)};}
  catch(error){if(error instanceof WarehouseBookingError&&error.kind==='stock-unavailable')continue;throw error;}
 }
 return{reason:'stock-unavailable' as const,review:null};
}
export async function reserveReviewedWarehouseBooking(review:unknown,requestId:string){
 const parsed=WarehouseBookingReview.safeParse(review);if(!parsed.success||!uuid.safeParse(requestId).success)throw new WarehouseBookingError('invalid');
 const r=parsed.data,{client}=await getFulfillmentAccessSession();let response;
 try{response=await client.rpc('reserve_fulfillment_warehouse_booking',{p_client:r.client_tenant_id,p_order:r.order_id,p_location:r.location_id,p_review:r,p_request:requestId});}catch{throw new WarehouseBookingError('uncertain');}
 if(response.error)failure(response.error,true);
 const saved=WarehouseBookingReceipt.safeParse(response.data);
 if(!saved.success||saved.data.client_tenant_id!==r.client_tenant_id||saved.data.order_id!==r.order_id||saved.data.location_id!==r.location_id)throw new WarehouseBookingError('uncertain');
 return saved.data;
}
export async function readOriginalWarehouseBooking(clientTenantId:string,orderId:string,requestId:string){
 if(![clientTenantId,orderId,requestId].every(v=>uuid.safeParse(v).success))throw new WarehouseBookingError('invalid');
 const{client}=await getFulfillmentAccessSession();let response;
 try{response=await client.rpc('read_warehouse_booking_request',{p_client:clientTenantId,p_order:orderId,p_request:requestId});}catch{throw new WarehouseBookingError('unavailable');}
 if(response.error)failure(response.error);
 const parsed=z.strictObject({client_tenant_id:uuid,order_id:uuid,booking:WarehouseBookingReceipt.nullable()}).safeParse(response.data);
 if(!parsed.success||parsed.data.client_tenant_id!==clientTenantId||parsed.data.order_id!==orderId
  ||(parsed.data.booking&&(parsed.data.booking.client_tenant_id!==clientTenantId||parsed.data.booking.order_id!==orderId)))throw new WarehouseBookingError('unavailable');
 return parsed.data.booking;
}
export async function cancelUnpaidWarehouseBooking(input:{clientTenantId:string;orderId:string;bookingId:string;reason:string;requestId:string}){
 const parsed=z.strictObject({clientTenantId:uuid,orderId:uuid,bookingId:uuid,reason:z.string().trim().min(1).max(500),requestId:uuid}).safeParse(input);
 if(!parsed.success)throw new WarehouseBookingError('invalid');const r=parsed.data,{client}=await getFulfillmentAccessSession();let response;
 try{response=await client.rpc('cancel_unpaid_warehouse_booking',{p_client:r.clientTenantId,p_booking:r.bookingId,p_order:r.orderId,p_expected:1,p_reason:r.reason,p_request:r.requestId});}catch{throw new WarehouseBookingError('uncertain');}
 if(response.error)failure(response.error,true);const saved=WarehouseBookingReceipt.safeParse(response.data);
 if(!saved.success||saved.data.client_tenant_id!==r.clientTenantId||saved.data.order_id!==r.orderId||saved.data.booking_id!==r.bookingId||saved.data.status!=='released')throw new WarehouseBookingError('uncertain');
 return saved.data;
}
