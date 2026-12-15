import {z} from 'zod';
import {PackSizeSchema} from '@/lib/fulfillment-inventory/packs';
import {BuyerCatalogConfirmationEventSchema} from './catalog-confirmation-contracts';
import {BuyerCatalogWithdrawalEventSchema} from './catalog-withdrawal-contracts';

// Canonical UTC microseconds preserve PostgreSQL ordering. Date.parse loses
// the final three digits and must not be used to compare paging positions.
const stamp=z.iso.datetime({precision:6}).regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z$/).refine(v=>!v.startsWith('0000-'));
export const BuyerCatalogRecoveryCursorSchema=z.strictObject({recorded_at:stamp,event_id:z.uuid()});
export type BuyerCatalogRecoveryCursor=z.infer<typeof BuyerCatalogRecoveryCursorSchema>;
export function catalogRecoveryBefore(a:BuyerCatalogRecoveryCursor,b:BuyerCatalogRecoveryCursor) {
 return a.recorded_at<b.recorded_at||(a.recorded_at===b.recorded_at&&a.event_id.toLowerCase()<b.event_id.toLowerCase());
}
const flags={owner_tenant_id:z.uuid(),actor_user_id:z.uuid(),read_only:z.literal(true),inventory_changed:z.literal(false),catalog_changed:z.literal(false)};
const item=BuyerCatalogRecoveryCursorSchema.extend({request_id:z.uuid(),catalog_id:z.uuid(),catalog_version:z.number().int().min(1).max(2147483647),
 account_id:z.uuid(),variant_id:z.uuid(),batch_id:z.uuid(),operation:z.enum(['created','updated','withdrawn']),reference:z.string().min(1).max(120),
 account_name:z.string().min(1),product_name:z.string().min(1),sku:z.string().min(1).max(36),units_per_pack:PackSizeSchema,lot_number:z.string().min(1)});
export const BuyerCatalogRecoveryIndexSchema=z.strictObject({...flags,items:z.array(item).max(50),next_cursor:BuyerCatalogRecoveryCursorSchema.nullable()})
 .refine(v=>new Set(v.items.map(i=>i.request_id.toLowerCase())).size===v.items.length&&v.items.every((i,n)=>n===0||catalogRecoveryBefore(i,v.items[n-1]))&&
  (v.next_cursor===null||(v.items.length===50&&v.next_cursor.event_id===v.items[49].event_id&&v.next_cursor.recorded_at===v.items[49].recorded_at)));
export const BuyerCatalogRecoveredRequestSchema=z.strictObject({...flags,request_id:z.uuid(),event:z.union([BuyerCatalogConfirmationEventSchema,BuyerCatalogWithdrawalEventSchema]).nullable()})
 .refine(v=>v.event===null||(v.event.owner_tenant_id===v.owner_tenant_id&&v.event.actor_user_id===v.actor_user_id&&v.event.request_id===v.request_id));

export const catalogRecoveryMissingMessage='No matching committed catalog result is visible in this read. The request may still be in flight and could finish later. This is not proof that it failed; do not start a new request on this basis.';

// Search parameters are untrusted: duplicated fields arrive as arrays. Never
// turn an invalid/mixed lookup into a different successful discovery request.
export function parseCatalogRecoveryQuery(value:unknown) {
 const parsed=z.strictObject({client:z.uuid(),request:z.uuid().optional(),beforeAt:stamp.optional(),beforeId:z.uuid().optional()}).safeParse(value);
 if(!parsed.success)return null;
 const q=parsed.data;
 if((q.beforeAt===undefined)!==(q.beforeId===undefined)||(q.request!==undefined&&q.beforeAt!==undefined))return null;
 return {owner:q.client,request:q.request,before:q.beforeAt!==undefined?{recorded_at:q.beforeAt,event_id:q.beforeId!}:undefined};
}
