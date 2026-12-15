import 'server-only';
import {z} from 'zod';
import {getCustomerPortalSession} from './data';
import {BuyerCatalogWithdrawalReviewSchema,BuyerCatalogWithdrawalEventSchema,BuyerCatalogOfferingIndexSchema} from './catalog-withdrawal-contracts';
export async function listBuyerCatalogOfferings(owner:string,after?:string) {
 if(!z.uuid().safeParse(owner).success||(after!==undefined&&!z.uuid().safeParse(after).success))throw new Error('Catalog offering discovery is unavailable.');
 try {
  const {client}=await getCustomerPortalSession(),response=await client.rpc('list_fulfillment_buyer_catalog_offerings',{p_owner:owner,p_after:after??null});
  const parsed=BuyerCatalogOfferingIndexSchema.safeParse(response.data);
  if(response.error||!parsed.success||parsed.data.owner_tenant_id!==owner||
   (after!==undefined&&parsed.data.items.some(item=>item.catalog_id.toLowerCase()<=after.toLowerCase())))throw Error('Invalid discovery');
  return parsed.data;
 }catch{throw new Error('Catalog offering discovery is unavailable.');}
}
export async function readBuyerCatalogWithdrawalReview(owner:string,account:string,variant:string,batch:string) {
 if(![owner,account,variant,batch].every(v=>z.uuid().safeParse(v).success))throw new Error('Catalog withdrawal review is unavailable.');
 try {
  const {client}=await getCustomerPortalSession(),response=await client.rpc('read_fulfillment_buyer_catalog_withdrawal_review',{p_owner:owner,p_account:account,p_variant:variant,p_batch:batch});
  const parsed=BuyerCatalogWithdrawalReviewSchema.safeParse(response.data);
  if(response.error||!parsed.success||parsed.data.owner_tenant_id!==owner||parsed.data.account.id!==account||parsed.data.pack.variant_id!==variant||parsed.data.lot.batch_id!==batch)throw Error('Invalid review');
  return parsed.data;
 }catch{throw new Error('Catalog withdrawal review is unavailable.');}
}
export async function readBuyerCatalogWithdrawalEvent(owner:string,event:string) {
 if(![owner,event].every(v=>z.uuid().safeParse(v).success))throw new Error('Saved catalog withdrawal evidence is unavailable.');
 try {
  const {client}=await getCustomerPortalSession(),response=await client.rpc('read_fulfillment_buyer_catalog_withdrawal_event',{p_owner:owner,p_event:event});
  const parsed=BuyerCatalogWithdrawalEventSchema.safeParse(response.data);
  if(response.error||!parsed.success||parsed.data.owner_tenant_id!==owner||parsed.data.id!==event)throw Error('Invalid evidence');return parsed.data;
 }catch{throw new Error('Saved catalog withdrawal evidence is unavailable.');}
}
