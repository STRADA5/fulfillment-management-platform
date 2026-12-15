import {z} from 'zod';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
import {BuyerAccountPricePlan,NewBuyerPricePlan} from './buyer-price-plans';
const id=z.uuid().refine(v=>v===v.toLowerCase());
const clean=(min:number,max:number)=>z.string().min(min).max(max).refine(v=>v.trim()===v&&!/[\x00-\x1f\x7f\u2028\u2029]/.test(v));
const generation=z.string().refine(v=>/^(0|[1-9]\d{0,18})$/.test(v)&&BigInt(v)<=BigInt('9223372036854775807'));
const stamp=z.iso.datetime({precision:6}).refine(v=>Number.isFinite(Date.parse(v)));
export const BuyerSetupInputSchema=z.strictObject({name:clean(2,120),email:clean(3,254).pipe(z.email()).refine(v=>v===v.toLowerCase()),
 line1:clean(1,200),line2:clean(0,200),city:clean(1,100),region:z.string().regex(/^[A-Z]{2}$/),postal_code:clean(1,20),
 shipping_cents:z.number().int().min(0).max(1000000),tax_basis_points:z.number().int().min(0).max(10000),
 pricing_tier:z.enum(['standard',...BuyerAccountPricePlan.options]),fulfillment_location_id:id});
export const BuyerSetupContextSchema=z.strictObject({owner_tenant_id:id,reviewing_actor_id:id,
 owner:z.strictObject({name:clean(1,2000),version:generation}),
 pricing:z.strictObject({mode:z.enum(['standard','organization_tier']),approved_by:id,reference:clean(1,2000),created_at:stamp,version:generation,account_plans:z.array(NewBuyerPricePlan).min(1).max(4).optional()}),
 internal_purchase:z.strictObject({client_tenant_id:id,name:clean(2,120),ordering_email:z.email(),version:generation}).nullable().optional(),
 portal:z.strictObject({slug:clean(3,63),name:clean(2,120),enabled:z.boolean(),version:generation}),
 source:z.strictObject({id,name:clean(2,120),provider_id:id.nullable(),operator_tenant_id:id.nullable(),relationship_id:id.nullable(),
  versions:z.strictObject({location:generation,provider:generation.nullable(),operator:generation.nullable(),provider_service:generation.nullable(),relationship:generation.nullable(),service:generation.nullable()})}),
}).refine(v=>{
 const internal=v.pricing.account_plans?.includes('internal_cost')??false;
 return internal?!!v.internal_purchase&&v.internal_purchase.client_tenant_id!==v.owner_tenant_id&&v.internal_purchase.ordering_email===v.internal_purchase.ordering_email.toLowerCase():!v.internal_purchase;
}).refine(v=>{const s=v.source,g=s.versions;if(!s.provider_id)return s.operator_tenant_id===null&&s.relationship_id===null&&[g.provider,g.operator,g.provider_service,g.relationship,g.service].every(x=>x===null);
 return s.operator_tenant_id!==null&&g.provider!==null&&g.operator!==null&&g.provider_service!==null&&(s.operator_tenant_id===v.owner_tenant_id?
 s.relationship_id===null&&g.relationship===null&&g.service===null:s.relationship_id!==null&&g.relationship!==null&&g.service!==null);});
export const BuyerSetupReviewSchema=z.strictObject({reference:clean(1,120),address_checked:z.literal(true),terms_checked:z.literal(true),source_checked:z.literal(true)});
export type BuyerSetupContext=z.infer<typeof BuyerSetupContextSchema>;
const afterImage=z.strictObject({id,customer_id:id,address_id:id,name:clean(2,120),customer_email:z.email(),active:z.literal(true),currency:z.literal('USD'),commercial_version:z.literal(1),
 shipping_cents:z.number().int().min(0).max(1000000),tax_basis_points:z.number().int().min(0).max(10000),pricing_tier:BuyerAccountPricePlan.nullable(),fulfillment_location_id:id,
 address:z.strictObject({line1:clean(1,200),line2:clean(1,200).nullable(),city:clean(1,100),region:z.string().regex(/^[A-Z]{2}$/),postal_code:clean(1,20),country:z.literal('US')})});
