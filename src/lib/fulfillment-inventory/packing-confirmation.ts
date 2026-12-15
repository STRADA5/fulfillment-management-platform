import {z} from 'zod';
import {PackingSnapshotSchema} from './packing-snapshot';
const count=z.number().int().nonnegative().max(2147483647),stamp=z.iso.datetime({offset:true});
const {lines,confirmation_supported:_unsupported,...base}=PackingSnapshotSchema.shape;
const packedLine=lines.element.safeExtend({packed_packages:count,remaining_packages:count})
 .refine(l=>l.packed_packages+l.remaining_packages===l.allocated_packages);
export const PackingVerificationSchema=z.strictObject({...base,confirmation_supported:z.literal(true),lines:z.array(packedLine).min(1).max(200)})
 .refine(v=>PackingSnapshotSchema.safeParse({...v,confirmation_supported:false,lines:v.lines.map(({packed_packages:_p,remaining_packages:_r,...line})=>line)}).success);
export type PackingVerification=z.infer<typeof PackingVerificationSchema>;
export const PackingResultSchema=z.strictObject({packing_event_id:z.uuid(),owner_tenant_id:z.uuid(),custodian_provider_id:z.uuid().nullable(),location_id:z.uuid(),order_id:z.uuid(),
 reservation_id:z.uuid(),order_item_id:z.uuid(),variant_id:z.uuid(),batch_id:z.uuid(),sku:z.string(),units_per_pack:z.union([z.literal(1),z.literal(6),z.literal(10),z.literal(12),z.literal(100)]),
 package_count:z.literal(1),packed_packages_after:count.refine(n=>n>0),remaining_packages_after:count,allocated_packages:count.refine(n=>n>0),
 source_available_packages_at_confirmation:count,batch_available_packages_at_confirmation:count,lot_number:z.string(),supplier_lot_number:z.string(),expires_at:z.iso.date(),
 actor_user_id:z.uuid(),recorded_at:stamp,inventory_changed:z.literal(false),packing_saved:z.literal(true),replayed:z.boolean()})
 .refine(v=>v.packed_packages_after+v.remaining_packages_after===v.allocated_packages&&v.sku.endsWith(v.units_per_pack===1?'-S1':`-K${v.units_per_pack}`));
export const PackingEventSchema=z.strictObject({event_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),recorded_at:stamp,input:z.record(z.string(),z.unknown()),result:PackingResultSchema,historical:z.literal(true)});
export type PackingState={error?:string;stale?:boolean;uncertain?:boolean;saved?:z.infer<typeof PackingResultSchema>};
const packingFields=new Set(['snapshot','reservationId','rawSku','requestId','identityChecked','lotChecked']);
export function parsePackingForm(form:unknown) {
 if(!(form instanceof FormData))return null;
 if([...form.keys()].some(key=>!packingFields.has(key)&&!key.startsWith('$ACTION_')))return null;
 const one=(key:string)=>form.getAll(key).length===1?form.get(key):null;
 const raw=one('snapshot');if(typeof raw!=='string'||raw.length>180000)return null;
 let parsed;try{parsed=PackingVerificationSchema.safeParse(JSON.parse(raw));}catch{return null;}if(!parsed.success)return null;
 const snapshot=parsed.data,reservation=one('reservationId'),rawSku=one('rawSku'),request=one('requestId');
 if(!z.uuid().safeParse(request).success||typeof reservation!=='string'||typeof rawSku!=='string'||one('identityChecked')!=='yes'||one('lotChecked')!=='yes')return null;
 const line=snapshot.lines.find(l=>l.reservation_id===reservation);if(!line||line.remaining_packages<1||rawSku!==line.sku)return null;
 return {snapshot,line,request:request as string,data:{reservation_id:line.reservation_id,order_item_id:line.order_item_id,variant_id:line.variant_id,batch_id:line.batch_id,sku:rawSku,
  expected_packed_packages:line.packed_packages,expected_reservation_updated_at:line.reservation_updated_at,expected_item_updated_at:line.item_updated_at,
  expected_batch_updated_at:line.batch_updated_at,expected_balance_version:line.balance_version,expected_link_version:snapshot.linked_order_version,identity_checked:true,lot_checked:true}};
}
