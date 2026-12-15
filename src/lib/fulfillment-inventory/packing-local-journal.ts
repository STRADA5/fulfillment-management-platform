// Browser-only hint storage for explicit local text capture and inspection.
// Nothing here authenticates, registers, confirms, retries or releases stock.
export type PackingLocalScope={client:string;order:string;reviewer:string;custodian:string|null;location:string};
export type PackingLocalText={reservationId:string;rawSku:string};
export type PackingLocalRecord={version:1;scope:PackingLocalScope;request:string;revision:number;phase:'editing'|'fenced';createdAt:number;updatedAt:number;expiresAt:number;text:PackingLocalText|null};
export type PackingLocalResult={authority:'local_hint_only';mode:'editing'|'fenced'|'expired'|'missing'|'conflict'|'invalid'|'unavailable';record?:PackingLocalRecord};
export type PackingLocalHandoff={authority:'local_hint_only';mode:'handoff-fenced'|'blocked';record?:PackingLocalRecord};
export const PACKING_LOCAL_TTL=8*60*60*1000;
const MAX_RECORDS=64,MAX_REVISION=1_000_000,DB='strada-packing-local-v1',STORE='drafts';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const keys=(v:Record<string,unknown>,names:string[])=>Reflect.ownKeys(v).length===names.length&&names.every(k=>{const d=Object.getOwnPropertyDescriptor(v,k);return !!d&&'value' in d;});
const id=(v:unknown):v is string=>typeof v==='string'&&uuid.test(v)&&v===v.toLowerCase();
const time=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0&&Number(v)<=Number.MAX_SAFE_INTEGER-PACKING_LOCAL_TTL;
const result=(mode:PackingLocalResult['mode'],record?:PackingLocalRecord):PackingLocalResult=>({authority:'local_hint_only',mode,...(record?{record}:{} )});
export function parsePackingLocalScope(raw:unknown):PackingLocalScope|null{
 if(!plain(raw)||!keys(raw,['client','order','reviewer','custodian','location'])||![raw.client,raw.order,raw.reviewer,raw.location].every(id)||raw.custodian!==null&&!id(raw.custodian))return null;
 return {client:raw.client as string,order:raw.order as string,reviewer:raw.reviewer as string,custodian:raw.custodian as string|null,location:raw.location as string};
}
function parseText(raw:unknown):PackingLocalText|null{
 if(!plain(raw)||!keys(raw,['reservationId','rawSku'])||raw.reservationId!==''&&!id(raw.reservationId)||typeof raw.rawSku!=='string'||!/^[A-Za-z0-9._-]{0,36}$/.test(raw.rawSku))return null;
 return {reservationId:raw.reservationId as string,rawSku:raw.rawSku};
}
function parseChange(raw:unknown):{kind:'edit';consent:true;text:PackingLocalText}|{kind:'fence'}|null{
 if(!plain(raw))return null;
 if(keys(raw,['kind'])&&raw.kind==='fence')return {kind:'fence'};
 if(!keys(raw,['kind','consent','text'])||raw.kind!=='edit'||raw.consent!==true)return null;
 const text=parseText(raw.text);return text?{kind:'edit',consent:true,text}:null;
}
const sameScope=(a:PackingLocalScope,b:PackingLocalScope)=>a.client===b.client&&a.order===b.order&&a.reviewer===b.reviewer&&a.custodian===b.custodian&&a.location===b.location;
function key(scope:PackingLocalScope,request:string){return JSON.stringify([scope.reviewer,scope.client,scope.order,scope.custodian,scope.location,request]);}
export function parsePackingLocalRecord(raw:unknown):PackingLocalRecord|null{
 if(!plain(raw)||!keys(raw,['version','scope','request','revision','phase','createdAt','updatedAt','expiresAt','text']))return null;
 const scope=parsePackingLocalScope(raw.scope),text=parseText(raw.text);
 if(raw.version!==1||!scope||!id(raw.request)||!Number.isSafeInteger(raw.revision)||Number(raw.revision)<1||Number(raw.revision)>MAX_REVISION||
  !time(raw.createdAt)||!time(raw.updatedAt)||!time(raw.expiresAt)||raw.updatedAt<raw.createdAt||raw.expiresAt!==raw.createdAt+PACKING_LOCAL_TTL||
  (raw.phase!=='editing'&&raw.phase!=='fenced')||(raw.phase==='editing'?!text:raw.text!==null))return null;
 return {version:1,scope,request:raw.request,revision:Number(raw.revision),phase:raw.phase,createdAt:raw.createdAt,updatedAt:raw.updatedAt,expiresAt:raw.expiresAt,text};
}
export function viewPackingLocalRecord(raw:unknown,scope:unknown,request:unknown,now:unknown):PackingLocalResult{
 const s=parsePackingLocalScope(scope);if(!s||!id(request)||!time(now))return result('invalid');
 if(raw===undefined)return result('missing');
 const r=parsePackingLocalRecord(raw);if(!r||!sameScope(s,r.scope)||request!==r.request||now<r.updatedAt)return result('unavailable');
 // A fence never expires into editable text, even if submission never happened.
 if(r.phase==='fenced')return result('fenced',r);
 if(now>=r.expiresAt)return result('expired');
 return result('editing',r);
}
export function changePackingLocalRecord(raw:unknown,scope:unknown,request:unknown,expected:unknown,now:unknown,change:unknown):PackingLocalResult{
 const s=parsePackingLocalScope(scope);
 if(!s||!id(request)||!time(now)||!(expected===null||Number.isSafeInteger(expected)&&Number(expected)>=1&&Number(expected)<MAX_REVISION)||!plain(change))return result('invalid');
 const parsed=parseChange(change);if(!parsed)return result('invalid');
 const edit=parsed.kind==='edit'?parsed.text:null,fence=parsed.kind==='fence';
 const current=viewPackingLocalRecord(raw,s,request,now);
 if(['invalid','unavailable','expired','fenced'].includes(current.mode))return current;
 if((current.record?.revision??null)!==expected)return result('conflict');
 if(fence&&!current.record)return result('conflict');
 const r: PackingLocalRecord={version:1,scope:s,request,revision:(current.record?.revision??0)+1,phase:fence?'fenced':'editing',
  createdAt:current.record?.createdAt??now,updatedAt:now,expiresAt:current.record?.expiresAt??now+PACKING_LOCAL_TTL,text:fence?null:edit};
 return result(r.phase,r);
}

