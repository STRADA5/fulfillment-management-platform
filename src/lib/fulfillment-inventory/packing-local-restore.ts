import 'server-only';
import {z} from 'zod';
import {getPackingEvidenceSession} from './packing-evidence';
import {parsePackingRequestRecoveryQuery,PackingRequestRecoverySchema} from './packing-request-recovery-contracts';
import {PackingIntentReadSchema} from './packing-intent-contracts';
import {PackingKeyClosureReadSchema} from './packing-key-closure-contracts';
import {SavedPackingEvidenceSchema} from './packing-evidence-contracts';
import {PackingVerificationSchema} from './packing-confirmation';
import {PackingLocalContextSchema,type PackingLocalContext} from './packing-local-restore-contracts';
import {equalEvidence} from './repack-work-contracts';
const sourceShape=z.strictObject({owner_tenant_id:z.uuid(),order_id:z.uuid(),location_id:z.uuid(),custodian_provider_id:z.uuid().nullable()});
// Current-authority read-only context for local text capture and inspection.
// Null history is not permission for another scan or registration dispatch.
export async function readPackingLocalRestoreContext(input:unknown):Promise<{context:PackingLocalContext}|{error:'invalid'|'unavailable'}>{
 const q=parsePackingRequestRecoveryQuery(input);if(!q)return {error:'invalid'};
 const unavailable=()=>({error:'unavailable' as const});
 try{
  const {client,user}=await getPackingEvidenceSession();if(user.id!==q.reviewer)return unavailable();
  const args={p_owner:q.client,p_order:q.order},own={...args,p_request:q.request};
  const source=await client.rpc('read_fulfillment_packing_order_source',args),s=sourceShape.safeParse(source.data);
  if(source.error||!s.success||s.data.owner_tenant_id!==q.client||s.data.order_id!==q.order)return unavailable();
  const exact=(r:{owner_tenant_id:string;order_id:string;actor_user_id:string;request_id:string})=>r.owner_tenant_id===q.client&&r.order_id===q.order&&r.actor_user_id===q.reviewer&&r.request_id===q.request;
  const sameSource=(r:{location_id:string;custodian_provider_id:string|null})=>r.location_id===s.data.location_id&&r.custodian_provider_id===s.data.custodian_provider_id;
  const intentRead=await client.rpc('read_fulfillment_packing_intent',own),i=PackingIntentReadSchema.safeParse(intentRead.data);
  if(intentRead.error||!i.success||!exact(i.data)||i.data.intent&&!sameSource(i.data.intent))return unavailable();
  const closureRead=await client.rpc('read_fulfillment_packing_key_closure',own),c=PackingKeyClosureReadSchema.safeParse(closureRead.data);
  if(closureRead.error||!c.success||!exact(c.data)||c.data.closure&&!sameSource(c.data.closure))return unavailable();
  const eventRead=await client.rpc('read_fulfillment_packing_confirmation_request',own),e=PackingRequestRecoverySchema.safeParse(eventRead.data);
  if(eventRead.error||!e.success||!exact(e.data)||e.data.event&&!sameSource(e.data.event.result))return unavailable();
  if(e.data.event){
   const proof=await client.rpc('read_fulfillment_packing_confirmation',{...args,p_location:s.data.location_id,p_custodian:s.data.custodian_provider_id,p_event:e.data.event.event_id});
   const p=SavedPackingEvidenceSchema.safeParse(proof.data);if(proof.error||!p.success||!equalEvidence(p.data,e.data.event))return unavailable();
  }
  const existing=!!(i.data.intent||c.data.closure||e.data.event);
  // A fresh release/lot snapshot is needed only to inspect unsubmitted text.
  // Existing originals remain original-record-only even if no longer packable.
  let snapshot:unknown;
  if(!existing){
   const read=await client.rpc('read_fulfillment_packing_verification',{...args,p_location:s.data.location_id,p_custodian:s.data.custodian_provider_id}),p=PackingVerificationSchema.safeParse(read.data);
   if(read.error||!p.success||p.data.owner_tenant_id!==q.client||p.data.order_id!==q.order||!sameSource(p.data))return unavailable();
   snapshot=p.data;
  }
  if((await getPackingEvidenceSession()).user.id!==q.reviewer)return unavailable();
  // Recheck source authority after the other reads, without substituting a new
  // source or taking any client-owned hint as authorization.
  const finalSource=await client.rpc('read_fulfillment_packing_order_source',args),last=sourceShape.safeParse(finalSource.data);
  if(finalSource.error||!last.success||!equalEvidence(last.data,s.data))return unavailable();
  const parsed=PackingLocalContextSchema.safeParse(existing?{mode:'original-record-only',scope:q,read_only:true,may_submit:false}:{mode:'inspect-text-only',scope:q,snapshot,read_only:true,may_submit:false});
  return parsed.success?{context:parsed.data}:unavailable();
 }catch{return unavailable();}
}
