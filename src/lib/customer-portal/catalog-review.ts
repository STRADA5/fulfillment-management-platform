import 'server-only';
import {z} from 'zod';
import {getCustomerPortalSession} from './data';
import {BuyerCatalogReviewSchema} from './catalog-review-contracts';

export class BuyerCatalogReviewUnavailable extends Error {
 constructor(public reason:'invalid'|'missing'|'denied'|'ineligible'|'pricing'|'busy'|'unavailable') {
  super('Buyer catalog review is unavailable.');
 }
}
// This read creates no request, catalog, stock reservation or success evidence.
export async function readBuyerCatalogReview(owner:string,account:string,variant:string,batch:string) {
 if(![owner,account,variant,batch].every(value=>z.uuid().safeParse(value).success))throw new BuyerCatalogReviewUnavailable('invalid');
 try {
  const {client}=await getCustomerPortalSession();
  const response=await client.rpc('read_fulfillment_buyer_catalog_review',{p_owner:owner,p_account:account,p_variant:variant,p_batch:batch});
  if(response.error){const {code,message}=response.error;throw new BuyerCatalogReviewUnavailable(code==='42501'?'denied':
   ['PGRST202','42883'].includes(code)?'missing':code==='40001'?'busy':code==='23514'?
   ['pos_pricing_setup_required','fulfillment_catalog_review_pack_price_required'].includes(message)?'pricing':'ineligible':'unavailable');}
  const parsed=BuyerCatalogReviewSchema.safeParse(response.data);
  if(!parsed.success||parsed.data.owner_tenant_id!==owner||parsed.data.account.id!==account||
   parsed.data.pack.variant_id!==variant||parsed.data.lot.batch_id!==batch)throw new BuyerCatalogReviewUnavailable('unavailable');
  return parsed.data;
 }catch(error){if(error instanceof BuyerCatalogReviewUnavailable)throw error;throw new BuyerCatalogReviewUnavailable('unavailable');}
}
