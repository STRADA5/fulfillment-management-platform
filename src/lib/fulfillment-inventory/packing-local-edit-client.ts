import {z} from 'zod';
import {readPackingLocalDraftContextAction} from './packing-local-draft-actions';
import {changePackingLocalRecord,parsePackingLocalRecord} from './packing-local-journal';
import {preparePackingLocalStorageSession} from './packing-local-storage-session';
import type {PackingLocalBrowser} from './packing-local-browser';
import {PackingLocalContextSchema,inspectPackingLocalText} from './packing-local-restore-contracts';
import {PackingVerificationSchema} from './packing-confirmation';
import {packingLocalDraftUrl,type PackingLocalDraftView} from './packing-local-draft-client';
import {equalEvidence} from './repack-work-contracts';
const scope=z.strictObject({client:z.uuid(),order:z.uuid(),reviewer:z.uuid(),request:z.uuid()});
const source=z.strictObject({location:z.uuid(),custodian:z.uuid().nullable()});
const text=z.strictObject({reservationId:z.uuid(),rawSku:z.string().max(36).regex(/^[A-Za-z0-9._-]*$/)});
const review=z.strictObject({revision:z.number().int().min(1).max(999999),snapshot:PackingVerificationSchema,text});
const input=z.discriminatedUnion('kind',[
 z.strictObject({kind:z.literal('resume'),scope,source}),
 z.strictObject({kind:z.literal('update'),scope,source,review,consent:z.literal(true),text})
]);
export type PackingLocalEditModel={scope:z.infer<typeof scope>;source:z.infer<typeof source>;review:z.infer<typeof review>;saved:boolean;may_submit:false};
export type PackingLocalEditResult={mode:'editing';model:PackingLocalEditModel}|Extract<PackingLocalDraftView,{mode:'original'|'unavailable'}>;
// Explicit local edits only. No registration/packing action, key generation,
// restored physical checks, automatic save, fence or mutation retry.
export async function runPackingLocalEditOperation(raw:unknown,browser:PackingLocalBrowser):Promise<PackingLocalEditResult>{
 const bad=():PackingLocalEditResult=>({mode:'unavailable',error:'Local edit is unavailable or changed. Keep the original key and read the saved text again. No automatic retry or packing request was sent.'});
 let journal:Extract<Awaited<ReturnType<typeof preparePackingLocalStorageSession>>,{mode:'ready'}>['session']|null=null;
 try{
  const p=input.safeParse(raw);if(!p.success)return bad();const op=p.data;
  if(op.kind==='update'&&(op.review.revision>=999999||equalEvidence(op.review.text,op.text)))return bad();
  const path=packingLocalDraftUrl(op.scope),origin=new URL(browser.location.href).origin;
  const here=()=>{const u=new URL(browser.location.href);return browser.isCurrent()===true&&u.origin===origin&&u.pathname+u.search===path&&!u.hash;};
  if(!here())return bad();
  const read=await readPackingLocalDraftContextAction(op.scope),parsed=PackingLocalContextSchema.safeParse('context'in read?read.context:null);
  if(!parsed.success||!equalEvidence(parsed.data.scope,op.scope)||!here())return bad();const c=parsed.data;
  const original: PackingLocalEditResult={mode:'original',url:'/fulfillment/packing/prepare?'+new URLSearchParams(op.scope)};
  if(c.mode==='original-record-only')return original;
  const s=c.snapshot;
  if(s.location_id!==op.source.location||s.custodian_provider_id!==op.source.custodian||op.kind==='update'&&!equalEvidence(op.review.snapshot,s))return bad();
  const localScope={client:op.scope.client,order:op.scope.order,reviewer:op.scope.reviewer,location:s.location_id,custodian:s.custodian_provider_id};
  const opened=await preparePackingLocalStorageSession({kind:'open',scope:op.scope,source:op.source},browser);
  if(opened.mode!=='ready')return bad();journal=opened.session;if(!here())return bad();
  const before=await journal.read(Date.now());
  const inspected=inspectPackingLocalText(c,before.record,Date.now());
  if(inspected.mode==='original-record-only')return original;
  let record=parsePackingLocalRecord(before.record);
  if(inspected.mode!=='text-only'||before.mode!=='editing'||!record?.text||record.revision>=999999||!here())return bad();
  if(op.kind==='update'){
   if(record.revision!==op.review.revision||!equalEvidence(record.text,op.review.text))return bad();
   const now=Date.now(),proposal=changePackingLocalRecord(record,localScope,op.scope.request,op.review.revision,now,{kind:'edit',consent:true,text:op.text});
   if(inspectPackingLocalText(c,proposal.record,now).mode!=='text-only')return bad();
   const changed=await journal.edit(op.review.revision,now,op.text,true);
   if(changed.mode==='fenced')return original;
   record=parsePackingLocalRecord(changed.record);
   if(changed.mode!=='editing'||!record?.text||record.revision!==op.review.revision+1||!equalEvidence(record.text,op.text)||record.createdAt!==before.record?.createdAt||record.expiresAt!==before.record?.expiresAt)return bad();
  }
  // A committed but unverifiable local write stays uncertain. Never retry it,
  // renew its lifetime or silently adopt a changed source/reservation snapshot.
  const last=await readPackingLocalDraftContextAction(op.scope),final=PackingLocalContextSchema.safeParse('context'in last?last.context:null);
  if(!final.success||!equalEvidence(final.data.scope,op.scope)||!here())return bad();
  if(final.data.mode==='original-record-only')return original;
  if(!equalEvidence(final.data,c)||inspectPackingLocalText(final.data,record,Date.now()).mode!=='text-only')return bad();
  return {mode:'editing',model:{scope:op.scope,source:op.source,review:{revision:record.revision,snapshot:s,text:record.text!},saved:op.kind==='update',may_submit:false}};
 }catch{return bad();}finally{journal?.close();}
}
