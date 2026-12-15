import 'server-only';
import {z} from 'zod';
import {getFulfillmentSession} from '@/lib/fulfillment-operations/data';
import {PackTierPriceEventSchema,PackTierPriceSnapshotSchema} from './pack-tier-price-contracts';
export class PackTierPriceUnavailable extends Error {
 constructor(public reason:'missing'|'denied'|'pricing'|'recorded'|'unavailable'){super('Pack tier price review is unavailable.');}
}
function failed(error:{code?:string;message?:string}) {
 return new PackTierPriceUnavailable(error.code==='42501'?'denied':['PGRST202','42883'].includes(error.code??'')?'missing':
  error.code==='23514'&&['pos_pricing_setup_required','fulfillment_pack_tier_mode_required'].includes(error.message??'')?'pricing':
  error.message==='fulfillment_pack_tier_initial_only'?'recorded':'unavailable');
}
export async function readPackTierPrice(owner:string,variant:string) {
 z.uuid().parse(owner);z.uuid().parse(variant);
 try{const {client}=await getFulfillmentSession(),response=await client.rpc('read_fulfillment_pack_tier_price_review',{p_owner:owner,p_variant:variant});
  if(response.error)throw failed(response.error);const parsed=PackTierPriceSnapshotSchema.safeParse(response.data);
  if(!parsed.success||parsed.data.owner_tenant_id!==owner||parsed.data.variant_id!==variant)throw new PackTierPriceUnavailable('unavailable');return parsed.data;
 }catch(error){if(error instanceof PackTierPriceUnavailable)throw error;throw new PackTierPriceUnavailable('unavailable');}
}
export async function readPackTierPriceEvent(owner:string,variant:string,event:string) {
 z.uuid().parse(owner);z.uuid().parse(variant);z.uuid().parse(event);
 try{const {client}=await getFulfillmentSession(),response=await client.rpc('read_fulfillment_pack_tier_price_event',{p_owner:owner,p_event:event});
  if(response.error)throw failed(response.error);const parsed=PackTierPriceEventSchema.safeParse(response.data);
  if(!parsed.success||parsed.data.owner_tenant_id!==owner||parsed.data.variant_id!==variant||parsed.data.id!==event)throw new PackTierPriceUnavailable('unavailable');return parsed.data;
 }catch(error){if(error instanceof PackTierPriceUnavailable)throw error;throw new PackTierPriceUnavailable('unavailable');}
}
