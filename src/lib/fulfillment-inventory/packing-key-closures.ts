import 'server-only';
import {z} from 'zod';
import {getPackingEvidenceSession} from '@/lib/fulfillment-inventory/packing-evidence';
import {PackingKeyClosureReadSchema,parsePackingKeyClosureQuery,parsePackingKeyClosureForm,type PackingKeyClosure} from './packing-key-closure-contracts';
import {equalEvidence} from './repack-work-contracts';
const sourceShape=z.strictObject({owner_tenant_id:z.uuid(),order_id:z.uuid(),location_id:z.uuid(),custodian_provider_id:z.uuid().nullable()});
type Scope={client:string;order:string;request:string};
function verified(raw:unknown,q:Scope,actor:string,source:z.infer<typeof sourceShape>){
 const p=PackingKeyClosureReadSchema.safeParse(raw);if(!p.success)return null;const r=p.data,c=r.closure;
 if(r.owner_tenant_id!==q.client||r.order_id!==q.order||r.actor_user_id!==actor||r.request_id!==q.request||
  (c&&(c.location_id!==source.location_id||c.custodian_provider_id!==source.custodian_provider_id)))return null;
 return r;
}
export async function readPackingKeyClosure(raw:unknown){
 const q=parsePackingKeyClosureQuery(raw);if(!q)return {error:'invalid' as const};
 try{
  const {client,user}=await getPackingEvidenceSession();
  if(user.id!==q.reviewer)return {error:'unavailable' as const};
  const source=await client.rpc('read_fulfillment_packing_order_source',{p_owner:q.client,p_order:q.order}),s=sourceShape.safeParse(source.data);
  if(source.error||!s.success||s.data.owner_tenant_id!==q.client||s.data.order_id!==q.order)return {error:'unavailable' as const};
  const response=await client.rpc('read_fulfillment_packing_key_closure',{p_owner:q.client,p_order:q.order,p_request:q.request});
  const r=verified(response.data,q,user.id,s.data);if(response.error||!r)return {error:'unavailable' as const};
  return {closure:r.closure}; // Null is only a bounded observation, not failure.
 }catch{return {error:'unavailable' as const};}
}
export type ClosePackingKeyResult={error?:'invalid'|'uncertain';closure?:PackingKeyClosure};
// Server-only boundary for deliberate original-key closure. No replacement
// key, packing confirmation, stock release or automatic navigation is created.
export async function closeUnregisteredPackingKey(form:FormData):Promise<ClosePackingKeyResult>{
 const q=parsePackingKeyClosureForm(form);if(!q)return {error:'invalid'};
 const unknown=():ClosePackingKeyResult=>({error:'uncertain'});
 try{
  const {client,user}=await getPackingEvidenceSession();
  // A reopened tab must not fence the same UUID in a different login namespace.
  // Never forward reviewer as an actor override: SQL derives the authenticated actor.
  if(user.id!==q.reviewer)return unknown();
  const source=await client.rpc('read_fulfillment_packing_order_source',{p_owner:q.client,p_order:q.order}),s=sourceShape.safeParse(source.data);
  if(source.error||!s.success||s.data.owner_tenant_id!==q.client||s.data.order_id!==q.order)return unknown();
  const response=await client.rpc('close_unregistered_fulfillment_packing_key',{p_owner:q.client,p_order:q.order,p_request:q.request,p_reason:q.reason});
  const first=verified(response.data,q,user.id,s.data);if(response.error||!first?.closure||first.closure.reason!==q.reason)return unknown();
  const followup=await client.rpc('read_fulfillment_packing_key_closure',{p_owner:q.client,p_order:q.order,p_request:q.request});
  const original=verified(followup.data,q,user.id,s.data);
  if(followup.error||!original?.closure||!equalEvidence(original.closure,first.closure))return unknown();
  return {closure:original.closure};
 }catch{return unknown();}
}
