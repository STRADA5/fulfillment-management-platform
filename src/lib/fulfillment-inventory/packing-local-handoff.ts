import {z} from 'zod';
import {readPackingLocalDraftContextAction} from './packing-local-draft-actions';
import {parsePackingLocalRecord} from './packing-local-journal';
import {preparePackingLocalStorageSession} from './packing-local-storage-session';
import type {PackingLocalBrowser} from './packing-local-browser';
import {PackingLocalContextSchema} from './packing-local-restore-contracts';
import {packingLocalDraftUrl} from './packing-local-draft-client';
import {parsePackingRegistrationForm,packingRegistrationUrl,type PackingRegistrationScope} from './packing-registration-contracts';
import {equalEvidence} from './repack-work-contracts';
const input=z.strictObject({scope:z.strictObject({client:z.uuid(),order:z.uuid(),request:z.uuid(),reviewer:z.uuid()}),
 source:z.strictObject({location:z.uuid(),custodian:z.uuid().nullable()}),revision:z.number().int().min(1).max(999999),form:z.instanceof(FormData)});
export type PackingLocalReviewHandoff={mode:'fenced-review';scope:PackingRegistrationScope;revision:number;form:FormData;may_submit:false}|
 {mode:'original-only';url:string;may_submit:false};
// Device-side prerequisite only: the separate coordinator owns dispatch. This
// helper never retries; a local fence is not server proof or failed-request proof.
export async function fencePackingLocalRegistrationReview(raw:unknown,browser:PackingLocalBrowser):Promise<PackingLocalReviewHandoff>{
 let original='/fulfillment',journal:Extract<Awaited<ReturnType<typeof preparePackingLocalStorageSession>>,{mode:'ready'}>['session']|null=null;
 const blocked=():PackingLocalReviewHandoff=>({mode:'original-only',url:original,may_submit:false});
 try{
  const p=input.safeParse(raw);if(!p.success)return blocked();const op=p.data;
  original=packingRegistrationUrl(op.scope);
  // Freeze the actual reviewed form, including its physical attestations,
  // before the first await. Nothing is copied from stored local check flags.
  const frozen=new FormData();for(const[k,v]of op.form)frozen.append(k,v);
  const q=parsePackingRegistrationForm(frozen);if(!q||!equalEvidence(q.scope,op.scope)||q.parsed.snapshot.location_id!==op.source.location||q.parsed.snapshot.custodian_provider_id!==op.source.custodian)return blocked();
  const path=packingLocalDraftUrl(op.scope),origin=new URL(browser.location.href).origin;
  const here=()=>{const u=new URL(browser.location.href);return browser.isCurrent()===true&&u.origin===origin&&u.pathname+u.search===path&&!u.hash;};
  if(!here())return blocked();
  const current=async()=>{
   const read=await readPackingLocalDraftContextAction(op.scope),c=PackingLocalContextSchema.safeParse('context'in read?read.context:null);
   return c.success&&c.data.mode==='inspect-text-only'&&equalEvidence(c.data.scope,op.scope)&&equalEvidence(c.data.snapshot,q.parsed.snapshot);
  };
  if(!await current()||!here())return blocked();
  const opened=await preparePackingLocalStorageSession({kind:'open',scope:op.scope,source:op.source},browser);
  if(opened.mode!=='ready')return blocked();journal=opened.session;if(!here())return blocked();
  const localScope={client:op.scope.client,order:op.scope.order,reviewer:op.scope.reviewer,location:op.source.location,custodian:op.source.custodian};
  const fenced=await journal.handoff(op.revision,Date.now(),{reservationId:q.parsed.line.reservation_id,rawSku:q.parsed.data.sku});
  const record=parsePackingLocalRecord(fenced.record);
  if(fenced.mode!=='handoff-fenced'||!record||record.phase!=='fenced'||record.revision!==op.revision+1||record.request!==op.scope.request||!equalEvidence(record.scope,localScope)||record.text!==null)return blocked();
  if(!await current()||!here())return blocked();
  return {mode:'fenced-review',scope:op.scope,revision:record.revision,form:frozen,may_submit:false};
 }catch{return blocked();}finally{journal?.close();}
}
