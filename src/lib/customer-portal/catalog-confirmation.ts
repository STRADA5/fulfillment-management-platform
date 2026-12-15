import 'server-only';
import {z} from 'zod';
import {getCustomerPortalSession} from './data';
import {BuyerCatalogConfirmationEventSchema} from './catalog-confirmation-contracts';
export async function readBuyerCatalogConfirmationEvent(owner:string,event:string) {
 if(![owner,event].every(value=>z.uuid().safeParse(value).success))throw new Error('Saved catalog evidence is unavailable.');
 try {
  const {client}=await getCustomerPortalSession(),response=await client.rpc('read_fulfillment_buyer_catalog_event',{p_owner:owner,p_event:event});
  const parsed=BuyerCatalogConfirmationEventSchema.safeParse(response.data);
  if(response.error||!parsed.success||parsed.data.id!==event||parsed.data.owner_tenant_id!==owner)throw new Error('Invalid saved evidence');
  return parsed.data;
 }catch{throw new Error('Saved catalog evidence is unavailable.');}
}
