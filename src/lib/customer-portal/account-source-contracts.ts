import {z} from 'zod';
import {BuyerAccountPricePlan} from './buyer-price-plans';
import {BuyerSetupContextSchema} from './account-setup-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
const id=z.uuid().refine(v=>v===v.toLowerCase());
const clean=(min:number,max:number)=>z.string().min(min).max(max).refine(v=>v.trim()===v&&!/[\x00-\x1f\x7f\u2028\u2029]/.test(v));
const generation=z.string().refine(v=>/^(0|[1-9]\d{0,18})$/.test(v)&&BigInt(v)<=BigInt('9223372036854775807'));
const stamp=z.iso.datetime({precision:6}).refine(v=>Number.isFinite(Date.parse(v)));
export const BuyerSourceInputSchema=z.strictObject({account_id:id,fulfillment_location_id:id});
export const BuyerSourceAccountSchema=z.strictObject({id,tenant_id:id,customer_id:id,address_id:id,name:clean(2,120),active:z.boolean(),currency:z.string().regex(/^[A-Z]{3}$/),
 commercial_version:z.number().int().min(1).max(2147483647),shipping_cents:z.number().int().min(0).max(1000000),tax_basis_points:z.number().int().min(0).max(10000),
 pricing_tier:BuyerAccountPricePlan.nullable(),fulfillment_location_id:id.nullable()});
export const BuyerSourceContextSchema=z.strictObject({owner_tenant_id:id,reviewing_actor_id:id,owner:z.strictObject({name:clean(1,2000),version:generation}),
 account:BuyerSourceAccountSchema,account_version:generation,current_source:z.strictObject({id,name:clean(2,120),status:z.enum(['active','held','retired']),provider_id:id.nullable(),client_tenant_id:id.nullable(),version:generation}).nullable(),
 target_source:BuyerSetupContextSchema.shape.source,
}).refine(v=>{
 if(v.account.tenant_id!==v.owner_tenant_id||(v.current_source?.id??null)!==v.account.fulfillment_location_id)return false;
 if(v.current_source&&((v.current_source.provider_id===null)===(v.current_source.client_tenant_id===null)||v.current_source.client_tenant_id!==null&&v.current_source.client_tenant_id!==v.owner_tenant_id))return false;
 const s=v.target_source,g=s.versions;
 if(!s.provider_id)return s.operator_tenant_id===null&&s.relationship_id===null&&[g.provider,g.operator,g.provider_service,g.relationship,g.service].every(x=>x===null);
 return s.operator_tenant_id!==null&&g.provider!==null&&g.operator!==null&&g.provider_service!==null&&(s.operator_tenant_id===v.owner_tenant_id?
  s.relationship_id===null&&g.relationship===null&&g.service===null:s.relationship_id!==null&&g.relationship!==null&&g.service!==null);
});
export const BuyerSourceReviewSchema=z.strictObject({reference:clean(1,120),account_checked:z.literal(true),source_checked:z.literal(true),existing_orders_checked:z.literal(true)});
export const BuyerSourceResultSchema=z.strictObject({status:z.literal('buyer_account_source_saved'),owner_tenant_id:id,account_id:id,actor_user_id:id,request_id:id,source_event_id:id,audit_id:id,
 recorded_at:stamp,input:BuyerSourceInputSchema,context:BuyerSourceContextSchema,review:BuyerSourceReviewSchema,after_image:BuyerSourceAccountSchema,account_version_after:generation,
 historical:z.literal(true),membership_changed:z.literal(false),inventory_changed:z.literal(false),existing_orders_changed:z.literal(false),business_pricing_changed:z.literal(false),portal_changed:z.literal(false),payment_changed:z.literal(false),replayed:z.boolean(),
}).refine(v=>v.owner_tenant_id===v.context.owner_tenant_id&&v.actor_user_id===v.context.reviewing_actor_id&&v.account_id===v.input.account_id&&v.account_id===v.context.account.id&&
 v.input.fulfillment_location_id===v.context.target_source.id&&v.context.account.fulfillment_location_id!==v.input.fulfillment_location_id&&
 equalEvidence(v.after_image,{...v.context.account,fulfillment_location_id:v.input.fulfillment_location_id,commercial_version:v.context.account.commercial_version+1})&&
 generation.safeParse(v.context.account_version).success&&generation.safeParse(v.account_version_after).success&&BigInt(v.account_version_after)===BigInt(v.context.account_version)+BigInt(1));
