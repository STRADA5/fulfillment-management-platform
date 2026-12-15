import 'server-only';
import {z} from 'zod';
import {getCustomerPortalSession} from './data';
import {CustomerCancellationReadSchema} from './cancellation-contracts';
const unavailable=()=>Error('Original cancellation evidence is unavailable. Keep the original order and request reference.');
export async function readCustomerCancellation(account:string,order:string){
 if(![account,order].every(v=>z.uuid().safeParse(v).success))throw unavailable();
 try{const {client,user}=await getCustomerPortalSession(),response=await client.rpc('read_customer_order_cancellation',{p_account:account,p_order:order}),p=CustomerCancellationReadSchema.safeParse(response.data);
  if(response.error||!p.success||p.data.account_id.toLowerCase()!==account.toLowerCase()||p.data.order_id.toLowerCase()!==order.toLowerCase()||p.data.actor_user_id.toLowerCase()!==user.id.toLowerCase())throw unavailable();return p.data;
 }catch{throw unavailable();}
}
