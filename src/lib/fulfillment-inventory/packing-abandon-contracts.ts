import {PackingIntentSchema,type PackingIntent} from './packing-intent-contracts';
import {PackingKeyClosureReason} from './packing-key-closure-contracts';
import {equalEvidence} from './repack-work-contracts';
const fields=new Set(['originalReview','reason','originalReviewed','notStockRelease']);
export function parsePackingAbandonForm(form:unknown){
 if(!(form instanceof FormData))return null;
 if([...form.keys()].some(k=>!fields.has(k)&&!k.startsWith('$ACTION_')))return null;
 const one=(k:string)=>form.getAll(k).length===1?form.get(k):null;
 if(one('originalReviewed')!=='yes'||one('notStockRelease')!=='yes')return null;
 const raw=one('originalReview'),reason=PackingKeyClosureReason.safeParse(one('reason'));
 if(typeof raw!=='string'||raw.length>250000||!reason.success)return null;
 try{const p=PackingIntentSchema.safeParse(JSON.parse(raw));return p.success&&!p.data.terminal?{original:p.data,reason:reason.data}:null;}catch{return null;}
}
// Compare the entire immutable registration, including all reviewed snapshot
// lines and exact versions. A newer snapshot cannot replace the original.
export function samePackingRegistration(value:PackingIntent,original:PackingIntent){
 return equalEvidence({...value,terminal:null},{...original,terminal:null});
}
export function verifiedPackingAbandonment(raw:unknown,original:PackingIntent,reason:string){
 const p=PackingIntentSchema.safeParse(raw);
 return p.success&&samePackingRegistration(p.data,original)&&p.data.terminal?.status==='abandoned'&&p.data.terminal.reason===reason?p.data:null;
}
export type PackingAbandonState={error?:string;uncertain?:true;abandoned?:PackingIntent};
export function retainPackingAbandonUncertainty(previous:unknown,next:PackingAbandonState):PackingAbandonState{
 return previous!==null&&typeof previous==='object'&&(previous as {uncertain?:unknown}).uncertain===true&&!next.abandoned?{...next,uncertain:true}:next;
}
