import 'server-only';
import {z} from 'zod';
import {getFulfillmentSession} from '@/lib/fulfillment-operations/data';
import {PackingSnapshotSchema} from './packing-snapshot';
const scope=z.strictObject({ownerTenantId:z.uuid(),custodianProviderId:z.uuid().nullable(),locationId:z.uuid(),orderId:z.uuid()});
export async function readPackingSnapshot(input:unknown) {
 const parsed=scope.safeParse(input);if(!parsed.success)return {error:'invalid' as const};const s=parsed.data;
 try {
  const {client}=await getFulfillmentSession();
  const result=await client.rpc('read_fulfillment_packing_snapshot',{p_owner:s.ownerTenantId,p_custodian:s.custodianProviderId,p_location:s.locationId,p_order:s.orderId});
  if(result.error)return {error:result.error.code==='42501'?'denied' as const:result.error.code==='40001'?'stale' as const:
    ['PGRST202','42883'].includes(result.error.code)?'missing' as const:'unavailable' as const};
  const data=PackingSnapshotSchema.safeParse(result.data);
  if(!data.success||data.data.owner_tenant_id!==s.ownerTenantId||data.data.custodian_provider_id!==s.custodianProviderId||
    data.data.location_id!==s.locationId||data.data.order_id!==s.orderId)return {error:'unavailable' as const};
  return {snapshot:data.data};
 }catch{return {error:'unavailable' as const};}
}
