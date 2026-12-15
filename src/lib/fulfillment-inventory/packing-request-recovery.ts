import 'server-only';
import {z} from 'zod';
import {getPackingEvidenceSession} from './packing-evidence';
import {SavedPackingEvidenceSchema} from './packing-evidence-contracts';
import {PackingRequestRecoverySchema,parsePackingRequestRecoveryQuery} from './packing-request-recovery-contracts';
import {equalEvidence} from './repack-work-contracts';
const sourceShape=z.strictObject({owner_tenant_id:z.uuid(),order_id:z.uuid(),location_id:z.uuid(),custodian_provider_id:z.uuid().nullable()});
// Staged for the scanner transition: never calls a packing/registration mutation.
export async function readOriginalPackingRequest(input:unknown){
 const q=parsePackingRequestRecoveryQuery(input);if(!q)return {error:'invalid' as const};
 const unavailable=()=>({error:'unavailable' as const});
 try{
  const {client,user}=await getPackingEvidenceSession();if(user.id!==q.reviewer)return unavailable();
  const source=await client.rpc('read_fulfillment_packing_order_source',{p_owner:q.client,p_order:q.order}),s=sourceShape.safeParse(source.data);
  if(source.error||!s.success||s.data.owner_tenant_id!==q.client||s.data.order_id!==q.order)return unavailable();
  const read=await client.rpc('read_fulfillment_packing_confirmation_request',{p_owner:q.client,p_order:q.order,p_request:q.request}),p=PackingRequestRecoverySchema.safeParse(read.data);
  if(read.error||!p.success)return unavailable();const r=p.data,e=r.event;
  if(r.owner_tenant_id!==q.client||r.order_id!==q.order||r.actor_user_id!==q.reviewer||r.request_id!==q.request)return unavailable();
  if(e){
   if(e.result.location_id!==s.data.location_id||e.result.custodian_provider_id!==s.data.custodian_provider_id)return unavailable();
   const proof=await client.rpc('read_fulfillment_packing_confirmation',{p_owner:q.client,p_order:q.order,p_location:s.data.location_id,p_custodian:s.data.custodian_provider_id,p_event:e.event_id});
   const event=SavedPackingEvidenceSchema.safeParse(proof.data);
   if(proof.error||!event.success||!equalEvidence(event.data,e))return unavailable();
  }
  // A login change during the lookup cannot claim the former operator's result.
  if((await getPackingEvidenceSession()).user.id!==q.reviewer)return unavailable();
  return {lookup:r};
 }catch{return unavailable();}
}
