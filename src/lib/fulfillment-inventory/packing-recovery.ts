import 'server-only';
import {getPackingEvidenceSession} from '@/lib/fulfillment-inventory/packing-evidence';
import {PackingRecoveryIndexSchema,parsePackingRecoveryQuery,packingRecoveryBefore} from './packing-recovery-contracts';
export async function readPackingRecovery(input:unknown){
 const q=parsePackingRecoveryQuery(input);if(!q)return {error:'invalid' as const};
 try{
  const {client,user}=await getPackingEvidenceSession(),response=await client.rpc('list_fulfillment_packing_confirmations',
   {p_owner:q.client,p_order:q.order,p_before_at:q.beforeAt??null,p_before_id:q.beforeId??null});
  const parsed=PackingRecoveryIndexSchema.safeParse(response.data);
  if(response.error||!parsed.success||parsed.data.owner_tenant_id!==q.client||parsed.data.order_id!==q.order||parsed.data.actor_user_id!==user.id||
   (q.beforeAt&&q.beforeId&&parsed.data.items.some(item=>!packingRecoveryBefore(item,{recorded_at:q.beforeAt!,event_id:q.beforeId!}))))return {error:'unavailable' as const};
  return {index:parsed.data};
 }catch{return {error:'unavailable' as const};}
}
