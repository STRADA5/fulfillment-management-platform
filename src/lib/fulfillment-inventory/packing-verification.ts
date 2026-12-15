import 'server-only';
import {z} from 'zod';
import {getFulfillmentSession} from '@/lib/fulfillment-operations/data';
import {PackingVerificationSchema} from './packing-confirmation';
export async function readPackingVerification(owner:string,order:string) {
 if(!z.uuid().safeParse(owner).success||!z.uuid().safeParse(order).success)return {error:'invalid' as const};
 try {
  const {client}=await getFulfillmentSession();
  const source=await client.rpc('read_fulfillment_packing_order_source',{p_owner:owner,p_order:order});
  const shape=z.strictObject({owner_tenant_id:z.uuid(),order_id:z.uuid(),location_id:z.uuid(),custodian_provider_id:z.uuid().nullable()});
  const s=shape.safeParse(source.data);if(source.error||!s.success||s.data.owner_tenant_id!==owner||s.data.order_id!==order)return {error:'unavailable' as const};
  const r=await client.rpc('read_fulfillment_packing_verification',{p_owner:owner,p_order:order,p_location:s.data.location_id,p_custodian:s.data.custodian_provider_id});
  const parsed=PackingVerificationSchema.safeParse(r.data);
  if(r.error||!parsed.success||parsed.data.owner_tenant_id!==owner||parsed.data.order_id!==order||parsed.data.location_id!==s.data.location_id||parsed.data.custodian_provider_id!==s.data.custodian_provider_id)return {error:'unavailable' as const};
  return {snapshot:parsed.data};
 }catch{return {error:'unavailable' as const};}
}
