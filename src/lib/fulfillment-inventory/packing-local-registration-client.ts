import {z} from 'zod';
import {fencePackingLocalRegistrationReview} from './packing-local-handoff';
import {registerPackingReviewAction} from './packing-registration-actions';
import {parsePackingRegistrationForm,packingRegistrationUrl,registrationMatchesForm,type PackingRegistrationScope} from './packing-registration-contracts';
import {packingLocalDraftUrl} from './packing-local-draft-client';
import {equalEvidence} from './repack-work-contracts';
import {type PackingIntent} from './packing-intent-contracts';
import type {PackingLocalBrowser} from './packing-local-browser';
const input=z.strictObject({scope:z.strictObject({client:z.uuid(),order:z.uuid(),request:z.uuid(),reviewer:z.uuid()}),
 source:z.strictObject({location:z.uuid(),custodian:z.uuid().nullable()}),revision:z.number().int().min(1).max(999999),form:z.instanceof(FormData)});
export type PackingLocalRegistrationResult={mode:'registered';scope:PackingRegistrationScope;intent:PackingIntent}|{mode:'original-only';url:string};
// Dispatch once only after this caller wins the durable local handoff. The
// fence is a device hint, never server authority or proof that a request failed.
export async function registerPackingLocalReview(raw:unknown,browser:PackingLocalBrowser):Promise<PackingLocalRegistrationResult>{
 let original='/fulfillment';const blocked=():PackingLocalRegistrationResult=>({mode:'original-only',url:original});
 try{
  const p=input.safeParse(raw);if(!p.success)return blocked();const op=p.data;
  original=packingRegistrationUrl(op.scope);
  const frozen=new FormData();for(const[k,v]of op.form)frozen.append(k,v);
  const q=parsePackingRegistrationForm(frozen);
  if(!q||!equalEvidence(q.scope,op.scope)||q.parsed.snapshot.location_id!==op.source.location||q.parsed.snapshot.custodian_provider_id!==op.source.custodian)return blocked();
  const origin=new URL(browser.location.href).origin,path=packingLocalDraftUrl(op.scope);
  const here=()=>{const u=new URL(browser.location.href);return browser.isCurrent()===true&&u.origin===origin&&u.pathname+u.search===path&&!u.hash;};
  if(!here())return blocked();
  const handoff=await fencePackingLocalRegistrationReview({...op,form:frozen},browser);
  if(handoff.mode!=='fenced-review'||!equalEvidence(handoff.scope,op.scope)||handoff.revision!==op.revision+1||!here())return blocked();
  const handed=parsePackingRegistrationForm(handoff.form);
  if(!handed||!equalEvidence(handed.scope,q.scope)||!equalEvidence(handed.parsed.snapshot,q.parsed.snapshot)||!equalEvidence(handed.parsed.data,q.parsed.data))return blocked();
  // Do not pass the retained reviewed form to a mutable asynchronous boundary.
  const dispatched=new FormData();for(const[k,v]of frozen)dispatched.append(k,v);
  const result=await registerPackingReviewAction({},dispatched),intent=registrationMatchesForm(result.intent,q);
  if(!intent||!equalEvidence(intent.snapshot,q.parsed.snapshot)||!here())return blocked();
  return {mode:'registered',scope:op.scope,intent};
 }catch{return blocked();}
}
