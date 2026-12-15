import 'server-only';
import {z} from 'zod';
import {getCustomerPortalSession} from './data';
import {BuyerCatalogRecoveryCursorSchema,BuyerCatalogRecoveryIndexSchema,BuyerCatalogRecoveredRequestSchema,catalogRecoveryBefore,type BuyerCatalogRecoveryCursor} from './catalog-recovery-contracts';
const unavailable='Saved catalog request recovery is unavailable.';
export async function listBuyerCatalogRequests(owner:string,before?:BuyerCatalogRecoveryCursor) {
 if(!z.uuid().safeParse(owner).success||(before!==undefined&&!BuyerCatalogRecoveryCursorSchema.safeParse(before).success))throw new Error(unavailable);
 try {
  const {client,user}=await getCustomerPortalSession(),response=await client.rpc('list_fulfillment_buyer_catalog_requests',
   {p_owner:owner,p_before_at:before?.recorded_at??null,p_before_id:before?.event_id??null});
  const parsed=BuyerCatalogRecoveryIndexSchema.safeParse(response.data);
  if(response.error||!parsed.success||parsed.data.owner_tenant_id!==owner||parsed.data.actor_user_id!==user.id||
   (before&&parsed.data.items.some(item=>!catalogRecoveryBefore(item,before))))throw Error('Invalid discovery');
  return parsed.data;
 }catch{throw new Error(unavailable);}
}
export async function readBuyerCatalogRequest(owner:string,request:string) {
 if(![owner,request].every(value=>z.uuid().safeParse(value).success))throw new Error(unavailable);
 try {
  const {client,user}=await getCustomerPortalSession(),response=await client.rpc('read_fulfillment_buyer_catalog_request',{p_owner:owner,p_request:request});
  const parsed=BuyerCatalogRecoveredRequestSchema.safeParse(response.data);
  if(response.error||!parsed.success||parsed.data.owner_tenant_id!==owner||parsed.data.actor_user_id!==user.id||parsed.data.request_id!==request)throw Error('Invalid evidence');
  return parsed.data;
 }catch{throw new Error(unavailable);}
}
