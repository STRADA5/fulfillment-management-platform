import {z} from 'zod';
const stamp=z.iso.datetime({precision:6}).regex(/^\d{4}-.+\.\d{6}Z$/).refine(v=>!v.startsWith('0000-'));
export const PackingKeyClosureReason=z.string().min(1).max(120).regex(/^[^\p{Cc}\u2028\u2029]+$/u).refine(v=>v.trim()===v);
export const PackingKeyClosureSchema=z.strictObject({id:z.uuid(),owner_tenant_id:z.uuid(),order_id:z.uuid(),custodian_provider_id:z.uuid().nullable(),
 location_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),audit_id:z.uuid(),reason:PackingKeyClosureReason,recorded_at:stamp,
 request_closed:z.literal(true),packing_saved:z.literal(false),inventory_changed:z.literal(false),closed_unregistered:z.literal(true)});
export const PackingKeyClosureReadSchema=z.strictObject({owner_tenant_id:z.uuid(),order_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),
 read_only:z.literal(true),inventory_changed:z.literal(false),closure:PackingKeyClosureSchema.nullable()})
 .refine(v=>!v.closure||(v.closure.owner_tenant_id===v.owner_tenant_id&&v.closure.order_id===v.order_id&&
  v.closure.actor_user_id===v.actor_user_id&&v.closure.request_id===v.request_id));
// Original reviewer is correlation only, never caller-supplied authority.
const query=z.strictObject({client:z.uuid(),order:z.uuid(),request:z.uuid(),reviewer:z.uuid()});
export type PackingKeyClosureQuery=z.infer<typeof query>;
export function parsePackingKeyClosureQuery(raw:unknown){const p=query.safeParse(raw);return p.success?p.data:null;}
export function packingKeyClosureUrl(q:PackingKeyClosureQuery){return '/fulfillment/packing/close?'+new URLSearchParams({client:q.client,order:q.order,request:q.request,reviewer:q.reviewer});}
const fields=new Set(['client','order','request','reviewer','reason','originalKeyChecked','noPackingClaimChecked']);
export function parsePackingKeyClosureForm(form:unknown){
 if(!(form instanceof FormData))return null;
 if([...form.keys()].some(k=>!fields.has(k)&&!k.startsWith('$ACTION_')))return null;
 const one=(k:string)=>form.getAll(k).length===1?form.get(k):null;
 const scope=parsePackingKeyClosureQuery({client:one('client'),order:one('order'),request:one('request'),reviewer:one('reviewer')}),reason=PackingKeyClosureReason.safeParse(one('reason'));
 if(!scope||!reason.success||one('originalKeyChecked')!=='yes'||one('noPackingClaimChecked')!=='yes')return null;
 return {...scope,reason:reason.data};
}
export type PackingKeyClosure= z.infer<typeof PackingKeyClosureSchema>;
export function verifiedPackingKeyClosure(raw:unknown,q:PackingKeyClosureQuery,reason?:string){
 const p=PackingKeyClosureSchema.safeParse(raw);if(!p.success)return null;const c=p.data;
 return c.owner_tenant_id===q.client&&c.order_id===q.order&&c.actor_user_id===q.reviewer&&c.request_id===q.request&&
  (reason===undefined||c.reason===reason)?c:null;
}
export type PackingKeyClosureState={error?:string;uncertain?:true;closed?:PackingKeyClosure};
export function retainPackingClosureUncertainty(previous:unknown,next:PackingKeyClosureState):PackingKeyClosureState{
 return previous!==null&&typeof previous==='object'&&(previous as {uncertain?:unknown}).uncertain===true&&!next.closed?{...next,uncertain:true}:next;
}
export const packingKeyClosureWarning='Closing the original request key is not proof that a package was packed or that inventory was released. Missing closure history never permits a replacement key.';
