import {z} from 'zod';
import {CustomerOrderIntentReadSchema,type CustomerOrderIntent} from './order-intent-contracts';
import {MixedKitOrderRequestReadSchema} from './mixed-kit-order-contracts';
import {MixedKitRequestScopeSchema} from './mixed-kit-request-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
export const CheckoutOriginalScopeSchema=MixedKitRequestScopeSchema;
export type CheckoutOriginalScope=z.infer<typeof CheckoutOriginalScopeSchema>;
const identity={account_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),read_only:z.literal(true)};
export const CheckoutOriginalReadSchema=z.discriminatedUnion('kind',[
 z.strictObject({...identity,kind:z.literal('standard'),document:CustomerOrderIntentReadSchema.refine(v=>!!v.intent)}),
 z.strictObject({...identity,kind:z.literal('mixed'),document:MixedKitOrderRequestReadSchema.refine(v=>!!v.request)}),
 z.strictObject({...identity,kind:z.literal('unknown')})
]).refine(v=>v.kind==='unknown'||['account_id','actor_user_id','request_id'].every(k=>v.document[k as keyof CheckoutOriginalScope].toLowerCase()===v[k as keyof CheckoutOriginalScope].toLowerCase()));
export type CheckoutOriginalRead=z.infer<typeof CheckoutOriginalReadSchema>;
export type KnownCheckoutOriginal=Exclude<CheckoutOriginalRead,{kind:'unknown'}>;
export function checkedCheckoutOriginal(value:unknown,scope:CheckoutOriginalScope):CheckoutOriginalRead|null{
 const s=CheckoutOriginalScopeSchema.safeParse(scope),p=CheckoutOriginalReadSchema.safeParse(value);
 return s.success&&p.success&&Object.entries(s.data).every(([k,id])=>p.data[k as keyof CheckoutOriginalScope].toLowerCase()===id)?p.data:null;
}
export function checkoutOriginalIntent(read:KnownCheckoutOriginal):CustomerOrderIntent{
 return read.kind==='standard'?read.document.intent!:read.document.request!.base_intent;
}
const immutable=(i:CustomerOrderIntent)=>({account_id:i.account_id,actor_user_id:i.actor_user_id,request_id:i.request_id,tenant_id:i.tenant_id,
 payload:i.payload,labels:i.labels,audit_id:i.audit_id,created_at:i.created_at});
export function sameCheckoutIntent(a:CustomerOrderIntent,b:CustomerOrderIntent){return equalEvidence(immutable(a),immutable(b));}
export function checkoutIntentMayAdvance(a:CustomerOrderIntent,b:CustomerOrderIntent){
 return sameCheckoutIntent(a,b)&&(a.state==='prepared'||equalEvidence(a,b));
}
export function checkoutOriginalMayAdvance(a:KnownCheckoutOriginal,b:KnownCheckoutOriginal){
 return a.kind===b.kind&&checkoutIntentMayAdvance(checkoutOriginalIntent(a),checkoutOriginalIntent(b))&&
  (a.kind!=='mixed'||b.kind==='mixed'&&equalEvidence(a.document.request!.review,b.document.request!.review)&&a.document.request!.policy_event_id===b.document.request!.policy_event_id);
}
// Both are fixed authenticated original reads, canonical first, mixed second.
// A durable canonical key cannot later be rebound to a mixed intent; the
// existing writer rejects that adoption. Absence alone never selects a lane.
export function resolveCheckoutOriginal(canonical:unknown,mixed:unknown,scope:CheckoutOriginalScope):CheckoutOriginalRead|null{
 const c=CustomerOrderIntentReadSchema.safeParse(canonical),m=MixedKitOrderRequestReadSchema.safeParse(mixed),s=CheckoutOriginalScopeSchema.safeParse(scope);
 if(!s.success||!c.success||!m.success||![c.data,m.data].every(d=>Object.entries(s.data).every(([k,id])=>d[k as keyof CheckoutOriginalScope].toLowerCase()===id)))return null;
 const base={...s.data,read_only:true as const};
 if(!c.data.intent)return m.data.request?null:{...base,kind:'unknown'};
 if(!m.data.request)return {...base,kind:'standard',document:c.data};
 if(!checkoutIntentMayAdvance(c.data.intent,m.data.request.base_intent))return null;
 return {...base,kind:'mixed',document:m.data};
}
