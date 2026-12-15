import 'server-only';
import {z} from 'zod';
import {createSupabaseServerClient} from '@/lib/supabase/server';
import {SavedPackingEvidenceSchema,parsePackingEvidenceQuery} from './packing-evidence-contracts';
export async function getPackingEvidenceSession(){
 const client=await createSupabaseServerClient(),{data,error}=await client.auth.getUser();
 if(error||!data.user||!z.uuid().safeParse(data.user.id).success)throw Error('Current warehouse identity is unavailable.');
 return {client,user:data.user};
}
export async function readSavedPackingEvidence(input:unknown){
 const q=parsePackingEvidenceQuery(input);if(!q)return {error:'invalid' as const};
 try{
  const {client}=await getPackingEvidenceSession();
  const response=await client.rpc('read_fulfillment_packing_order_source',{p_owner:q.client,p_order:q.order});
  const shape=z.strictObject({owner_tenant_id:z.uuid(),order_id:z.uuid(),location_id:z.uuid(),custodian_provider_id:z.uuid().nullable()}),source=shape.safeParse(response.data);
  if(response.error||!source.success||source.data.owner_tenant_id!==q.client||source.data.order_id!==q.order)return {error:'unavailable' as const};
  const s=source.data,read=await client.rpc('read_fulfillment_packing_confirmation',{p_owner:q.client,p_order:q.order,p_location:s.location_id,p_custodian:s.custodian_provider_id,p_event:q.event});
  const proof=SavedPackingEvidenceSchema.safeParse(read.data);
  if(read.error||!proof.success)return {error:'unavailable' as const};const e=proof.data,r=e.result;
  if(e.event_id!==q.event||e.request_id!==q.request||r.owner_tenant_id!==q.client||r.order_id!==q.order||r.location_id!==s.location_id||r.custodian_provider_id!==s.custodian_provider_id)return {error:'unavailable' as const};
  // Existing SQL checks current warehouse/source authority, not authorship. Keep
  // the real historical operator; another authorized reader does not become it.
  return {event:e};
 }catch{return {error:'unavailable' as const};}
}
