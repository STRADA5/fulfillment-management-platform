import {z} from 'zod';
import {BuyerSetupInputSchema,BuyerSetupContextSchema,BuyerSetupReviewSchema,BuyerSetupResultSchema} from './account-setup-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
import {parseBuyerAccountSetupForm} from './setup-input';
import {availableBuyerPricePlans} from './buyer-price-plans';
const id=z.uuid(),stamp=z.iso.datetime({precision:6}),reason=z.string().min(1).max(120).refine(v=>v.trim()===v&&!/[\x00-\x1f\x7f\u2028\u2029]/.test(v));
const terminal=z.union([
 z.strictObject({status:z.literal('saved'),audit_id:id,setup_event_id:id,reason:z.null(),result:BuyerSetupResultSchema,created_at:stamp}),
 z.strictObject({status:z.literal('abandoned'),audit_id:id,setup_event_id:z.null(),reason,result:z.null(),created_at:stamp}),
]);
export const BuyerSetupIntentSchema=z.strictObject({id,owner_tenant_id:id,actor_user_id:id,request_id:id,audit_id:id,
 input:BuyerSetupInputSchema,context:BuyerSetupContextSchema,review:BuyerSetupReviewSchema,created_at:stamp,terminal:terminal.nullable(),
}).refine(v=>{
 if(v.owner_tenant_id!==v.context.owner_tenant_id||v.actor_user_id!==v.context.reviewing_actor_id||v.input.fulfillment_location_id!==v.context.source.id||
  (v.context.pricing.mode==='standard')!==(v.input.pricing_tier==='standard'))return false;
 const t=v.terminal;if(!t)return true;if(t.created_at<v.created_at)return false;if(t.status==='abandoned')return true;
 const r=t.result;return !r.replayed&&r.owner_tenant_id===v.owner_tenant_id&&r.actor_user_id===v.actor_user_id&&r.request_id===v.request_id&&
  t.audit_id===r.audit_id&&t.setup_event_id===r.setup_event_id&&t.created_at===r.recorded_at&&equalEvidence(v.input,r.input)&&equalEvidence(v.context,r.context)&&equalEvidence(v.review,r.review);
});
export const BuyerSetupIntentLookupSchema=z.strictObject({owner_tenant_id:id,actor_user_id:id,request_id:id,read_only:z.literal(true),intent:BuyerSetupIntentSchema.nullable()})
 .refine(v=>!v.intent||(v.owner_tenant_id===v.intent.owner_tenant_id&&v.actor_user_id===v.intent.actor_user_id&&v.request_id===v.intent.request_id));
export const BuyerSetupIntentListSchema=z.strictObject({owner_tenant_id:id,actor_user_id:id,read_only:z.literal(true),
 items:z.array(z.strictObject({id,request_id:id,name:z.string().min(2).max(120),status:z.enum(['prepared','saved','abandoned']),created_at:stamp})).max(50),next_cursor:id.nullable(),
}).refine(v=>v.items.every((x,n)=>n===0||x.id>v.items[n-1].id)&&new Set(v.items.map(x=>x.request_id)).size===v.items.length&&
 (!v.next_cursor||(v.items.length===50&&v.next_cursor===v.items.at(-1)?.id)));
export type BuyerSetupIntent=z.infer<typeof BuyerSetupIntentSchema>;
export type SetupIntentLookup=z.infer<typeof BuyerSetupIntentLookupSchema>;
export type SetupIntentState={lookup?:SetupIntentLookup;error?:string;uncertain?:boolean;stale?:boolean};
export function retainSetupIntentUncertainty(previous:SetupIntentState,next:SetupIntentState):SetupIntentState{
 if(next.lookup)return next;if(previous?.uncertain)return{uncertain:true,error:'The original draft outcome remains unverified. Keep its input and request key; use original-request recovery, not a replacement draft.'};return next;
}
export function setupIntentUrl(owner:string,{location,request,after}:{location?:string;request?:string;after?:string}={}){
 const q=new URLSearchParams({client:owner});if(request)q.set('request',request);else if(location)q.set('location',location);else if(after)q.set('after',after);return '/fulfillment/buyers/setup?'+q;
}
export function parseSetupIntentQuery(q:Record<string,unknown>){
 if(Object.keys(q).some(k=>!['client','location','request','after'].includes(k))||Object.values(q).some(v=>typeof v!=='string'||!id.safeParse(v).success)||!q.client||
  ['location','request','after'].filter(k=>q[k]).length>1)return null;
 return q as{client:string;location?:string;request?:string;after?:string};
}
export function parseSetupAbandonForm(form:FormData){
 const names=['ownerTenantId','requestId','reason','reviewed'];if(!(form instanceof FormData)||[...form.keys()].some(k=>!names.includes(k)&&!k.startsWith('$ACTION_'))||names.some(k=>form.getAll(k).length!==1)||form.get('reviewed')!=='yes')return null;
 const p=z.strictObject({owner:id,request:id,reason}).safeParse({owner:form.get('ownerTenantId'),request:form.get('requestId'),reason:form.get('reason')});return p.success?p.data:null;
}
export function buyerSetupIntentForm(intent:Pick<BuyerSetupIntent,'owner_tenant_id'|'request_id'|'input'|'context'|'review'>){
 const f=new FormData();for(const[k,v]of Object.entries({ownerTenantId:intent.owner_tenant_id,requestId:intent.request_id,input:JSON.stringify(intent.input),context:JSON.stringify(intent.context),
  reference:intent.review.reference,addressChecked:'yes',termsChecked:'yes',sourceChecked:'yes',reviewed:'yes'}))f.set(k,v);return f;
}
export function reviewBuyerSetupEntry(form:FormData,context:z.infer<typeof BuyerSetupContextSchema>,request:string){
 const fields=['name','email','line1','line2','city','region','postalCode','shipping','taxPercent','pricingTier','reference','addressChecked','termsChecked','sourceChecked'];
 if(!(form instanceof FormData)||[...form.keys()].some(k=>!fields.includes(k))||fields.some(k=>form.getAll(k).length!==1||typeof form.get(k)!=='string')||
  ['addressChecked','termsChecked','sourceChecked'].some(k=>form.get(k)!=='yes'))return null;
 const legacy=new FormData();for(const k of fields.slice(0,10))legacy.set(k,form.get(k) as string);
 legacy.set('tenantId',context.owner_tenant_id);legacy.set('locationId',context.source.id);legacy.set('requestId',request);
 const parsed=parseBuyerAccountSetupForm(legacy),attestation=BuyerSetupReviewSchema.safeParse({reference:form.get('reference'),address_checked:true,terms_checked:true,source_checked:true});
 if(!parsed||!attestation.success)return null;
 const input=BuyerSetupInputSchema.safeParse({name:parsed.name,email:parsed.email.toLowerCase(),line1:parsed.line1,line2:parsed.line2,city:parsed.city,region:parsed.region,postal_code:parsed.postalCode,
  shipping_cents:parsed.shipping,tax_basis_points:parsed.taxPercent,pricing_tier:parsed.pricingTier,fulfillment_location_id:context.source.id});
 if(!input.success||(context.pricing.mode==='standard')!==(input.data.pricing_tier==='standard')||!availableBuyerPricePlans(context).includes(input.data.pricing_tier as 'standard'|'retail'|'tier_2'|'top_tier'|'internal_cost'))return null;
 if(input.data.pricing_tier==='internal_cost'&&(!context.internal_purchase||context.internal_purchase.ordering_email.toLowerCase()!==input.data.email))return null;
 return{input:input.data,context,review:attestation.data};
}
