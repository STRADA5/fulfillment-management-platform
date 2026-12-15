import {z} from 'zod';

const uuid=z.uuid(),count=z.number().int().min(0).max(2147483647);
const Stock=z.strictObject({batch_id:uuid,balance_id:uuid,balance_version:count.min(1),batch_updated_at:z.iso.datetime({offset:true}),
 quantity_available:count,quantity_on_hand:count,available:count,lot_number:z.string().min(1).max(1000),expires_at:z.iso.date().nullable()});
export const WarehouseBookingReview=z.strictObject({client_tenant_id:uuid,order_id:uuid,location_id:uuid,provider_id:uuid,
 warehouse_name:z.string().min(1).max(120),order_fingerprint:z.string().regex(/^[a-f0-9]{64}$/),reserved:z.literal(false),
 allocations:z.array(z.strictObject({order_item_id:uuid,variant_id:uuid,quantity:count.min(1),stock:Stock})).min(1).max(100),
}).superRefine((review,context)=>{
 const items=new Set<string>(),variants=new Map<string,string>(),batches=new Map<string,{stock:string;quantity:number;variant:string}>();
 for(const line of review.allocations){
  const id=line.stock.batch_id,previous=batches.get(id),quantity=(previous?.quantity??0)+line.quantity;
  if(items.has(line.order_item_id)||!Number.isSafeInteger(quantity)||quantity>line.stock.available||quantity>line.stock.quantity_available||quantity>line.stock.quantity_on_hand
   ||(variants.has(line.variant_id)&&variants.get(line.variant_id)!==id)||(previous&&(previous.stock!==JSON.stringify(line.stock)||previous.variant!==line.variant_id))){context.addIssue({code:'custom',message:'Allocation proof is inconsistent.'});return;}
  items.add(line.order_item_id);variants.set(line.variant_id,id);batches.set(id,{stock:JSON.stringify(line.stock),quantity,variant:line.variant_id});
 }
});
export const WarehouseBookingReceipt=z.strictObject({booking_id:uuid,client_tenant_id:uuid,order_id:uuid,location_id:uuid,
 status:z.enum(['reserved','released']),version:z.union([z.literal(1),z.literal(2)]),stock_reserved:z.boolean(),ready_for_packing:z.literal(false),
}).refine(r=>r.status==='reserved'?r.version===1&&r.stock_reserved:r.version===2&&!r.stock_reserved,{message:'Booking state is inconsistent.'});
export type BookingReview=z.infer<typeof WarehouseBookingReview>;
export type BookingReceipt=z.infer<typeof WarehouseBookingReceipt>;
export const WarehouseBookingOperation=z.discriminatedUnion('kind',[
 z.strictObject({kind:z.literal('hold'),requestId:uuid,review:WarehouseBookingReview}),
 z.strictObject({kind:z.literal('cancel'),requestId:uuid,clientTenantId:uuid,orderId:uuid,bookingId:uuid,locationId:uuid,reason:z.string().trim().min(1).max(500)}),
]);
export type BookingOperation=z.infer<typeof WarehouseBookingOperation>;
export type BookingActionResult={receipt?:BookingReceipt;error?:string};
export function bookingOperationScope(op:BookingOperation){
 return op.kind==='hold'?{client:op.review.client_tenant_id,order:op.review.order_id,location:op.review.location_id}:{client:op.clientTenantId,order:op.orderId,location:op.locationId};
}
export function bookingReceiptMatches(op:BookingOperation,value:unknown):value is BookingReceipt{
 const parsed=WarehouseBookingReceipt.safeParse(value);if(!parsed.success)return false;
 const s=bookingOperationScope(op),r=parsed.data;
 return r.client_tenant_id===s.client&&r.order_id===s.order&&r.location_id===s.location&&(op.kind==='hold'||r.booking_id===op.bookingId);
}
