import 'server-only';
import {z} from 'zod';
import {getCustomerApprovalSession} from './access-approval';
import {BuyerSetupContextSchema,BuyerSetupLookupSchema} from './account-setup-contracts';
export async function readBuyerSetupContext(owner:string,location:string){
 if(![owner,location].every(v=>z.uuid().safeParse(v).success))throw Error('Buyer setup review is unavailable.');
 try{const{client,user}=await getCustomerApprovalSession(),r=await client.rpc('read_fulfillment_buyer_account_setup_context',{p_owner:owner,p_location:location});
  const p=BuyerSetupContextSchema.safeParse(r.data);if(r.error||!p.success||p.data.owner_tenant_id!==owner||p.data.source.id!==location||p.data.reviewing_actor_id!==user.id)throw Error('Invalid context');return p.data;
 }catch{throw Error('Buyer setup review is unavailable.');}
}
export async function readBuyerAccountSetup(owner:string,request:string){
 if(![owner,request].every(v=>z.uuid().safeParse(v).success))throw Error('Original buyer setup evidence is unavailable.');
 try{const{client,user}=await getCustomerApprovalSession(),r=await client.rpc('read_fulfillment_buyer_account_setup',{p_owner:owner,p_request:request});
  const p=BuyerSetupLookupSchema.safeParse(r.data);if(r.error||!p.success||p.data.owner_tenant_id!==owner||p.data.actor_user_id!==user.id||p.data.request_id!==request)throw Error('Invalid evidence');return p.data;
 }catch{throw Error('Original buyer setup evidence is unavailable.');}
}