// Unlike an idempotent fence read, this can acknowledge only the transition
// from this exact editing revision/text. An already fenced record never wins a
// second handoff, even when its revision equals the caller's expected + 1.
export function fencePackingLocalHandoff(raw:unknown,scope:unknown,request:unknown,expected:unknown,now:unknown,text:unknown):PackingLocalHandoff{
 const blocked=():PackingLocalHandoff=>({authority:'local_hint_only',mode:'blocked'}),t=parseText(text);
 if(!t||!Number.isSafeInteger(expected)||Number(expected)<1||Number(expected)>=MAX_REVISION)return blocked();
 const current=viewPackingLocalRecord(raw,scope,request,now),r=current.record;
 if(current.mode!=='editing'||!r||r.revision!==expected||r.text?.reservationId!==t.reservationId||r.text.rawSku!==t.rawSku)return blocked();
 const next=changePackingLocalRecord(r,scope,request,expected,now,{kind:'fence'});
 return next.mode==='fenced'&&next.record?.revision===Number(expected)+1?{authority:'local_hint_only',mode:'handoff-fenced',record:next.record}:blocked();
}

// One readwrite transaction performs comparison, capacity check and write.
// Results become visible to the caller only after transaction completion.
// No localStorage fallback, eviction, automatic reset or unfencing is allowed.
export async function openPackingLocalJournal(factory?:IDBFactory){
 try{
  const provider=factory??globalThis.indexedDB;if(!provider)return null;
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
   const request=provider.open(DB,1);let failed=false;
   const fail=()=>{failed=true;reject(new Error('Local journal unavailable'));};
   request.onblocked=fail;request.onerror=fail;
   request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(STORE))request.result.createObjectStore(STORE,{keyPath:'id'});};
   request.onsuccess=()=>{if(failed)request.result.close();else resolve(request.result);};
  });
  db.onversionchange=()=>db.close();
  function transaction<T>(mode:IDBTransactionMode,operation:(store:IDBObjectStore,done:(v:T)=>void,guard:(fn:()=>void)=>()=>void)=>void,fallback:T):Promise<T>{
   return new Promise(resolve=>{
    let output=fallback;
    try{
     const tx=db.transaction(STORE,mode);tx.oncomplete=()=>resolve(output);tx.onerror=tx.onabort=()=>resolve(fallback);
     const guard=(fn:()=>void)=>()=>{try{fn();}catch{try{tx.abort();}catch{resolve(fallback);}}};
     guard(()=>operation(tx.objectStore(STORE),value=>{output=value;},guard))();
    }catch{resolve(fallback);}
   });
  }
  function scopeKey(scope:unknown,request:unknown){const s=parsePackingLocalScope(scope);return s&&id(request)?{scope:s,request,id:key(s,request)}:null;}
  function stored(raw:unknown,k:ReturnType<typeof scopeKey>){
   if(raw===undefined)return undefined;
   if(!k||!plain(raw)||!keys(raw,['id','record'])||raw.id!==k.id)return null;
   return raw.record;
  }
  return {
   close:()=>db.close(),
   async read(scope:unknown,request:unknown,now:unknown):Promise<PackingLocalResult>{
    const k=scopeKey(scope,request);if(!k||!time(now))return result('invalid');
    return transaction('readonly',(store,done,guard)=>{const r=store.get(k.id);r.onsuccess=guard(()=>done(viewPackingLocalRecord(stored(r.result,k),k.scope,k.request,now)));},result('unavailable'));
   },
   async change(scope:unknown,request:unknown,expected:unknown,now:unknown,change:unknown):Promise<PackingLocalResult>{
    const k=scopeKey(scope,request);if(!k||!time(now))return result('invalid');
    // Reject invalid input before opening a transaction, without trusting it as
    // proof of the current persisted revision or phase.
    const frozen=parseChange(change);if(!frozen)return result('invalid');
    return transaction('readwrite',(store,done,guard)=>{
     const count=store.count();count.onsuccess=guard(()=>{
      if(count.result>MAX_RECORDS){done(result('unavailable'));return;}
      const r=store.get(k.id);r.onsuccess=guard(()=>{
       const before=stored(r.result,k),next=changePackingLocalRecord(before,k.scope,k.request,expected,now,frozen);
       if(!next.record||!['editing','fenced'].includes(next.mode)||next.record.revision===(parsePackingLocalRecord(before)?.revision??0)){done(next);return;}
       if(before===undefined&&count.result>=MAX_RECORDS){done(result('unavailable'));return;}
       const write=store.put({id:k.id,record:next.record});write.onsuccess=guard(()=>done(next));
      });
     });
    },result('unavailable'));
   },
   async handoff(scope:unknown,request:unknown,expected:unknown,now:unknown,text:unknown):Promise<PackingLocalHandoff>{
    const blocked:PackingLocalHandoff={authority:'local_hint_only',mode:'blocked'},k=scopeKey(scope,request),frozen=parseText(text);
    if(!k||!time(now)||!frozen||!Number.isSafeInteger(expected)||Number(expected)<1||Number(expected)>=MAX_REVISION)return blocked;
    return transaction('readwrite',(store,done,guard)=>{
     const count=store.count();count.onsuccess=guard(()=>{
      if(count.result>MAX_RECORDS)return;
      const read=store.get(k.id);read.onsuccess=guard(()=>{
       const next=fencePackingLocalHandoff(stored(read.result,k),k.scope,k.request,expected,now,frozen);
       if(next.mode!=='handoff-fenced'){done(blocked);return;}
       const write=store.put({id:k.id,record:next.record});write.onsuccess=guard(()=>done(next));
      });
     });
    },blocked);
   },
   async list(scope:unknown,now:unknown){
    const s=parsePackingLocalScope(scope);if(!s||!time(now))return {authority:'local_hint_only' as const,mode:'invalid' as const,items:[]};
    return transaction<{authority:'local_hint_only';mode:'ready'|'unavailable'|'invalid';items:{request:string;revision:number;mode:string}[]}>('readonly',(store,done,guard)=>{
     const count=store.count();count.onsuccess=guard(()=>{
      if(count.result>MAX_RECORDS)return;
      const r=store.getAll();r.onsuccess=guard(()=>{
       const items=[];
       for(const row of r.result){
        if(!plain(row)||!keys(row,['id','record']))return;
        const record=parsePackingLocalRecord(row.record);if(!record||row.id!==key(record.scope,record.request))return;
        if(sameScope(s,record.scope)){
         const view=viewPackingLocalRecord(record,s,record.request,now);if(view.mode==='unavailable'||view.mode==='invalid')return;
         items.push({request:record.request,revision:record.revision,mode:view.mode});
        }
       }
       done({authority:'local_hint_only',mode:'ready',items:items.sort((a,b)=>a.request.localeCompare(b.request))});
      });
     });
    },{authority:'local_hint_only',mode:'unavailable',items:[]});
   }
  };
 }catch{return null;}
}
