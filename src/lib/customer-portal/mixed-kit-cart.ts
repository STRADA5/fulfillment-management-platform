import 'server-only';
import {z} from 'zod';
import {getCustomerPortalSession} from './data';
import {MixedKitCartDiscoverySchema} from './mixed-kit-cart-contracts';
const unavailable=()=>Error('Mixed-kit catalog discovery is unavailable. No checkout path was selected.');
export async function readMixedKitCartDiscovery(value:unknown){
 const input=z.strictObject({account_id:z.uuid(),after:z.uuid().nullable().optional()}).safeParse(value);if(!input.success)throw unavailable();
 try{
  const {client,user}=await getCustomerPortalSession();
  const response=await client.rpc('read_mixed_kit_cart',{p_account:input.data.account_id,p_after:input.data.after??null});
  const parsed=MixedKitCartDiscoverySchema.safeParse(response.data);
  if(response.error||!parsed.success||parsed.data.account_id.toLowerCase()!==input.data.account_id.toLowerCase()||
   parsed.data.actor_user_id.toLowerCase()!==user.id.toLowerCase()||parsed.data.after?.toLowerCase()!==(input.data.after??null)?.toLowerCase())throw unavailable();
  return parsed.data;
 }catch{throw unavailable();}
}