export const BuyerSourceEventSchema=z.strictObject({id,owner_tenant_id:id,account_id:id,actor_user_id:id,request_id:id,audit_id:id,account_version_after:generation,input:BuyerSourceInputSchema,
 context:BuyerSourceContextSchema,review:BuyerSourceReviewSchema,after_image:BuyerSourceAccountSchema,result:BuyerSourceResultSchema,created_at:stamp,
}).refine(v=>v.id===v.result.source_event_id&&v.owner_tenant_id===v.result.owner_tenant_id&&v.account_id===v.result.account_id&&v.actor_user_id===v.result.actor_user_id&&v.request_id===v.result.request_id&&
 v.audit_id===v.result.audit_id&&v.account_version_after===v.result.account_version_after&&v.created_at===v.result.recorded_at&&!v.result.replayed&&
 equalEvidence(v.input,v.result.input)&&equalEvidence(v.context,v.result.context)&&equalEvidence(v.review,v.result.review)&&equalEvidence(v.after_image,v.result.after_image));
export const BuyerSourceLookupSchema=z.strictObject({owner_tenant_id:id,account_id:id,actor_user_id:id,request_id:id,read_only:z.literal(true),event:BuyerSourceEventSchema.nullable()})
 .refine(v=>!v.event||(v.owner_tenant_id===v.event.owner_tenant_id&&v.account_id===v.event.account_id&&v.actor_user_id===v.event.actor_user_id&&v.request_id===v.event.request_id));
export type BuyerSourceContext=z.infer<typeof BuyerSourceContextSchema>;
export type BuyerSourceResult=z.infer<typeof BuyerSourceResultSchema>;
export type BuyerSourceState={saved?:BuyerSourceResult;error?:string;uncertain?:boolean;stale?:boolean};
export function retainBuyerSourceUncertainty(previous:BuyerSourceState,next:BuyerSourceState):BuyerSourceState{
 if(next.saved)return next;if(previous?.uncertain)return{uncertain:true,error:'The original source-change outcome remains unverified. Keep its exact review and request key; inspect original evidence, not a replacement source change.'};return next;
}
export function parseReviewedBuyerSourceForm(form:FormData){
 if(!(form instanceof FormData))return null;const names=['ownerTenantId','requestId','input','context','reference','accountChecked','sourceChecked','existingOrdersChecked','reviewed'];
 if([...form.keys()].some(k=>!names.includes(k)&&!k.startsWith('$ACTION_'))||names.some(k=>form.getAll(k).length!==1||typeof form.get(k)!=='string')||
  ['accountChecked','sourceChecked','existingOrdersChecked','reviewed'].some(k=>form.get(k)!=='yes'))return null;
 const owner=id.safeParse(form.get('ownerTenantId')),request=id.safeParse(form.get('requestId')),rawInput=form.get('input') as string,rawContext=form.get('context') as string;
 if(!owner.success||!request.success||rawInput.length>1000||rawContext.length>12000)return null;let input:unknown,context:unknown;try{input=JSON.parse(rawInput);context=JSON.parse(rawContext);}catch{return null;}
 const i=BuyerSourceInputSchema.safeParse(input),c=BuyerSourceContextSchema.safeParse(context),r=BuyerSourceReviewSchema.safeParse({reference:form.get('reference'),account_checked:true,source_checked:true,existing_orders_checked:true});
 if(!i.success||!c.success||!r.success||c.data.owner_tenant_id!==owner.data||c.data.account.id!==i.data.account_id||c.data.target_source.id!==i.data.fulfillment_location_id||
  c.data.account.fulfillment_location_id===i.data.fulfillment_location_id||c.data.account.commercial_version===2147483647)return null;
 return{owner:owner.data,request:request.data,input:i.data,context:c.data,review:r.data};
}
