import 'server-only';
import {getPackingEvidenceSession} from '@/lib/fulfillment-inventory/packing-evidence';
import {PackingIntentReadSchema,PackingIntentIndexSchema} from './packing-intent-contracts';
import {parsePackingReviewRecoveryQuery} from './packing-review-recovery-contracts';
// GET-only recovery. Reviewer is original-context correlation, never authority
// or an RPC actor argument. Current JWT/source authorization stays in SQL.
export async function readPackingReviewRecovery(raw:unknown){
 const q=parsePackingReviewRecoveryQuery(raw);if(!q)return {error:'invalid' as const};
 const unavailable=()=>({error:'unavailable' as const});
 try{
  const {client,user}=await getPackingEvidenceSession();
  if(q.reviewer&&q.reviewer!==user.id)return unavailable();
  if('request' in q){
   const r=await client.rpc('read_fulfillment_packing_intent',{p_owner:q.client,p_order:q.order,p_request:q.request});
   const p=PackingIntentReadSchema.safeParse(r.data);
   if(r.error||!p.success||p.data.owner_tenant_id!==q.client||p.data.order_id!==q.order||
    p.data.actor_user_id!==user.id||p.data.request_id!==q.request)return unavailable();
   return {view:{mode:'detail' as const,reviewer:user.id,intent:p.data.intent}};
  }
  const r=await client.rpc('list_fulfillment_packing_intents',{p_owner:q.client,p_order:q.order,p_after:q.after??null});
  const p=PackingIntentIndexSchema.safeParse(r.data);
  if(r.error||!p.success||p.data.owner_tenant_id!==q.client||p.data.order_id!==q.order||p.data.actor_user_id!==user.id||
   (q.after&&p.data.items.some(i=>i.id.toLowerCase()<=q.after!.toLowerCase())))return unavailable();
  return {view:{mode:'index' as const,reviewer:user.id,index:p.data}};
 }catch{return unavailable();}
}
