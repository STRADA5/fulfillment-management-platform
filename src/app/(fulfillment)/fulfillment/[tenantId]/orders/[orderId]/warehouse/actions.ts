'use server';
import {WarehouseBookingOperation,bookingOperationScope,bookingReceiptMatches,type BookingActionResult} from '@/lib/fulfillment-inventory/warehouse-booking-contracts';
import {WarehouseBookingError,reserveReviewedWarehouseBooking,cancelUnpaidWarehouseBooking,readOriginalWarehouseBooking,readWarehouseBookingReview} from '@/lib/fulfillment-inventory/warehouse-booking';

function message(error:WarehouseBookingError){
 switch(error.kind){
  case 'access':return 'Your account cannot change this order. Ask your company manager to review access.';
  case 'changed':return 'The order or stock changed, or another save is still finishing. Check the saved result first.';
  case 'stock-unavailable':return 'This warehouse no longer has the reviewed stock. Review the order again.';
  case 'already-assigned':return 'This order already has a stock assignment. Check its saved result.';
  case 'payment-review':return 'Payment or shipping activity needs staff review. Stock has not been released by this request.';
  case 'invalid':return 'Reopen this order before continuing.';
  default:return 'The result could not be confirmed. Check this same request before making another change.';
 }
}
export async function saveWarehouseBookingOperation(input:unknown):Promise<BookingActionResult>{
 const p=WarehouseBookingOperation.safeParse(input);if(!p.success)return{error:'Reopen this order before continuing.'};
 const op=p.data;
 try{
  const receipt=op.kind==='hold'?await reserveReviewedWarehouseBooking(op.review,op.requestId):await cancelUnpaidWarehouseBooking({clientTenantId:op.clientTenantId,orderId:op.orderId,bookingId:op.bookingId,reason:op.reason,requestId:op.requestId});
  if(!bookingReceiptMatches(op,receipt))return{error:'The saved result could not be confirmed. Check this same request.'};
  return{receipt};
 }catch(error){if(error instanceof WarehouseBookingError)return{error:message(error)};throw error;}
}
export async function checkWarehouseBookingOperation(input:unknown):Promise<BookingActionResult>{
 const p=WarehouseBookingOperation.safeParse(input);if(!p.success)return{error:'The saved request is incomplete. Ask your company manager to review this order.'};
 const op=p.data,s=bookingOperationScope(op);
 try{
  const receipt=await readOriginalWarehouseBooking(s.client,s.order,op.requestId);
  // An absent read is not permission to create a different request: a delayed write may still arrive.
  if(!receipt)return{error:'No completed result is visible yet. You can check again or retry this same request.'};
  if(!bookingReceiptMatches(op,receipt)||(op.kind==='cancel'&&receipt.status!=='released'))return{error:'The saved result needs staff review. Do not start a replacement request.'};
  return{receipt};
 }catch(error){if(error instanceof WarehouseBookingError)return{error:message(error)};throw error;}
}
export async function refreshWarehouseBookingReview(input:unknown){
 const p=WarehouseBookingOperation.safeParse(input);if(!p.success||p.data.kind!=='hold')return{error:'Reopen the order to review stock.'};
 const op=p.data;
 try{
  const review=await readWarehouseBookingReview(op.review.client_tenant_id,op.review.order_id,op.review.location_id);
  // Retain both warehouse and request identity. A delayed original write can only recover its original booking.
  return{operation:{...op,review}};
 }catch(error){if(error instanceof WarehouseBookingError)return{error:message(error)};throw error;}
}
