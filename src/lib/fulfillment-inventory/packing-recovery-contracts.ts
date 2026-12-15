import {z} from 'zod';
import {PackSizeSchema} from './packs';
const stamp=z.iso.datetime({precision:6}).regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z$/).refine(v=>!v.startsWith('0000-'));
const cursor=z.strictObject({recorded_at:stamp,event_id:z.uuid()});
type Cursor=z.infer<typeof cursor>;
export function packingRecoveryBefore(a:Cursor,b:Cursor){return a.recorded_at<b.recorded_at||(a.recorded_at===b.recorded_at&&a.event_id.toLowerCase()<b.event_id.toLowerCase());}
const count=z.number().int().nonnegative().max(2147483647);
const item=cursor.extend({request_id:z.uuid(),sku:z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,31}-(S1|K6|K10|K12|K100)$/),units_per_pack:PackSizeSchema,lot_number:z.string().min(1),
 packed_packages_after:count.refine(n=>n>0),remaining_packages_after:count,allocated_packages:count.refine(n=>n>0)})
 .refine(v=>v.packed_packages_after+v.remaining_packages_after===v.allocated_packages&&v.sku.endsWith(v.units_per_pack===1?'-S1':`-K${v.units_per_pack}`));
export const PackingRecoveryIndexSchema=z.strictObject({owner_tenant_id:z.uuid(),order_id:z.uuid(),actor_user_id:z.uuid(),read_only:z.literal(true),inventory_changed:z.literal(false),
 items:z.array(item).max(50),next_cursor:cursor.nullable()}).refine(v=>
 new Set(v.items.map(i=>i.event_id.toLowerCase())).size===v.items.length&&new Set(v.items.map(i=>i.request_id.toLowerCase())).size===v.items.length&&
 v.items.every((i,n)=>n===0||packingRecoveryBefore(i,v.items[n-1]))&&
 (v.next_cursor===null||(v.items.length===50&&v.next_cursor.recorded_at===v.items[49].recorded_at&&v.next_cursor.event_id===v.items[49].event_id)));
const query=z.strictObject({client:z.uuid(),order:z.uuid(),beforeAt:stamp.optional(),beforeId:z.uuid().optional()})
 .refine(v=>(v.beforeAt===undefined)===(v.beforeId===undefined));
export type PackingRecoveryQuery=z.infer<typeof query>;
export function parsePackingRecoveryQuery(value:unknown):PackingRecoveryQuery|null{const r=query.safeParse(value);return r.success?r.data:null;}
export function packingRecoveryUrl(q:PackingRecoveryQuery){return '/fulfillment/packing/recovery?'+new URLSearchParams({client:q.client,order:q.order,...(q.beforeAt&&q.beforeId?{beforeAt:q.beforeAt,beforeId:q.beforeId}:{})});}
export const packingRecoveryMissing='This is not proof that a scan failed. It may still be in flight and could finish later, or may not be visible under this login. Keep any original uncertain confirmation unchanged. Do not create a replacement scan or retry key from missing history.';
