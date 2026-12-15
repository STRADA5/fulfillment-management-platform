import 'server-only';
import {z} from 'zod';
import {getCustomerPortalSession} from './data';
import {CustomerOrderIntentReadSchema,CustomerOrderIntentIndexSchema,CustomerOrderIntentCursorSchema,type CustomerOrderIntentCursor} from './order-intent-contracts';
const unavailable=()=>Error('Original checkout requests are unavailable. Keep the original reference; do not create a replacement on this basis.');
export async function readCustomerOrderIntent(account:string,request:string){
 if(!z.uuid().safeParse(account).success||!z.uuid().safeParse(request).success)throw unavailable();
 try{const {client,user}=await getCustomerPortalSession(),response=await client.rpc('read_customer_order_intent',{p_account:account,p_request:request}),p=CustomerOrderIntentReadSchema.safeParse(response.data);
  if(response.error||!p.success||p.data.account_id.toLowerCase()!==account.toLowerCase()||p.data.request_id.toLowerCase()!==request.toLowerCase()||p.data.actor_user_id!==user.id)throw unavailable();return p.data;
 }catch{throw unavailable();}
}
export async function listCustomerOrderIntents(account:string,before?:CustomerOrderIntentCursor){
 if(!z.uuid().safeParse(account).success||(before!==undefined&&!CustomerOrderIntentCursorSchema.safeParse(before).success))throw unavailable();
 try{const {client,user}=await getCustomerPortalSession(),response=await client.rpc('list_customer_order_intents',{p_account:account,p_before_at:before?.registered_at??null,p_before_request:before?.request_id??null}),p=CustomerOrderIntentIndexSchema.safeParse(response.data);
  if(response.error||!p.success||p.data.account_id.toLowerCase()!==account.toLowerCase()||p.data.actor_user_id!==user.id)throw unavailable();return p.data;
 }catch{throw unavailable();}
}
