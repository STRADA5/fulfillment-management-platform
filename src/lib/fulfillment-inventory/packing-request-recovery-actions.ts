'use server';
import {readOriginalPackingRequest} from './packing-request-recovery';
import {PackingRequestRecoverySchema,parsePackingRequestRecoveryForm,type PackingRequestRecoveryState} from './packing-request-recovery-contracts';
// Not wired to the legacy scanner yet. Recovery is evidence, not a new save.
export async function recoverOriginalPackingRequestAction(previous:unknown,form:unknown):Promise<PackingRequestRecoveryState>{
 const q=parsePackingRequestRecoveryForm(form),uncertain=previous!==null&&typeof previous==='object'&&(previous as {uncertain?:unknown}).uncertain===true;
 if(!q)return {error:'Use only the original business, order, request and reviewer.',...(uncertain?{uncertain:true}: {})};
 const unknown=():PackingRequestRecoveryState=>({uncertain:true,error:'Packing outcome unverified. Keep the original request and review. Missing or unavailable evidence does not prove failure; do not create a replacement scan.'});
 try{
  const r=await readOriginalPackingRequest(q),p=PackingRequestRecoverySchema.safeParse('lookup' in r?r.lookup:undefined);
  if(!p.success||p.data.owner_tenant_id!==q.client||p.data.order_id!==q.order||p.data.actor_user_id!==q.reviewer||p.data.request_id!==q.request||!p.data.event)return unknown();
  return {recovered:p.data.event};
 }catch{return unknown();}
}
