import {z} from 'zod';
import {BuyerPortalSettingsInputSchema,BuyerPortalSettingsContextSchema,BuyerPortalSettingsReviewSchema,BuyerPortalSettingsResultSchema} from './portal-settings-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
const id=z.uuid(),stamp=z.iso.datetime({precision:6});
const reason=z.string().min(1).max(120).refine(v=>v.trim()===v&&!/[\x00-\x1f\x7f\u2028\u2029]/.test(v));
const terminal=z.union([
 z.strictObject({status:z.literal('saved'),audit_id:id,settings_event_id:id,reason:z.null(),result:BuyerPortalSettingsResultSchema,created_at:stamp}),
 z.strictObject({status:z.literal('abandoned'),audit_id:id,settings_event_id:z.null(),reason,result:z.null(),created_at:stamp}),
]);
export const BuyerPortalIntentSchema=z.strictObject({id,owner_tenant_id:id,actor_user_id:id,request_id:id,audit_id:id,input:BuyerPortalSettingsInputSchema,
 context:BuyerPortalSettingsContextSchema,review:BuyerPortalSettingsReviewSchema,created_at:stamp,terminal:terminal.nullable(),
}).refine(v=>{
 if(v.owner_tenant_id!==v.context.owner_tenant_id||v.actor_user_id!==v.context.reviewing_actor_id||(v.input.enabled&&v.context.pricing===null))return false;
 const t=v.terminal;if(!t)return true;if(t.created_at<v.created_at)return false;if(t.status==='abandoned')return true;
 const r=t.result;return !r.replayed&&r.owner_tenant_id===v.owner_tenant_id&&r.actor_user_id===v.actor_user_id&&r.request_id===v.request_id&&t.audit_id===r.audit_id&&
  t.settings_event_id===r.settings_event_id&&t.created_at===r.recorded_at&&equalEvidence(v.input,r.input)&&equalEvidence(v.context,r.context)&&equalEvidence(v.review,r.review);
});
export const BuyerPortalIntentLookupSchema=z.strictObject({owner_tenant_id:id,actor_user_id:id,request_id:id,read_only:z.literal(true),intent:BuyerPortalIntentSchema.nullable()})
 .refine(v=>!v.intent||(v.owner_tenant_id===v.intent.owner_tenant_id&&v.actor_user_id===v.intent.actor_user_id&&v.request_id===v.intent.request_id));
export const BuyerPortalIntentListSchema=z.strictObject({owner_tenant_id:id,actor_user_id:id,read_only:z.literal(true),items:z.array(z.strictObject({id,request_id:id,name:z.string().min(2).max(120),
 status:z.enum(['prepared','saved','abandoned']),created_at:stamp})).max(50),next_cursor:id.nullable(),
}).refine(v=>v.items.every((x,n)=>n===0||x.id>v.items[n-1].id)&&new Set(v.items.map(x=>x.request_id)).size===v.items.length&&(!v.next_cursor||(v.items.length===50&&v.next_cursor===v.items.at(-1)?.id)));
export type BuyerPortalIntent=z.infer<typeof BuyerPortalIntentSchema>;
export type BuyerPortalIntentLookup=z.infer<typeof BuyerPortalIntentLookupSchema>;
export type PortalIntentState={lookup?:BuyerPortalIntentLookup;error?:string;uncertain?:boolean;stale?:boolean};
export function retainPortalIntentUncertainty(previous:PortalIntentState,next:PortalIntentState):PortalIntentState{
 if(next.lookup)return next;if(previous?.uncertain)return{uncertain:true,error:'The original portal draft outcome remains unverified. Keep its exact review and request key; use original recovery, not a replacement change.'};return next;
}
export function portalIntentUrl(owner:string,{request,after,review}:{request?:string;after?:string;review?:'new'}={}){
 const q=new URLSearchParams({client:owner});if(request)q.set('request',request);else if(after)q.set('after',after);else if(review)q.set('review',review);return'/fulfillment/buyers/portal?'+q;
}
export function parsePortalIntentQuery(q:Record<string,unknown>){
 if(!q.client||Object.keys(q).some(k=>!['client','request','after','review'].includes(k))||Object.entries(q).some(([k,v])=>typeof v!=='string'||(k==='review'?v!=='new':!id.safeParse(v).success))||
  ['request','after','review'].filter(k=>q[k]).length>1)return null;
 return q as{client:string;request?:string;after?:string;review?:'new'};
}
export function parsePortalAbandonForm(form:FormData){
 const names=['ownerTenantId','requestId','reason','reviewed'];if(!(form instanceof FormData)||[...form.keys()].some(k=>!names.includes(k)&&!k.startsWith('$ACTION_'))||names.some(k=>form.getAll(k).length!==1)||form.get('reviewed')!=='yes')return null;
 const p=z.strictObject({owner:id,request:id,reason}).safeParse({owner:form.get('ownerTenantId'),request:form.get('requestId'),reason:form.get('reason')});return p.success?p.data:null;
}
export function buyerPortalIntentForm(intent:Pick<BuyerPortalIntent,'owner_tenant_id'|'request_id'|'input'|'context'|'review'>){
 const f=new FormData();for(const[k,v]of Object.entries({ownerTenantId:intent.owner_tenant_id,requestId:intent.request_id,input:JSON.stringify(intent.input),context:JSON.stringify(intent.context),
  reference:intent.review.reference,identityChecked:'yes',availabilityChecked:'yes',reviewed:'yes'}))f.set(k,v);return f;
}
export function reviewBuyerPortalEntry(form:FormData,context:z.infer<typeof BuyerPortalSettingsContextSchema>){
 const names=['slug','name','enabled','reference','identityChecked','availabilityChecked'];
 if(!(form instanceof FormData)||[...form.keys()].some(k=>!names.includes(k))||names.some(k=>form.getAll(k).length!==1||typeof form.get(k)!=='string')||
  ['identityChecked','availabilityChecked'].some(k=>form.get(k)!=='yes')||!['true','false'].includes(form.get('enabled') as string))return null;
 const i=BuyerPortalSettingsInputSchema.safeParse({slug:form.get('slug'),name:form.get('name'),enabled:form.get('enabled')==='true'}),
  r=BuyerPortalSettingsReviewSchema.safeParse({reference:form.get('reference'),identity_checked:true,availability_checked:true});
 if(!i.success||!r.success||(i.data.enabled&&context.pricing===null)||equalEvidence(context.portal,{tenant_id:context.owner_tenant_id,...i.data}))return null;
 return{input:i.data,context,review:r.data};
}
