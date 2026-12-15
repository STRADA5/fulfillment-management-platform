import 'server-only';
import {z} from 'zod';
import {getCustomerPortalSession} from './data';
import {CustomerOrderConfirmationReadSchema} from './order-confirmation-contracts';
export async function readCustomerOrderConfirmation(account:string,request:string) {
 if(![account,request].every(v=>z.uuid().safeParse(v).success))throw Error('Original order confirmation is unavailable.');
 try{
  const {client,user}=await getCustomerPortalSession(),response=await client.rpc('read_customer_order_confirmation',{p_account:account,p_request:request});
  const parsed=CustomerOrderConfirmationReadSchema.safeParse(response.data);
  if(response.error||!parsed.success||parsed.data.account_id.toLowerCase()!==account.toLowerCase()||parsed.data.request_id.toLowerCase()!==request.toLowerCase()||parsed.data.actor_user_id!==user.id)throw Error('Invalid proof');
  return parsed.data;
 }catch{throw Error('Original order confirmation is unavailable.');}
}
