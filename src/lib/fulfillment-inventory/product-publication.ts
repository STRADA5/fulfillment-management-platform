import 'server-only';
import {z} from 'zod';
import {getFulfillmentSession} from '@/lib/fulfillment-operations/data';
import {ProductPublicationSnapshotSchema} from './product-publication-contracts';
export class ProductPublicationUnavailable extends Error {
 constructor(public reason:'missing'|'denied'|'ineligible'|'pricing'|'unavailable'){super('Product catalog-readiness review is unavailable.');}
}
export async function readProductPublication(owner:string,product:string) {
 z.uuid().parse(owner);z.uuid().parse(product);
 try {
  const {client}=await getFulfillmentSession(),response=await client.rpc('read_fulfillment_product_publication',{p_owner:owner,p_product:product});
  if(response.error){const {code,message}=response.error;throw new ProductPublicationUnavailable(code==='42501'?'denied':['PGRST202','42883'].includes(code)?'missing':
    code==='23514'?['pos_pricing_setup_required','fulfillment_publication_pack_pricing_unsupported'].includes(message)?'pricing':'ineligible':'unavailable');}
  const parsed=ProductPublicationSnapshotSchema.safeParse(response.data);
  if(!parsed.success||parsed.data.owner_tenant_id!==owner||parsed.data.product_id!==product)throw new ProductPublicationUnavailable('unavailable');
  return parsed.data;
 }catch(error){if(error instanceof ProductPublicationUnavailable)throw error;throw new ProductPublicationUnavailable('unavailable');}
}
