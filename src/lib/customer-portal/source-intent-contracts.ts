import {z} from 'zod';
import {BuyerSourceInputSchema,BuyerSourceContextSchema,BuyerSourceReviewSchema,BuyerSourceResultSchema} from './account-source-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
const id=z.uuid().refine(v=>v===v.toLowerCase()),stamp=z.iso.datetime({precision:6});
const reason=z.string().min(1).max(120).refine(v=>v.trim()===v&&!/[\x00-\x1f\x7f\u2028\u2029]/.test(v));
const terminal=z.union([
 z.strictObject({status:z.literal('saved'),audit_id:id,source_event_id:id,reason:z.null(),result:BuyerSourceResultSchema,created_at:stamp}),
 z.strictObject({status:z.literal('abandoned'),audit_id:id,source_event_id:z.null(),reason,result:z.null(),created_at:stamp}),
]);
export const BuyerSourceIntentSchema=z.strictObject({id,owner_tenant_id:id,account_id:id,actor_user_id:id,request_id:id,audit_id:id,input:BuyerSourceInputSchema,
 context:BuyerSourceContextSchema,review:BuyerSourceReviewSchema,created_at:stamp,terminal:terminal.nullable(),
}).refine(v=>{
 if(v.owner_tenant_id!==v.context.owner_tenant_id||v.actor_user_id!==v.context.reviewing_actor_id||v.account_id!==v.input.account_id||v.account_id!==v.context.account.id||
  v.input.fulfillment_location_id!==v.context.target_source.id||v.context.account.fulfillment_location_id===v.input.fulfillment_location_id||v.context.account.commercial_version===2147483647)return false;
 const t=v.terminal;if(!t)return true;if(t.created_at<v.created_at)return false;if(t.status==='abandoned')return true;
 const r=t.result;return !r.replayed&&r.owner_tenant_id===v.owner_tenant_id&&r.account_id===v.account_id&&r.actor_user_id===v.actor_user_id&&r.request_id===v.request_id&&t.audit_id===r.audit_id&&
  t.source_event_id===r.source_event_id&&t.created_at===r.recorded_at&&equalEvidence(v.input,r.input)&&equalEvidence(v.context,r.context)&&equalEvidence(v.review,r.review);
});
export const BuyerSourceIntentLookupSchema=z.strictObject({owner_tenant_id:id,account_id:id,actor_user_id:id,request_id:id,read_only:z.literal(true),intent:BuyerSourceIntentSchema.nullable()})
 .refine(v=>!v.intent||(v.owner_tenant_id===v.intent.owner_tenant_id&&v.account_id===v.intent.account_id&&v.actor_user_id===v.intent.actor_user_id&&v.request_id===v.intent.request_id));
export const BuyerSourceIntentListSchema=z.strictObject({owner_tenant_id:id,account_id:id,actor_user_id:id,read_only:z.literal(true),items:z.array(z.strictObject({id,request_id:id,name:z.string().min(2).max(120),
 status:z.enum(['prepared','saved','abandoned']),created_at:stamp})).max(50),next_cursor:id.nullable(),
}).refine(v=>v.items.every((x,n)=>n===0||x.id>v.items[n-1].id)&&new Set(v.items.map(x=>x.request_id)).size===v.items.length&&(!v.next_cursor||(v.items.length===50&&v.next_cursor===v.items.at(-1)?.id)));
export type BuyerSourceIntent=z.infer<typeof BuyerSourceIntentSchema>;
export type BuyerSourceIntentLookup=z.infer<typeof BuyerSourceIntentLookupSchema>;
export type SourceIntentState={lookup?:BuyerSourceIntentLookup;error?:string;uncertain?:boolean;stale?:boolean};
export function retainSourceIntentUncertainty(previous:SourceIntentState,next:SourceIntentState):SourceIntentState{
 if(next.lookup)return next;if(previous?.uncertain)return{uncertain:true,error:'The original source draft outcome remains unverified. Keep its exact account, review and request key; use original recovery, not a replacement change.'};return next;
}
export function sourceIntentUrl(owner:string,account?:string,{request,after,location}:{request?:string;after?:string;location?:string}={}){
 const q=new URLSearchParams({client:owner});if(account)q.set('account',account);if(request)q.set('request',request);else if(after)q.set('after',after);else if(location)q.set('location',location);return'/fulfillment/buyers/source?'+q;
}
export function parseSourceIntentQuery(q:Record<string,unknown>){
 if(!q.client||Object.keys(q).some(k=>!['client','account','request','after','location'].includes(k))||Object.values(q).some(v=>typeof v!=='string'||!id.safeParse(v).success)||
  ['request','after','location'].filter(k=>q[k]).length>1||(!q.account&&['request','after','location'].some(k=>q[k])))return null;
 return q as{client:string;account?:string;request?:string;after?:string;location?:string};
}
export function parseSourceAbandonForm(form:FormData){
 const names=['ownerTenantId','accountId','requestId','reason','reviewed'];if(!(form instanceof FormData)||[...form.keys()].some(k=>!names.includes(k)&&!k.startsWith('$ACTION_'))||names.some(k=>form.getAll(k).length!==1)||form.get('reviewed')!=='yes')return null;
 const p=z.strictObject({owner:id,account:id,request:id,reason}).safeParse({owner:form.get('ownerTenantId'),account:form.get('accountId'),request:form.get('requestId'),reason:form.get('reason')});return p.success?p.data:null;
}
export function buyerSourceIntentForm(intent:Pick<BuyerSourceIntent,'owner_tenant_id'|'request_id'|'input'|'context'|'review'>){
 const f=new FormData();for(const[k,v]of Object.entries({ownerTenantId:intent.owner_tenant_id,requestId:intent.request_id,input:JSON.stringify(intent.input),context:JSON.stringify(intent.context),
  reference:intent.review.reference,accountChecked:'yes',sourceChecked:'yes',existingOrdersChecked:'yes',reviewed:'yes'}))f.set(k,v);return f;
}
export function reviewBuyerSourceEntry(form:FormData,context:z.infer<typeof BuyerSourceContextSchema>){
 const names=['reference','accountChecked','sourceChecked','existingOrdersChecked'];
 if(!(form instanceof FormData)||[...form.keys()].some(k=>!names.includes(k))||names.some(k=>form.getAll(k).length!==1||typeof form.get(k)!=='string')||
  names.slice(1).some(k=>form.get(k)!=='yes')||context.account.fulfillment_location_id===context.target_source.id||context.account.commercial_version===2147483647)return null;
 const review=BuyerSourceReviewSchema.safeParse({reference:form.get('reference'),account_checked:true,source_checked:true,existing_orders_checked:true});
 if(!review.success)return null;return{input:{account_id:context.account.id,fulfillment_location_id:context.target_source.id},context,review:review.data};
}
