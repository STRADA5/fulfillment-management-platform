import 'server-only';
import {z} from 'zod';
import {getCustomerApprovalSession} from './access-approval';
import {BuyerPortalSettingsContextSchema,BuyerPortalSettingsLookupSchema} from './portal-settings-contracts';
export async function readBuyerPortalSettingsContext(owner:string){
 if(!z.uuid().safeParse(owner).success)throw Error('Portal settings review is unavailable.');
 try{const{client,user}=await getCustomerApprovalSession(),r=await client.rpc('read_fulfillment_buyer_portal_settings_context',{p_owner:owner});
  const p=BuyerPortalSettingsContextSchema.safeParse(r.data);if(r.error||!p.success||p.data.owner_tenant_id!==owner||p.data.reviewing_actor_id!==user.id)throw Error('Invalid context');return p.data;
 }catch{throw Error('Portal settings review is unavailable.');}
}
export async function readBuyerPortalSettings(owner:string,request:string){
 if(![owner,request].every(v=>z.uuid().safeParse(v).success))throw Error('Original portal settings evidence is unavailable.');
 try{const{client,user}=await getCustomerApprovalSession(),r=await client.rpc('read_fulfillment_buyer_portal_settings',{p_owner:owner,p_request:request});
  const p=BuyerPortalSettingsLookupSchema.safeParse(r.data);if(r.error||!p.success||p.data.owner_tenant_id!==owner||p.data.actor_user_id!==user.id||p.data.request_id!==request)throw Error('Invalid evidence');return p.data;
 }catch{throw Error('Original portal settings evidence is unavailable.');}
}
