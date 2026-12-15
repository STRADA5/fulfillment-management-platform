import {z} from 'zod';
import {BuyerAccountPricePlan} from './buyer-price-plans';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
const max=BigInt('9223372036854775807');
const versionOk=(v:string)=>/^(0|[1-9]\d{0,18})$/.test(v)&&BigInt(v)<=max;
const version=z.string().refine(versionOk);
const text=z.string().min(1).max(2000);
const stamp=z.iso.datetime({precision:6}).refine(v=>Number.isFinite(Date.parse(v)));
export const CustomerAccessReviewSchema=z.strictObject({
 owner_tenant_id:z.uuid(),access_request_id:z.uuid(),reviewing_actor_id:z.uuid(),applicant_user_id:z.uuid(),
 email:z.email().max(254),requested_name:text,status:z.literal('pending'),review_version:version.refine(v=>versionOk(v)&&BigInt(v)<max),member_active_before:z.literal(false).nullable(),
 portal:z.strictObject({slug:z.string().min(3).max(63),name:text,enabled:z.boolean()}),
 account:z.strictObject({id:z.uuid(),name:text,customer_id:z.uuid(),customer_email:z.string().max(254).nullable(),address_id:z.uuid(),active:z.literal(true),
  currency:z.string().min(1).max(3),commercial_version:z.number().int().min(1).max(2147483647),shipping_cents:z.number().int().min(0).max(2147483647),
  tax_basis_points:z.number().int().min(0).max(10000),pricing_tier:BuyerAccountPricePlan.nullable(),fulfillment_location_id:z.uuid().nullable(),
  address:z.strictObject({line1:text,line2:z.string().max(2000).nullable(),city:text,region:text,postal_code:text,country:text})}),
});
export type CustomerAccessReview=z.infer<typeof CustomerAccessReviewSchema>;
export const CustomerAccessAttestationSchema=z.strictObject({reference:z.string().min(1).max(120).regex(/^[^\x00-\x1f\x7f]+$/).refine(v=>v.trim()===v),
 identity_checked:z.literal(true),account_checked:z.literal(true),scope_checked:z.literal(true)});
export const CustomerAccessResultSchema=z.strictObject({status:z.literal('customer_access_approved'),owner_tenant_id:z.uuid(),access_request_id:z.uuid(),account_id:z.uuid(),
 applicant_user_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),approval_event_id:z.uuid(),audit_id:z.uuid(),review_version_before:version,review_version_after:version,
 recorded_at:stamp,snapshot:CustomerAccessReviewSchema,review:CustomerAccessAttestationSchema,historical:z.literal(true),staff_access_changed:z.literal(false),
 inventory_changed:z.literal(false),pricing_changed:z.literal(false),payment_changed:z.literal(false),replayed:z.boolean(),
}).refine(v=>v.owner_tenant_id===v.snapshot.owner_tenant_id&&v.access_request_id===v.snapshot.access_request_id&&v.account_id===v.snapshot.account.id&&
 v.applicant_user_id===v.snapshot.applicant_user_id&&v.actor_user_id===v.snapshot.reviewing_actor_id&&v.review_version_before===v.snapshot.review_version&&versionOk(v.review_version_after)&&versionOk(v.review_version_before)&&BigInt(v.review_version_after)===BigInt(v.review_version_before)+BigInt(1));
export type CustomerAccessResult=z.infer<typeof CustomerAccessResultSchema>;
export const CustomerAccessEventSchema=z.strictObject({id:z.uuid(),owner_tenant_id:z.uuid(),access_request_id:z.uuid(),account_id:z.uuid(),applicant_user_id:z.uuid(),actor_user_id:z.uuid(),
 request_id:z.uuid(),review_version_before:version,audit_id:z.uuid(),snapshot:CustomerAccessReviewSchema,review:CustomerAccessAttestationSchema,result:CustomerAccessResultSchema,created_at:stamp,
}).refine(v=>v.id===v.result.approval_event_id&&v.owner_tenant_id===v.result.owner_tenant_id&&v.access_request_id===v.result.access_request_id&&v.account_id===v.result.account_id&&
 v.applicant_user_id===v.result.applicant_user_id&&v.actor_user_id===v.result.actor_user_id&&v.request_id===v.result.request_id&&v.review_version_before===v.result.review_version_before&&
 v.audit_id===v.result.audit_id&&v.created_at===v.result.recorded_at&&!v.result.replayed&&equalEvidence(v.snapshot,v.result.snapshot)&&equalEvidence(v.review,v.result.review));
export const CustomerAccessLookupSchema=z.strictObject({owner_tenant_id:z.uuid(),access_request_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),read_only:z.literal(true),event:CustomerAccessEventSchema.nullable()})
 .refine(v=>!v.event||(v.owner_tenant_id===v.event.owner_tenant_id&&v.access_request_id===v.event.access_request_id&&v.actor_user_id===v.event.actor_user_id&&v.request_id===v.event.request_id));
export type CustomerAccessState={saved?:CustomerAccessResult;error?:string;uncertain?:boolean;stale?:boolean};
export function retainAccessUncertainty(previous:CustomerAccessState,next:CustomerAccessState):CustomerAccessState {
 if(next.saved)return next;
 if(previous.uncertain)return {...next,uncertain:true,stale:false,error:'The original approval is still unverified. Keep its exact review and request key; check saved evidence without starting another approval.'};
 return next;
}
export function parseCustomerAccessForm(form:FormData){
 const names=['ownerTenantId','accessId','accountId','requestId','snapshot','reference','identityChecked','accountChecked','scopeChecked','reviewed'];
 if([...form.keys()].some(k=>!names.includes(k)&&!k.startsWith('$ACTION_'))||names.some(k=>form.getAll(k).length!==1))return null;
 const scope=z.strictObject({owner:z.uuid(),access:z.uuid(),account:z.uuid(),request:z.uuid()}).safeParse({owner:form.get('ownerTenantId'),access:form.get('accessId'),account:form.get('accountId'),request:form.get('requestId')});
 if(!scope.success||['identityChecked','accountChecked','scopeChecked','reviewed'].some(k=>form.get(k)!=='yes'))return null;
 const raw=form.get('snapshot'),reference=form.get('reference');if(typeof raw!=='string'||raw.length>16000||typeof reference!=='string')return null;
 let value:unknown;try{value=JSON.parse(raw);}catch{return null;}
 const snapshot=CustomerAccessReviewSchema.safeParse(value),review=CustomerAccessAttestationSchema.safeParse({reference:reference.trim(),identity_checked:true,account_checked:true,scope_checked:true});
 if(!snapshot.success||!review.success||snapshot.data.owner_tenant_id!==scope.data.owner||snapshot.data.access_request_id!==scope.data.access||snapshot.data.account.id!==scope.data.account)return null;
 return{...scope.data,snapshot:snapshot.data,review:review.data};
}
export function accessApprovalUrl(owner:string,access?:string,request?:string,account?:string){
 const q=new URLSearchParams({client:owner});if(access)q.set('access',access);if(request)q.set('request',request);else if(account)q.set('account',account);
 return '/fulfillment/buyers/access?'+q;
}
export function parseAccessApprovalQuery(q:Record<string,unknown>){
 if(Object.keys(q).some(k=>!['client','access','account','request'].includes(k))||Object.values(q).some(v=>typeof v!=='string'||!z.uuid().safeParse(v).success))return null;
 if(!q.client||(q.request&&(!q.access||q.account))||(q.account&&!q.access))return null;
 return q as {client:string;access?:string;account?:string;request?:string};
}
