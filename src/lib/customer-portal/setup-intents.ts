import 'server-only';
import {z} from 'zod';
import {getCustomerApprovalSession} from './access-approval';
import {BuyerSetupIntentLookupSchema,BuyerSetupIntentListSchema} from './setup-intent-contracts';
export async function readBuyerSetupIntent(owner:string,request:string){
 if(![owner,request].every(v=>z.uuid().safeParse(v).success))throw Error('Original setup draft is unavailable.');
 try{const{client,user}=await getCustomerApprovalSession(),r=await client.rpc('read_fulfillment_buyer_setup_intent',{p_owner:owner,p_request:request});const p=BuyerSetupIntentLookupSchema.safeParse(r.data);
  if(r.error||!p.success||p.data.owner_tenant_id!==owner||p.data.actor_user_id!==user.id||p.data.request_id!==request)throw Error('Invalid draft');return p.data;
 }catch{throw Error('Original setup draft is unavailable.');}
}
export async function listBuyerSetupIntents(owner:string,after?:string){
 if(!z.uuid().safeParse(owner).success||(after&&!z.uuid().safeParse(after).success))throw Error('Setup draft discovery is unavailable.');
 try{const{client,user}=await getCustomerApprovalSession(),r=await client.rpc('list_fulfillment_buyer_setup_intents',{p_owner:owner,p_after:after??null});const p=BuyerSetupIntentListSchema.safeParse(r.data);
  if(r.error||!p.success||p.data.owner_tenant_id!==owner||p.data.actor_user_id!==user.id||(after&&p.data.items.some(x=>x.id<=after)))throw Error('Invalid discovery');return p.data;
 }catch{throw Error('Setup draft discovery is unavailable.');}
}
