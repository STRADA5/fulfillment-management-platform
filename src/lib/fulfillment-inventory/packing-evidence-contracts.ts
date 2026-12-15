import {z} from 'zod';
import {PackingEventSchema} from './packing-confirmation';
const count=z.number().int().nonnegative().max(2147483647);
const stamp=z.iso.datetime({offset:true});
const input=z.strictObject({reservation_id:z.uuid(),order_item_id:z.uuid(),variant_id:z.uuid(),batch_id:z.uuid(),
 sku:z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,31}-(S1|K6|K10|K12|K100)$/),expected_packed_packages:count,
 expected_reservation_updated_at:stamp,expected_item_updated_at:stamp,expected_batch_updated_at:stamp,
 expected_balance_version:count.refine(n=>n>0),expected_link_version:count.refine(n=>n>0),identity_checked:z.literal(true),lot_checked:z.literal(true)});
export const SavedPackingEvidenceSchema=PackingEventSchema.safeExtend({input}).refine(e=>{
 const r=e.result,i=e.input;
 return e.event_id===r.packing_event_id&&e.actor_user_id===r.actor_user_id&&e.recorded_at===r.recorded_at&&!r.replayed&&
  i.reservation_id===r.reservation_id&&i.order_item_id===r.order_item_id&&i.variant_id===r.variant_id&&i.batch_id===r.batch_id&&i.sku===r.sku&&
  i.expected_packed_packages+1===r.packed_packages_after;
});
const query=z.strictObject({client:z.uuid(),order:z.uuid(),event:z.uuid(),request:z.uuid()});
export type PackingEvidenceQuery=z.infer<typeof query>;
export function parsePackingEvidenceQuery(value:unknown):PackingEvidenceQuery|null{const p=query.safeParse(value);return p.success?p.data:null;}
export function packingEvidenceUrl(q:PackingEvidenceQuery){return '/fulfillment/packing/confirmation?'+new URLSearchParams({client:q.client,order:q.order,event:q.event,request:q.request});}
