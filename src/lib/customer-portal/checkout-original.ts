import 'server-only';
import {getCustomerPortalSession} from './data';
import {CustomerOrderIntentReadSchema} from './order-intent-contracts';
import {CheckoutOriginalScopeSchema,resolveCheckoutOriginal} from './checkout-original-contracts';
const unavailable=()=>Error('Original checkout request is unavailable. Keep its original account and reference; no alternate checkout was selected.');
export async function readCheckoutOriginal(value:unknown){
 const p=CheckoutOriginalScopeSchema.safeParse(value);if(!p.success)throw unavailable();
 try{
  const {client,user}=await getCustomerPortalSession();if(user.id.toLowerCase()!==p.data.actor_user_id)throw unavailable();
  const args={p_account:p.data.account_id,p_request:p.data.request_id};
  const canonical=await client.rpc('read_customer_order_intent',args),c=CustomerOrderIntentReadSchema.safeParse(canonical.data);
  if(canonical.error||!c.success||c.data.actor_user_id.toLowerCase()!==p.data.actor_user_id||c.data.account_id.toLowerCase()!==p.data.account_id||c.data.request_id.toLowerCase()!==p.data.request_id)throw unavailable();
  const mixed=await client.rpc('read_mixed_kit_order_request',args);if(mixed.error)throw unavailable();
  const read=resolveCheckoutOriginal(c.data,mixed.data,p.data);if(!read)throw unavailable();return read;
 }catch{throw unavailable();}
}
