import {z} from 'zod';
import {readPackingLocalDraftContextAction} from './packing-local-draft-actions';
import {PackingLocalContextSchema,type PackingLocalContext} from './packing-local-restore-contracts';
import {openPackingLocalV2Adapter} from './packing-local-v2-adapter';
import {stagePackingLocalStorageUpgrade} from './packing-local-storage-upgrade';
import {equalEvidence} from './repack-work-contracts';
import {changePackingLocalRecord,viewPackingLocalRecord,type PackingLocalResult,type PackingLocalHandoff} from './packing-local-journal';
import type {PackingLocalPage} from './packing-local-v2-discovery';

const scope=z.strictObject({client:z.uuid(),order:z.uuid(),request:z.uuid(),reviewer:z.uuid()});
const base={scope,source:z.strictObject({location:z.uuid(),custodian:z.uuid().nullable()})};
const input=z.discriminatedUnion('kind',[
 z.strictObject({...base,kind:z.literal('open')}),
 z.strictObject({...base,kind:z.literal('upgrade'),consent:z.literal(true)})
]);
type Browser={factory:IDBFactory;ranges:Pick<typeof IDBKeyRange,'bound'>;location:{href:string};isCurrent:()=>boolean};
type BoundSession={authority:'local_hint_only';version:2;close:()=>void;
 read:(now:unknown)=>Promise<PackingLocalResult>;
 edit:(expected:unknown,now:unknown,text:unknown,consent:unknown)=>Promise<PackingLocalResult>;
 handoff:(expected:unknown,now:unknown,text:unknown)=>Promise<PackingLocalHandoff>;
 listPage:(now:unknown,after?:unknown)=>Promise<PackingLocalPage>};
export type PackingLocalStorageSession=
 |{authority:'local_hint_only';mode:'unavailable';may_submit:false}
 |{authority:'local_hint_only';mode:'ready';transition:'existing-v2'|'upgraded-v2';session:BoundSession;may_submit:false};
const bad=():PackingLocalStorageSession=>({authority:'local_hint_only',mode:'unavailable',may_submit:false});
const noRecord=():PackingLocalResult=>({authority:'local_hint_only',mode:'unavailable'});
const noHandoff=():PackingLocalHandoff=>({authority:'local_hint_only',mode:'blocked'});
const noPage=():PackingLocalPage=>({authority:'local_hint_only',mode:'unavailable',items:[],next:null});

