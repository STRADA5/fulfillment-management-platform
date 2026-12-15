import {PackingIntentSchema,type PackingIntent} from './packing-intent-contracts';
import {SavedPackingEvidenceSchema} from './packing-evidence-contracts';
import {samePackingRegistration} from './packing-abandon-contracts';
import {equalEvidence} from './repack-work-contracts';
import {z} from 'zod';
const query=z.strictObject({client:z.uuid(),order:z.uuid(),request:z.uuid(),reviewer:z.uuid()});
export type RegisteredPackingQuery=z.infer<typeof query>;
export function parseRegisteredPackingQuery(raw:unknown):RegisteredPackingQuery|null{const p=query.safeParse(raw);return p.success?p.data:null;}
export function registeredPackingUrl(q:RegisteredPackingQuery){return '/fulfillment/packing/resume?'+new URLSearchParams({client:q.client,order:q.order,request:q.request,reviewer:q.reviewer});}
export function registeredPackingMatchesScope(raw:unknown,q:RegisteredPackingQuery){
 const p=PackingIntentSchema.safeParse(raw);return p.success&&p.data.owner_tenant_id===q.client&&p.data.order_id===q.order&&p.data.request_id===q.request&&p.data.actor_user_id===q.reviewer?p.data:null;
}
const fields=new Set(['originalReview','rawSku','originalReviewed','identityChecked','lotChecked']);
// A recovered review is immutable correlation, not permission or a fresh quote.
// Require another exact scan and deliberate physical checks, but keep its input/key.
export function parseRegisteredPackingConfirmationForm(form:unknown){
 if(!(form instanceof FormData)||[...form.keys()].some(k=>!fields.has(k)&&!k.startsWith('$ACTION_')))return null;
 const one=(k:string)=>form.getAll(k).length===1?form.get(k):null;
 if(['originalReviewed','identityChecked','lotChecked'].some(k=>one(k)!=='yes'))return null;
 const raw=one('originalReview');if(typeof raw!=='string'||raw.length>250000)return null;
 try{const p=PackingIntentSchema.safeParse(JSON.parse(raw));
  return p.success&&!p.data.terminal&&one('rawSku')===p.data.input.sku?{original:p.data}:null;
 }catch{return null;}
}
export function verifiedRegisteredPackingTerminal(raw:unknown,original:PackingIntent){
 const p=PackingIntentSchema.safeParse(raw);
 return p.success&&samePackingRegistration(p.data,original)&&p.data.terminal?.status==='saved'?p.data:null;
}
export function verifiedRegisteredPackingEvidence(raw:unknown,intent:PackingIntent){
 const i=PackingIntentSchema.safeParse(intent),p=SavedPackingEvidenceSchema.safeParse(raw);
 if(!i.success||i.data.terminal?.status!=='saved'||!p.success)return null;
 const t=i.data.terminal,e=p.data;
 return e.event_id===t.packing_event_id&&e.actor_user_id===i.data.actor_user_id&&e.request_id===i.data.request_id&&
  e.recorded_at===t.result.recorded_at&&equalEvidence(e.input,i.data.input)&&equalEvidence(e.result,t.result)?e:null;
}
export type RegisteredPackingConfirmationState={error?:string;uncertain?:true;confirmed?:PackingIntent};
export function retainRegisteredPackingUncertainty(previous:unknown,next:RegisteredPackingConfirmationState):RegisteredPackingConfirmationState{
 return previous!==null&&typeof previous==='object'&&(previous as {uncertain?:unknown}).uncertain===true&&!next.confirmed?{...next,uncertain:true}:next;
}
