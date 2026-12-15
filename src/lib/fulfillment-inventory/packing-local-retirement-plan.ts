import {z} from 'zod';
import {PackingKeyClosureSchema,type PackingKeyClosure} from './packing-key-closure-contracts';
import {changePackingLocalRecord,parsePackingLocalRecord,parsePackingLocalScope,viewPackingLocalRecord,type PackingLocalRecord} from './packing-local-journal';
import {equalEvidence} from './repack-work-contracts';

const reviewSchema=z.strictObject({
 scope:z.strictObject({client:z.uuid(),order:z.uuid(),reviewer:z.uuid(),custodian:z.uuid().nullable(),location:z.uuid()}),
 request:z.uuid(),revision:z.number().int().min(1).max(999999),
 createdAt:z.number().int().nonnegative(),updatedAt:z.number().int().nonnegative(),expiresAt:z.number().int().nonnegative(),
 closure_id:z.uuid(),closure_audit_id:z.uuid(),closure_recorded_at:z.string()
});
export type PackingLocalRetirementReview=z.infer<typeof reviewSchema>;
export type PackingLocalRetirementResult=
 |{authority:'local_hint_only';mode:'review';review:PackingLocalRetirementReview;may_submit:false}
 |{authority:'local_hint_only';mode:'retired';record:PackingLocalRecord;may_submit:false}
 |{authority:'local_hint_only';mode:'blocked';may_submit:false};
export const blockedPackingLocalRetirement=():PackingLocalRetirementResult=>({authority:'local_hint_only',mode:'blocked',may_submit:false});

function data(raw:unknown,names:string[]):Record<string,unknown>|null{
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw))||Reflect.ownKeys(raw).length!==names.length)return null;
 const copy:Record<string,unknown>={};
 for(const name of names){const d=Object.getOwnPropertyDescriptor(raw,name);if(!d||!('value'in d))return null;copy[name]=d.value;}
 return copy;
}
export function parsePackingLocalRetirementReview(raw:unknown):PackingLocalRetirementReview|null{
 try{
  const value=data(raw,Object.keys(reviewSchema.shape));if(!value)return null;
  const scope=parsePackingLocalScope(value.scope);if(!scope)return null;
  const p=reviewSchema.safeParse({...value,scope});return p.success?p.data:null;
 }catch{return null;}
}
// STAGED ONLY. Shape/correlation is not authentication or server proof. A future
// caller must independently obtain this immutable certificate under current SDK
// authority before AND after local I/O, plus deliberate device cleanup consent.
// Missing history, age, expiry and a local fence cannot replace that certificate.
export function preparePackingLocalRetirement(scope:unknown,request:unknown,now:unknown,certificate:unknown):{seed:PackingLocalRecord;closure:PackingKeyClosure}|null{
 try{
  const seed=changePackingLocalRecord(undefined,scope,request,null,now,{kind:'edit',consent:true,text:{reservationId:'',rawSku:''}});
  const value=data(certificate,Object.keys(PackingKeyClosureSchema.shape)),p=PackingKeyClosureSchema.safeParse(value);
  if(seed.mode!=='editing'||!seed.record||!p.success)return null;
  const s=seed.record.scope,c=p.data;
  if(c.owner_tenant_id!==s.client||c.order_id!==s.order||c.actor_user_id!==s.reviewer||c.request_id!==seed.record.request||
   c.location_id!==s.location||c.custodian_provider_id!==s.custodian)return null;
  return {seed:seed.record,closure:c}; // Detached input validation only; never persisted creation proof.
 }catch{return null;}
}
export function reviewPackingLocalRetirement(raw:unknown,scope:unknown,request:unknown,now:unknown,certificate:unknown):PackingLocalRetirementResult{
 try{
  const prepared=preparePackingLocalRetirement(scope,request,now,certificate);if(!prepared)return blockedPackingLocalRetirement();
  const {seed,closure}=prepared,r=parsePackingLocalRecord(raw),view=viewPackingLocalRecord(raw,seed.scope,seed.request,now);
  if(!r||r.phase!=='editing'||r.revision>=1000000||!['editing','expired'].includes(view.mode))return blockedPackingLocalRetirement();
  return {authority:'local_hint_only',mode:'review',may_submit:false,review:{scope:r.scope,request:r.request,revision:r.revision,
   createdAt:r.createdAt,updatedAt:r.updatedAt,expiresAt:r.expiresAt,closure_id:closure.id,closure_audit_id:closure.audit_id,closure_recorded_at:closure.recorded_at}};
 }catch{return blockedPackingLocalRetirement();}
}
export function retirePackingLocalRecord(raw:unknown,scope:unknown,request:unknown,now:unknown,certificate:unknown,review:unknown,consent:unknown):PackingLocalRetirementResult{
 try{
  if(consent!==true)return blockedPackingLocalRetirement();
  const expected=parsePackingLocalRetirementReview(review),current=reviewPackingLocalRetirement(raw,scope,request,now,certificate);
  if(!expected||current.mode!=='review'||!equalEvidence(current.review,expected))return blockedPackingLocalRetirement();
  const r=parsePackingLocalRecord(raw)!;
  // Retain identity, first-capture lifetime and an immutable permanent fence.
  // This is NOT a packing handoff and can never acknowledge registration.
  const next=parsePackingLocalRecord({...r,revision:r.revision+1,updatedAt:now,phase:'fenced',text:null});
  return next?{authority:'local_hint_only',mode:'retired',record:next,may_submit:false}:blockedPackingLocalRetirement();
 }catch{return blockedPackingLocalRetirement();}
}
