import {z} from 'zod';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
const id=z.uuid().refine(v=>v===v.toLowerCase());
const clean=(min:number,max:number)=>z.string().min(min).max(max).refine(v=>v.trim()===v&&!/[\x00-\x1f\x7f\u2028\u2029]/.test(v));
const generation=z.string().refine(v=>/^(0|[1-9]\d{0,18})$/.test(v)&&BigInt(v)<=BigInt('9223372036854775807'));
const stamp=z.iso.datetime({precision:6}).refine(v=>Number.isFinite(Date.parse(v)));
export const BuyerPortalSettingsInputSchema=z.strictObject({slug:clean(3,63).pipe(z.string().regex(/^[a-z0-9][a-z0-9-]{2,62}$/)),name:clean(2,120),enabled:z.boolean()});
const portal=BuyerPortalSettingsInputSchema.extend({tenant_id:id});
export const BuyerPortalSettingsContextSchema=z.strictObject({owner_tenant_id:id,reviewing_actor_id:id,
 owner:z.strictObject({name:clean(1,2000),version:generation}),portal:portal.nullable(),portal_version:generation,
 pricing:z.strictObject({mode:z.enum(['standard','organization_tier']),approved_by:id,reference:clean(1,2000),created_at:stamp}).nullable(),pricing_version:generation,
}).refine(v=>!v.portal||v.portal.tenant_id===v.owner_tenant_id);
export const BuyerPortalSettingsReviewSchema=z.strictObject({reference:clean(1,120),identity_checked:z.literal(true),availability_checked:z.literal(true)});
export const BuyerPortalSettingsResultSchema=z.strictObject({status:z.literal('buyer_portal_settings_saved'),owner_tenant_id:id,actor_user_id:id,request_id:id,settings_event_id:id,audit_id:id,
 recorded_at:stamp,input:BuyerPortalSettingsInputSchema,context:BuyerPortalSettingsContextSchema,review:BuyerPortalSettingsReviewSchema,after_image:portal,portal_version_after:generation,
 historical:z.literal(true),membership_changed:z.literal(false),accounts_changed:z.literal(false),inventory_changed:z.literal(false),business_pricing_changed:z.literal(false),payment_changed:z.literal(false),replayed:z.boolean(),
}).refine(v=>v.owner_tenant_id===v.context.owner_tenant_id&&v.actor_user_id===v.context.reviewing_actor_id&&
 equalEvidence(v.after_image,{...v.input,tenant_id:v.owner_tenant_id})&&generation.safeParse(v.portal_version_after).success&&generation.safeParse(v.context.portal_version).success&&
 BigInt(v.portal_version_after)===BigInt(v.context.portal_version)+BigInt(1)&&
 (!v.input.enabled||v.context.pricing!==null));
export const BuyerPortalSettingsEventSchema=z.strictObject({id,owner_tenant_id:id,actor_user_id:id,request_id:id,audit_id:id,portal_version_after:generation,
 input:BuyerPortalSettingsInputSchema,context:BuyerPortalSettingsContextSchema,review:BuyerPortalSettingsReviewSchema,after_image:portal,result:BuyerPortalSettingsResultSchema,created_at:stamp,
}).refine(v=>v.id===v.result.settings_event_id&&v.owner_tenant_id===v.result.owner_tenant_id&&v.actor_user_id===v.result.actor_user_id&&v.request_id===v.result.request_id&&
 v.audit_id===v.result.audit_id&&v.portal_version_after===v.result.portal_version_after&&v.created_at===v.result.recorded_at&&!v.result.replayed&&
 equalEvidence(v.input,v.result.input)&&equalEvidence(v.context,v.result.context)&&equalEvidence(v.review,v.result.review)&&equalEvidence(v.after_image,v.result.after_image));
export const BuyerPortalSettingsLookupSchema=z.strictObject({owner_tenant_id:id,actor_user_id:id,request_id:id,read_only:z.literal(true),event:BuyerPortalSettingsEventSchema.nullable()})
 .refine(v=>!v.event||(v.owner_tenant_id===v.event.owner_tenant_id&&v.actor_user_id===v.event.actor_user_id&&v.request_id===v.event.request_id));
export type BuyerPortalSettingsResult=z.infer<typeof BuyerPortalSettingsResultSchema>;
export type BuyerPortalSettingsContext=z.infer<typeof BuyerPortalSettingsContextSchema>;
export type BuyerPortalSettingsState={saved?:BuyerPortalSettingsResult;error?:string;uncertain?:boolean;stale?:boolean};
export function retainBuyerPortalSettingsUncertainty(previous:BuyerPortalSettingsState,next:BuyerPortalSettingsState):BuyerPortalSettingsState{
 if(next.saved)return next;if(previous?.uncertain)return{uncertain:true,error:'The original portal-settings outcome remains unverified. Keep its exact review and request key; use original saved evidence, not a replacement change.'};return next;
}
export function parseReviewedBuyerPortalSettingsForm(form:FormData){
 if(!(form instanceof FormData))return null;
 const fields=['ownerTenantId','requestId','input','context','reference','identityChecked','availabilityChecked','reviewed'];
 if([...form.keys()].some(k=>!fields.includes(k)&&!k.startsWith('$ACTION_'))||fields.some(k=>form.getAll(k).length!==1||typeof form.get(k)!=='string')||
  ['identityChecked','availabilityChecked','reviewed'].some(k=>form.get(k)!=='yes'))return null;
 const owner=id.safeParse(form.get('ownerTenantId')),request=id.safeParse(form.get('requestId'));
 const rawInput=form.get('input') as string,rawContext=form.get('context') as string;if(!owner.success||!request.success||rawInput.length>2000||rawContext.length>10000)return null;
 let input:unknown,context:unknown;try{input=JSON.parse(rawInput);context=JSON.parse(rawContext);}catch{return null;}
 const i=BuyerPortalSettingsInputSchema.safeParse(input),c=BuyerPortalSettingsContextSchema.safeParse(context),r=BuyerPortalSettingsReviewSchema.safeParse({reference:form.get('reference'),identity_checked:true,availability_checked:true});
 if(!i.success||!c.success||!r.success||c.data.owner_tenant_id!==owner.data||(i.data.enabled&&c.data.pricing===null))return null;
 return{owner:owner.data,request:request.data,input:i.data,context:c.data,review:r.data};
}
