'use server';
import {getPackingEvidenceSession} from '@/lib/fulfillment-inventory/packing-evidence';
import {PackingIntentReadSchema} from './packing-intent-contracts';
import {parsePackingAbandonForm,samePackingRegistration,verifiedPackingAbandonment,retainPackingAbandonUncertainty,type PackingAbandonState} from './packing-abandon-contracts';
import {equalEvidence} from './repack-work-contracts';
// Connected to the original-review recovery detail, not the scanner. It closes only an
// existing own registered review, never missing history or a saved package.
export async function abandonPackingReviewAction(previous:unknown,form:unknown):Promise<PackingAbandonState>{
 const q=parsePackingAbandonForm(form),retain=(next:PackingAbandonState)=>retainPackingAbandonUncertainty(previous,next);
 if(!q)return retain({error:'Review the exact original registered scan, enter a clean reason and check both abandonment acknowledgements.'});
 const {original:i,reason}=q,unknown=()=>retain({uncertain:true,error:'Abandonment could not be verified. Keep this original review, reason and request key unchanged. Read original evidence; do not create a replacement scan.'});
 try{
  const {client,user}=await getPackingEvidenceSession();
  // The submitted original actor is correlation only. It is never authority
  // and never forwarded as an RPC actor override.
  if(user.id!==i.actor_user_id)return unknown();
  const scope={p_owner:i.owner_tenant_id,p_order:i.order_id,p_request:i.request_id};
  const matches=(raw:unknown)=>{const p=PackingIntentReadSchema.safeParse(raw);if(!p.success)return null;const v=p.data;
   return v.owner_tenant_id===i.owner_tenant_id&&v.order_id===i.order_id&&v.actor_user_id===user.id&&v.request_id===i.request_id&&
    v.intent&&samePackingRegistration(v.intent,i)?v.intent:null;
  };
  const before=await client.rpc('read_fulfillment_packing_intent',scope),observed=matches(before.data);
  if(before.error||!observed||observed.terminal&&(observed.terminal.status!=='abandoned'||observed.terminal.reason!==reason))return unknown();
  const changed=await client.rpc('abandon_fulfillment_packing_intent',{...scope,p_reason:reason}),first=matches(changed.data);
  if(changed.error||!first||!verifiedPackingAbandonment(first,i,reason))return unknown();
  const after=await client.rpc('read_fulfillment_packing_intent',scope),final=matches(after.data);
  const verified=verifiedPackingAbandonment(final,i,reason);
  if(after.error||!verified||!equalEvidence(first,verified))return unknown();
  return {abandoned:verified}; // No packed, stock-release, dispatch or new-key flag.
 }catch{return unknown();}
}