// Shared by the coordinated draft/edit/handoff clients. Only a separate explicit
// preparation click may upgrade. Never call on render, silently migrate or fall
// back to v1. A session is not packing, stock or failed-request proof.
export async function preparePackingLocalStorageSession(raw:unknown,browser:Browser):Promise<PackingLocalStorageSession>{
 let adapter:Awaited<ReturnType<typeof openPackingLocalV2Adapter>>=null,closed=false,ready=false;
 const close=()=>{if(closed)return;closed=true;try{adapter?.close();}catch{}};
 try{
  const p=input.safeParse(raw);if(!p.success)return bad();const op=p.data;
  if(!browser||typeof browser.isCurrent!=='function'||!browser.factory||typeof browser.factory.open!=='function'||!browser.ranges||typeof browser.ranges.bound!=='function')return bad();
  const factory=browser.factory,ranges=browser.ranges,location=browser.location,isCurrent=browser.isCurrent;
  let blocked=false;
  // Observe without replacing native handlers. A blocked ordinary open remains
  // queued until the old tab closes; NEVER enqueue an upgrade behind that wait.
  const observedFactory={open:(...args:Parameters<IDBFactory['open']>)=>{const request=factory.open(...args);request.addEventListener('blocked',()=>{blocked=true;});return request;}} as IDBFactory;
  const initial=new URL(location.href),path='/fulfillment/packing/local?'+new URLSearchParams(op.scope).toString();
  const live=()=>{
   if(closed)return false;
   try{const u=new URL(location.href);if(isCurrent()===true&&['http:','https:'].includes(u.protocol)&&u.origin===initial.origin&&u.pathname+u.search===path&&!u.hash&&!u.username&&!u.password)return true;}catch{}
   close();return false;
  };
  let baseline:Extract<PackingLocalContext,{mode:'inspect-text-only'}>|null=null;
  const current=async()=>{
   if(!live())return false;
   const result=await readPackingLocalDraftContextAction(op.scope);
   if(!live())return false;
   const c=PackingLocalContextSchema.safeParse('context'in result?result.context:null);
   if(!c.success||c.data.mode!=='inspect-text-only'||!equalEvidence(c.data.scope,op.scope)||c.data.snapshot.location_id!==op.source.location||c.data.snapshot.custodian_provider_id!==op.source.custodian||baseline&&!equalEvidence(c.data,baseline))return false;
   baseline=c.data;return true;
  };
  if(!await current())return bad();
  adapter=await openPackingLocalV2Adapter(observedFactory,ranges);if(!live())return bad();
  let transition:'existing-v2'|'upgraded-v2'='existing-v2';
  if(!adapter){
   if(blocked||op.kind!=='upgrade'||!await current())return bad();
   // A failed ordinary open is not proof of an old/empty store. Only the checked
   // native versionchange may upgrade. Corrupt/future/blocked stores stay closed.
   const receipt=await stagePackingLocalStorageUpgrade(observedFactory);
   if(!live()||receipt.mode!=='upgraded'||!await current())return bad();
   transition='upgraded-v2';adapter=await openPackingLocalV2Adapter(observedFactory,ranges);
   if(!adapter||!live())return bad();
  }
  if(!await current())return bad();const a=adapter;
  const local={client:op.scope.client,order:op.scope.order,reviewer:op.scope.reviewer,location:op.source.location,custodian:op.source.custodian};
  const frozen=(expected:unknown,now:unknown,text:unknown,consent:unknown)=>{
   try{
    // Pure input validation/copy, never persisted proof. Capture before the SDK
    // await so later caller edits cannot alter the consented storage operation.
    const seed=changePackingLocalRecord(undefined,local,op.scope.request,null,now,{kind:'edit',consent,text});
    if(seed.mode!=='editing'||!seed.record||changePackingLocalRecord(undefined,local,op.scope.request,expected,now,{kind:'edit',consent:true,text:seed.record.text}).mode==='invalid')return null;
    return seed.record;
   }catch{return null;}
  };
  async function checked<T>(operation:()=>Promise<T>,unavailable:()=>T):Promise<T>{
   try{
    if(!await current()){close();return unavailable();}
    const result=await operation();
    if(!await current()){close();return unavailable();}
    return result;
   }catch{close();return unavailable();}
  }
  ready=true;
  return {authority:'local_hint_only',mode:'ready',transition,may_submit:false,session:{authority:'local_hint_only',version:2,close,
   read:now=>viewPackingLocalRecord(undefined,local,op.scope.request,now).mode==='invalid'?Promise.resolve({authority:'local_hint_only',mode:'invalid'}):checked(()=>a.read(local,op.scope.request,now),noRecord),
   edit:(expected,now,text,consent)=>{const seed=frozen(expected,now,text,consent);return seed?checked(()=>a.edit(local,op.scope.request,expected,now,seed.text,true),noRecord):Promise.resolve({authority:'local_hint_only',mode:'invalid'});},
   handoff:(expected,now,text)=>{const seed=frozen(expected,now,text,true);return seed&&Number.isSafeInteger(expected)?checked(()=>a.handoff(local,op.scope.request,expected,now,seed.text),noHandoff):Promise.resolve(noHandoff());},
   listPage:(now,after=null)=>viewPackingLocalRecord(undefined,local,op.scope.request,now).mode==='invalid'||after!==null&&(typeof after!=='string'||after!==after.toLowerCase()||!z.uuid().safeParse(after).success)?Promise.resolve({authority:'local_hint_only',mode:'invalid',items:[],next:null}):checked(()=>a.listPage(local,now,after),noPage)
  }};
 }catch{return bad();}finally{if(!ready)close();}
}
