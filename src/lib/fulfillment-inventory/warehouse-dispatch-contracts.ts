import {z} from 'zod';
import {PackingVerificationSchema} from './packing-confirmation';
const uuid=z.uuid(),carrier=z.string().min(2).max(80).regex(/^[^\x00-\x1f\x7f]+$/).refine(v=>v===v.trim()),tracking=z.string().min(4).max(120).regex(/^[^\x00-\x1f\x7f]+$/).refine(v=>v===v.trim());
export const WarehouseDispatchReceipt=z.strictObject({client_tenant_id:uuid,order_id:uuid,booking_id:uuid,shipment_id:uuid,request_id:uuid,
 carrier,tracking_number:tracking,status:z.literal('in_transit'),inventory_changed:z.literal(false),label_purchased:z.literal(false)});
const CompletePacking=PackingVerificationSchema.refine(v=>v.lines.every(l=>l.remaining_packages===0));
export const WarehouseDispatchView=z.discriminatedUnion('state',[
 z.strictObject({client_tenant_id:uuid,order_id:uuid,booking_id:uuid,state:z.literal('review'),review:CompletePacking,order_number:z.string().min(1).max(160),warehouse_name:z.string().min(1).max(120),read_only:z.literal(true)}),
 z.strictObject({client_tenant_id:uuid,order_id:uuid,state:z.literal('recorded'),shipment:WarehouseDispatchReceipt,historical:z.literal(true),read_only:z.literal(true)}),
]).refine(v=>v.state==='review'?v.review.owner_tenant_id===v.client_tenant_id&&v.review.order_id===v.order_id:v.shipment.client_tenant_id===v.client_tenant_id&&v.shipment.order_id===v.order_id);
export const WarehouseDispatchOperation=z.strictObject({client:uuid,order:uuid,booking:uuid,reviewer:uuid,request:uuid,review:CompletePacking,
 carrier:z.string().trim().pipe(carrier),tracking:z.string().trim().pipe(tracking),dispatched:z.literal(true),
}).refine(v=>v.client===v.review.owner_tenant_id&&v.order===v.review.order_id);
export type DispatchView=z.infer<typeof WarehouseDispatchView>;
export type DispatchResult={saved?:z.infer<typeof WarehouseDispatchReceipt>;error?:string;uncertain?:boolean};
