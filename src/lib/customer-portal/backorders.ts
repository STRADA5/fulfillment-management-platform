import 'server-only';
import {z} from 'zod';
import {getCustomerPortalSession} from './data';
import {BackorderWorkspace} from './backorder-contracts';
export async function backorderRpc(account:string,request:string|null,operation:'list'|'review'|'confirm'|'read',payload:unknown=null,actor?:string){
 z.uuid().parse(account);if(request)z.uuid().parse(request);
 const {client,user}=await getCustomerPortalSession();if(actor&&actor!==user.id)throw Error('Sign-in changed');
 const {data,error}=await client.rpc('supplier_backorder_checkout',{p_account:account,p_request:request,p_operation:operation,p_payload:payload});
 const result=BackorderWorkspace.safeParse(data);
 if(error||!result.success||result.data.account_id!==account||result.data.actor_id!==user.id||
  (result.data.review&&result.data.review.account_id!==account)||
  (result.data.document&&(result.data.document.request_id!==request||result.data.document.review.account_id!==account)))throw Error('Backorders unavailable');
 return result.data;
}
