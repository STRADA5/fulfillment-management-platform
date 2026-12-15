import {z} from 'zod';
import {MixedKitOrderRequestReadSchema} from './mixed-kit-order-contracts';
import {equalEvidence} from '../fulfillment-inventory/repack-work-contracts';
const uuid=z.uuid().transform(v=>v.toLowerCase());
export const MixedKitRequestScopeSchema=z.strictObject({account_id:uuid,request_id:uuid,actor_user_id:uuid});
export type MixedKitRequestScope=z.infer<typeof MixedKitRequestScopeSchema>;
export type MixedKitRequestRead=z.infer<typeof MixedKitOrderRequestReadSchema>;
export type MixedKitRequestState={document?:MixedKitRequestRead;uncertain?:boolean;error?:string};
export function parseMixedKitRequestQuery(value:unknown){
 const parsed=z.strictObject({account:uuid,request:uuid}).safeParse(value);return parsed.success?parsed.data:null;
}
export function mixedKitRequestUrl(scope:{account_id:string;request_id:string}){
 return `/order/mixed-request?account=${scope.account_id}&request=${scope.request_id}`;
}
export function parseMixedKitRequestForm(value:unknown,confirm=false):MixedKitRequestScope|null{
 if(!(value instanceof FormData))return null;
 const names=['accountId','requestId','actorId',...(confirm?['originalReviewed','paymentPending','confirm']:[])];
 if([...value.keys()].some(k=>!names.includes(k)&&!k.startsWith('$ACTION_'))||names.some(k=>value.getAll(k).length!==1)||
  names.some(k=>typeof value.get(k)!=='string')||confirm&&['originalReviewed','paymentPending','confirm'].some(k=>value.get(k)!=='yes'))return null;
 const parsed=MixedKitRequestScopeSchema.safeParse({account_id:value.get('accountId'),request_id:value.get('requestId'),actor_user_id:value.get('actorId')});
 return parsed.success?parsed.data:null;
}
export function mixedKitRequestForm(scope:MixedKitRequestScope,confirm=false){
 const form=new FormData();form.set('accountId',scope.account_id);form.set('requestId',scope.request_id);form.set('actorId',scope.actor_user_id);
 if(confirm)for(const name of ['originalReviewed','paymentPending','confirm'])form.set(name,'yes');return form;
}
export function checkedMixedKitRequest(value:unknown,scope:MixedKitRequestScope):MixedKitRequestRead|null{
 const s=MixedKitRequestScopeSchema.safeParse(scope),p=MixedKitOrderRequestReadSchema.safeParse(value);
 if(!s.success||!p.success||!p.data.request)return null;
 return Object.entries(s.data).every(([key,id])=>p.data[key as keyof MixedKitRequestScope].toLowerCase()===id)?p.data:null;
}
export function sameMixedKitOriginal(a:MixedKitRequestRead,b:MixedKitRequestRead){
 return !!a.request&&!!b.request&&equalEvidence(a.request.review,b.request.review)&&a.request.policy_event_id===b.request.policy_event_id&&
  a.request.base_intent.audit_id===b.request.base_intent.audit_id&&a.request.base_intent.created_at===b.request.base_intent.created_at;
}
