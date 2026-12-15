'use server';
import {getFulfillmentSession} from '@/lib/fulfillment-operations/data';
import {parsePackingForm,type PackingState} from '@/lib/fulfillment-inventory/packing-confirmation';
import {readOriginalPackingRequest} from '@/lib/fulfillment-inventory/packing-request-recovery';
import {PackingRequestRecoverySchema} from '@/lib/fulfillment-inventory/packing-request-recovery-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
// Compatibility for already-loaded old tabs. No packing, registration, replay
// mutation, cache invalidation or replacement key is reachable from this export.
export async function confirmPackingAction(previous:unknown,form:unknown):Promise<PackingState> {
 const parsed=parsePackingForm(form),uncertain=previous!==null&&typeof previous==='object'&&(previous as {uncertain?:unknown}).uncertain===true;
 if(!parsed)return {error:'The legacy scanner is read-only. Keep the original request and recover its saved evidence; this response does not prove a failed scan.',...(uncertain?{uncertain:true}: {})};
 const {snapshot:s,line:l,data,request}=parsed;
 const unknown=():PackingState=>({uncertain:true,error:'Legacy packing outcome unverified. This entry cannot submit packing. Keep the original request and review; missing or unavailable evidence does not prove failure. Do not create a replacement scan.'});
 try{
  const {user}=await getFulfillmentSession();
  const result=await readOriginalPackingRequest({client:s.owner_tenant_id,order:s.order_id,request,reviewer:user.id});
  const proof=PackingRequestRecoverySchema.safeParse('lookup' in result?result.lookup:undefined);
  if(!proof.success||!proof.data.event)return unknown();const p=proof.data,e=proof.data.event,r=e.result;
  if(p.owner_tenant_id!==s.owner_tenant_id||p.order_id!==s.order_id||p.actor_user_id!==user.id||p.request_id!==request||
   !equalEvidence(e.input,data)||r.custodian_provider_id!==s.custodian_provider_id||r.location_id!==s.location_id||
   r.reservation_id!==l.reservation_id||r.order_item_id!==l.order_item_id||r.variant_id!==l.variant_id||r.batch_id!==l.batch_id||r.sku!==l.sku||r.units_per_pack!==l.units_per_pack||
   r.packed_packages_after!==l.packed_packages+1||r.remaining_packages_after!==l.remaining_packages-1||r.allocated_packages!==l.allocated_packages||
   r.lot_number!==l.lot_number||r.supplier_lot_number!==l.supplier_lot_number||r.expires_at!==l.expires_at)return unknown();
  // Compatibility shape for the old saved view: only genuine historical proof,
  // never a new successful packing operation or another inventory deduction.
  return {saved:{...r,replayed:true}};
 }catch{return unknown();}
}
