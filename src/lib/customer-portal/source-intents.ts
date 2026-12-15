import 'server-only';
import {z} from 'zod';
import {getCustomerApprovalSession} from './access-approval';
import {BuyerSourceIntentLookupSchema,BuyerSourceIntentListSchema} from './source-intent-contracts';
export async function readBuyerSourceIntent(owner:string,account:string,request:string){
 if(![owner,account,request].every(v=>z.uuid().safeParse(v).success))throw Error('Original source draft is unavailable.');
 try{const{client,user}=await getCustomerApprovalSession(),r=await client.rpc('read_fulfillment_buyer_account_source_intent',{p_owner:owner,p_account:account,p_request:request});const p=BuyerSourceIntentLookupSchema.safeParse(r.data);
  if(r.error||!p.success||p.data.owner_tenant_id!==owner||p.data.account_id!==account||p.data.actor_user_id!==user.id||p.data.request_id!==request)throw Error('Invalid draft');return p.data;
 }catch{throw Error('Original source draft is unavailable.');}
}
export async function listBuyerSourceIntents(owner:string,account:string,after?:string){
 if(![owner,account,...(after?[after]:[])].every(v=>z.uuid().safeParse(v).success))throw Error('Source draft discovery is unavailable.');
 try{const{client,user}=await getCustomerApprovalSession(),r=await client.rpc('list_fulfillment_buyer_account_source_intents',{p_owner:owner,p_account:account,p_after:after??null});const p=BuyerSourceIntentListSchema.safeParse(r.data);
  if(r.error||!p.success||p.data.owner_tenant_id!==owner||p.data.account_id!==account||p.data.actor_user_id!==user.id||(after&&p.data.items.some(x=>x.id<=after)))throw Error('Invalid discovery');return p.data;
 }catch{throw Error('Source draft discovery is unavailable.');}
}
