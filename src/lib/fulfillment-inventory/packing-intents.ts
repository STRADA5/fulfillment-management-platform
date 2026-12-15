import 'server-only';
import {z} from 'zod';
import {getPackingEvidenceSession} from '@/lib/fulfillment-inventory/packing-evidence';
import {parsePackingForm} from './packing-confirmation';
import {PackingIntentReadSchema,PackingIntentIndexSchema,type PackingIntent} from './packing-intent-contracts';
import {equalEvidence} from './repack-work-contracts';
const detail=z.strictObject({client:z.uuid(),order:z.uuid(),request:z.uuid()});
const discovery=z.strictObject({client:z.uuid(),order:z.uuid(),after:z.uuid().optional()});
export async function readPackingIntent(input:unknown){
 const q=detail.safeParse(input);if(!q.success)return {error:'invalid' as const};
 try{
  const {client,user}=await getPackingEvidenceSession(),response=await client.rpc('read_fulfillment_packing_intent',
   {p_owner:q.data.client,p_order:q.data.order,p_request:q.data.request});
  const p=PackingIntentReadSchema.safeParse(response.data);
  if(response.error||!p.success||p.data.owner_tenant_id!==q.data.client||p.data.order_id!==q.data.order||
   p.data.actor_user_id!==user.id||p.data.request_id!==q.data.request)return {error:'unavailable' as const};
  // Null is a bounded observation, NOT a failed-operation proof or new-key grant.
  return {intent:p.data.intent};
 }catch{return {error:'unavailable' as const};}
}
export async function listPackingIntents(input:unknown){
 const q=discovery.safeParse(input);if(!q.success)return {error:'invalid' as const};
 try{
  const {client,user}=await getPackingEvidenceSession(),response=await client.rpc('list_fulfillment_packing_intents',
   {p_owner:q.data.client,p_order:q.data.order,p_after:q.data.after??null});
  const p=PackingIntentIndexSchema.safeParse(response.data);
  if(response.error||!p.success||p.data.owner_tenant_id!==q.data.client||p.data.order_id!==q.data.order||p.data.actor_user_id!==user.id||
   (q.data.after&&p.data.items.some(i=>i.id.toLowerCase()<=q.data.after!.toLowerCase())))return {error:'unavailable' as const};
  return {index:p.data};
 }catch{return {error:'unavailable' as const};}
}
export type PreparePackingReviewResult={error?:'invalid'|'uncertain';intent?:PackingIntent};
// Server-only boundary used by the deliberate registration Server Action.
// This saves a review, never calls confirm, never revalidates or returns packed.
export async function preparePackingReview(form:FormData,expectedReviewer?:string):Promise<PreparePackingReviewResult>{
 if(!(form instanceof FormData)||expectedReviewer!==undefined&&!z.uuid().safeParse(expectedReviewer).success)return {error:'invalid'};
 const parsed=parsePackingForm(form);if(!parsed)return {error:'invalid'};
 const {snapshot:s,line:l,data,request}=parsed;
 const unknown=():PreparePackingReviewResult=>({error:'uncertain'});
 try{
  const {client,user}=await getPackingEvidenceSession();
  // A former login's original request cannot be rebound to a new SDK actor.
  // Reviewer is correlation only and is never forwarded as an RPC override.
  if(expectedReviewer!==undefined&&user.id!==expectedReviewer)return unknown();
  const response=await client.rpc('register_fulfillment_packing_intent',
   {p_owner:s.owner_tenant_id,p_order:s.order_id,p_custodian:s.custodian_provider_id,p_location:s.location_id,p_data:data,p_request:request});
  const matches=(raw:unknown)=>{
   const p=PackingIntentReadSchema.safeParse(raw);if(!p.success)return null;const r=p.data,i=r.intent;
   if(!i||r.owner_tenant_id!==s.owner_tenant_id||r.order_id!==s.order_id||r.actor_user_id!==user.id||r.request_id!==request||
    i.location_id!==s.location_id||i.custodian_provider_id!==s.custodian_provider_id||!equalEvidence(i.input,data)||
    !equalEvidence(i.snapshot.lines.find(v=>v.reservation_id===l.reservation_id),l))return null;
   return i;
  };
  const registered=matches(response.data);if(response.error||!registered)return unknown();
  const followup=await client.rpc('read_fulfillment_packing_intent',{p_owner:s.owner_tenant_id,p_order:s.order_id,p_request:request});
  const original=matches(followup.data);
  if(followup.error||!original||original.id!==registered.id||original.audit_id!==registered.audit_id||original.created_at!==registered.created_at||
   !equalEvidence(original.snapshot,registered.snapshot))return unknown();
  // A concurrent terminal can legitimately appear between these reads. Return
  // its verified state; never erase it by relabeling the earlier draft prepared.
  if(registered.terminal&&!equalEvidence(registered.terminal,original.terminal))return unknown();
  return {intent:original};
 }catch{return unknown();}
}
