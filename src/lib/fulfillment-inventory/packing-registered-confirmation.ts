'use server';
import {getPackingEvidenceSession} from '@/lib/fulfillment-inventory/packing-evidence';
import {PackingIntentReadSchema} from './packing-intent-contracts';
import {PackingResultSchema} from './packing-confirmation';
import {samePackingRegistration} from './packing-abandon-contracts';
import {equalEvidence} from './repack-work-contracts';
import {parseRegisteredPackingConfirmationForm,verifiedRegisteredPackingTerminal,verifiedRegisteredPackingEvidence,
 retainRegisteredPackingUncertainty,type RegisteredPackingConfirmationState} from './packing-registered-confirmation-contracts';
// Original-review confirmation screen. Never delegate to the unregistered
// lane, replace the reviewed snapshot, generate a key or release stock/payment.
export async function confirmRegisteredPackingAction(previous:unknown,form:unknown):Promise<RegisteredPackingConfirmationState>{
 const q=parseRegisteredPackingConfirmationForm(form),retain=(next:RegisteredPackingConfirmationState)=>retainRegisteredPackingUncertainty(previous,next);
 if(!q)return retain({error:'Review the original registered scan, scan its exact SKU and check both physical confirmations.'});
 const i=q.original,unknown=()=>retain({uncertain:true,error:'Packing outcome unverified. Keep the original registered review and request unchanged. Read original evidence or retry only this confirmation; do not count another scan.'});
 try{
  const {client,user}=await getPackingEvidenceSession();if(user.id!==i.actor_user_id)return unknown();
  const scope={p_owner:i.owner_tenant_id,p_order:i.order_id,p_request:i.request_id};
  const source={p_owner:i.owner_tenant_id,p_custodian:i.custodian_provider_id,p_location:i.location_id,p_order:i.order_id};
  const matches=(raw:unknown)=>{const p=PackingIntentReadSchema.safeParse(raw);if(!p.success)return null;const v=p.data;
   return v.owner_tenant_id===i.owner_tenant_id&&v.order_id===i.order_id&&v.request_id===i.request_id&&v.actor_user_id===user.id&&
    v.intent&&samePackingRegistration(v.intent,i)?v.intent:null;
  };
  const before=await client.rpc('read_fulfillment_packing_intent',scope),observed=matches(before.data);
  if(before.error||!observed||observed.terminal?.status==='abandoned')return unknown();
  let result=observed.terminal?.status==='saved'?observed.terminal.result:null;
  if(!result){
   const changed=await client.rpc('confirm_fulfillment_packing_scan',{...source,p_data:i.input,p_request:i.request_id});
   const parsed=PackingResultSchema.safeParse(changed.data);
   if(changed.error||!parsed.success)return unknown();
   result={...parsed.data,replayed:false};
  }
  // The mutation response alone cannot report success. Re-read the complete
  // immutable registration/terminal and the separately addressable event.
  const after=await client.rpc('read_fulfillment_packing_intent',scope),final=matches(after.data);
  const verified=verifiedRegisteredPackingTerminal(final,i);
  if(after.error||!verified||verified.terminal?.status!=='saved'||!equalEvidence(verified.terminal.result,result))return unknown();
  const proof=await client.rpc('read_fulfillment_packing_confirmation',{...source,p_event:verified.terminal.packing_event_id});
  if(proof.error||!verifiedRegisteredPackingEvidence(proof.data,verified))return unknown();
  return {confirmed:verified}; // Exact original terminal; no fresh scan or dispatch authority.
 }catch{return unknown();}
}
