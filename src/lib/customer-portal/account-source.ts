import 'server-only';
import {z} from 'zod';
import {getCustomerApprovalSession} from './access-approval';
import {BuyerSourceContextSchema,BuyerSourceLookupSchema} from './account-source-contracts';
export async function readBuyerSourceContext(owner:string,account:string,location:string){
 if(![owner,account,location].every(v=>z.uuid().safeParse(v).success))throw Error('Buyer source review is unavailable.');
 try{const{client,user}=await getCustomerApprovalSession(),r=await client.rpc('read_fulfillment_buyer_account_source_context',{p_owner:owner,p_account:account,p_location:location});const p=BuyerSourceContextSchema.safeParse(r.data);
  if(r.error||!p.success||p.data.owner_tenant_id!==owner||p.data.reviewing_actor_id!==user.id||p.data.account.id!==account||p.data.target_source.id!==location)throw Error('Invalid review');return p.data;
 }catch{throw Error('Buyer source review is unavailable.');}
}
export async function readBuyerSourceChange(owner:string,account:string,request:string){
 if(![owner,account,request].every(v=>z.uuid().safeParse(v).success))throw Error('Original source-change evidence is unavailable.');
 try{const{client,user}=await getCustomerApprovalSession(),r=await client.rpc('read_fulfillment_buyer_account_source',{p_owner:owner,p_account:account,p_request:request});const p=BuyerSourceLookupSchema.safeParse(r.data);
  if(r.error||!p.success||p.data.owner_tenant_id!==owner||p.data.account_id!==account||p.data.actor_user_id!==user.id||p.data.request_id!==request)throw Error('Invalid evidence');return p.data;
 }catch{throw Error('Original source-change evidence is unavailable.');}
}