export const BuyerSetupResultSchema=z.strictObject({status:z.literal('buyer_account_setup_saved'),owner_tenant_id:id,account_id:id,actor_user_id:id,request_id:id,setup_event_id:id,audit_id:id,
 recorded_at:stamp,input:BuyerSetupInputSchema,context:BuyerSetupContextSchema,review:BuyerSetupReviewSchema,after_image:afterImage,historical:z.literal(true),
 membership_changed:z.literal(false),inventory_changed:z.literal(false),business_pricing_changed:z.literal(false),portal_changed:z.literal(false),payment_changed:z.literal(false),replayed:z.boolean(),
}).refine(v=>{const i=v.input,a=v.after_image,c=v.context;return v.owner_tenant_id===c.owner_tenant_id&&v.actor_user_id===c.reviewing_actor_id&&v.account_id===a.id&&
 i.fulfillment_location_id===c.source.id&&a.fulfillment_location_id===i.fulfillment_location_id&&a.name===i.name&&a.customer_email===i.email&&a.shipping_cents===i.shipping_cents&&a.tax_basis_points===i.tax_basis_points&&
 a.pricing_tier===(i.pricing_tier==='standard'?null:i.pricing_tier)&&(c.pricing.mode==='standard'?i.pricing_tier==='standard':i.pricing_tier!=='standard')&&
 equalEvidence(a.address,{line1:i.line1,line2:i.line2||null,city:i.city,region:i.region,postal_code:i.postal_code,country:'US'})&&
 (i.pricing_tier!=='internal_cost'||(c.internal_purchase?.ordering_email===i.email&&c.pricing.account_plans?.includes('internal_cost')===true));});
export const BuyerSetupEventSchema=z.strictObject({id,owner_tenant_id:id,account_id:id,actor_user_id:id,request_id:id,audit_id:id,input:BuyerSetupInputSchema,context:BuyerSetupContextSchema,
 review:BuyerSetupReviewSchema,after_image:afterImage,result:BuyerSetupResultSchema,created_at:stamp}).refine(v=>v.id===v.result.setup_event_id&&v.owner_tenant_id===v.result.owner_tenant_id&&
 v.account_id===v.result.account_id&&v.actor_user_id===v.result.actor_user_id&&v.request_id===v.result.request_id&&v.audit_id===v.result.audit_id&&v.created_at===v.result.recorded_at&&
 !v.result.replayed&&equalEvidence(v.input,v.result.input)&&equalEvidence(v.context,v.result.context)&&equalEvidence(v.review,v.result.review)&&equalEvidence(v.after_image,v.result.after_image));
export const BuyerSetupLookupSchema=z.strictObject({owner_tenant_id:id,actor_user_id:id,request_id:id,read_only:z.literal(true),event:BuyerSetupEventSchema.nullable()})
 .refine(v=>!v.event||(v.owner_tenant_id===v.event.owner_tenant_id&&v.actor_user_id===v.event.actor_user_id&&v.request_id===v.event.request_id));
export type BuyerSetupResult=z.infer<typeof BuyerSetupResultSchema>;
export type BuyerSetupState={saved?:BuyerSetupResult;error?:string;uncertain?:boolean;stale?:boolean};
export function retainBuyerSetupUncertainty(previous:BuyerSetupState,next:BuyerSetupState):BuyerSetupState{
 if(next.saved)return next;if(previous?.uncertain)return{uncertain:true,error:'The original setup is still unverified. Keep its exact input, review and request key; inspect original saved evidence without creating a replacement account.'};return next;
}
export function parseReviewedBuyerSetupForm(form:FormData){
 if(!(form instanceof FormData))return null;
 const names=['ownerTenantId','requestId','input','context','reference','addressChecked','termsChecked','sourceChecked','reviewed'];
 if([...form.keys()].some(k=>!names.includes(k)&&!k.startsWith('$ACTION_'))||names.some(k=>form.getAll(k).length!==1))return null;
 const owner=id.safeParse(form.get('ownerTenantId')),request=id.safeParse(form.get('requestId'));
 if(!owner.success||!request.success||['addressChecked','termsChecked','sourceChecked','reviewed'].some(k=>form.get(k)!=='yes'))return null;
 let input:unknown,context:unknown;const rawInput=form.get('input'),rawContext=form.get('context');
 if(typeof rawInput!=='string'||rawInput.length>6000||typeof rawContext!=='string'||rawContext.length>12000)return null;
 try{input=JSON.parse(rawInput);context=JSON.parse(rawContext);}catch{return null;}
 const i=BuyerSetupInputSchema.safeParse(input),c=BuyerSetupContextSchema.safeParse(context),r=BuyerSetupReviewSchema.safeParse({reference:form.get('reference'),address_checked:true,terms_checked:true,source_checked:true});
 if(!i.success||!c.success||!r.success||c.data.owner_tenant_id!==owner.data||c.data.source.id!==i.data.fulfillment_location_id||
  (c.data.pricing.mode==='standard'?i.data.pricing_tier!=='standard':i.data.pricing_tier==='standard'))return null;
 return{owner:owner.data,request:request.data,input:i.data,context:c.data,review:r.data};
}
