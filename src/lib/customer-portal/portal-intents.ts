import 'server-only';
import {z} from 'zod';
import {getCustomerApprovalSession} from './access-approval';
import {BuyerPortalIntentLookupSchema,BuyerPortalIntentListSchema} from './portal-intent-contracts';
export async function readBuyerPortalIntent(owner:string,request:string){
 if(![owner,request].every(v=>z.uuid().safeParse(v).success))throw Error('Original portal draft is unavailable.');
 try{const{client,user}=await getCustomerApprovalSession(),r=await client.rpc('read_fulfillment_buyer_portal_settings_intent',{p_owner:owner,p_request:request});const p=BuyerPortalIntentLookupSchema.safeParse(r.data);
  if(r.error||!p.success||p.data.owner_tenant_id!==owner||p.data.actor_user_id!==user.id||p.data.request_id!==request)throw Error('Invalid draft');return p.data;
 }catch{throw Error('Original portal draft is unavailable.');}
}
export async function listBuyerPortalIntents(owner:string,after?:string){
 if(!z.uuid().safeParse(owner).success||(after&&!z.uuid().safeParse(after).success))throw Error('Portal draft discovery is unavailable.');
 try{const{client,user}=await getCustomerApprovalSession(),r=await client.rpc('list_fulfillment_buyer_portal_settings_intents',{p_owner:owner,p_after:after??null});const p=BuyerPortalIntentListSchema.safeParse(r.data);
  if(r.error||!p.success||p.data.owner_tenant_id!==owner||p.data.actor_user_id!==user.id||(after&&p.data.items.some(x=>x.id<=after)))throw Error('Invalid discovery');return p.data;
 }catch{throw Error('Portal draft discovery is unavailable.');}
}
