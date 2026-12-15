import {changePackingLocalRecord,fencePackingLocalHandoff,type PackingLocalRecord,type PackingLocalResult,type PackingLocalHandoff} from './packing-local-journal';
import {planPackingLocalPartition} from './packing-local-partition-plan';

const DB='strada-packing-local-v1',DRAFTS='drafts',FENCES='fences';
const unavailable=():PackingLocalResult=>({authority:'local_hint_only',mode:'unavailable'});
const blocked=():PackingLocalHandoff=>({authority:'local_hint_only',mode:'blocked'});
const layout=(s:IDBObjectStore)=>s.keyPath==='id'&&!s.autoIncrement&&s.indexNames.length===0;
type Write={kind:'edit'|'fence';record:PackingLocalRecord};

// STAGED ONLY: explicit factory, no creation/migration/discovery or app consumer.
// This persists local hints and one-shot fences, never server/packing authority.
export async function openPackingLocalV2Writer(factory:IDBFactory){
 try{
  if(!factory||typeof factory.open!=='function')return null;
  const db=await new Promise<IDBDatabase|null>(resolve=>{
   let finished=false,failed=false,opened:IDBDatabase|null=null;
   const fail=()=>{failed=true;try{opened?.close();}catch{}if(!finished){finished=true;resolve(null);}};
   const request=factory.open(DB,2);request.onerror=request.onblocked=fail;
   request.onupgradeneeded=()=>{try{request.transaction?.abort();}catch{}fail();};
   request.onsuccess=()=>{
    try{
     opened=request.result;
     if(failed||opened.name!==DB||opened.version!==2||opened.objectStoreNames.length!==2||!opened.objectStoreNames.contains(DRAFTS)||!opened.objectStoreNames.contains(FENCES)){fail();return;}
     opened.onversionchange=()=>{failed=true;opened?.close();};
     const tx=opened.transaction([DRAFTS,FENCES],'readonly');tx.onerror=tx.onabort=fail;
     tx.oncomplete=()=>{if(failed){fail();return;}if(!finished){finished=true;resolve(opened);}};
     if(!layout(tx.objectStore(DRAFTS))||!layout(tx.objectStore(FENCES))){tx.abort();fail();}
    }catch{fail();}
   };
  });
  if(!db)return null;
  function transaction<T>(frozen:PackingLocalRecord,compute:(before:PackingLocalRecord|undefined)=>{result:T;write?:Write},fallback:T):Promise<T>{
   return new Promise(resolve=>{
    let output=fallback;
    try{
     const tx=db!.transaction([DRAFTS,FENCES],'readwrite'),drafts=tx.objectStore(DRAFTS),fences=tx.objectStore(FENCES);
     tx.oncomplete=()=>resolve(output);tx.onerror=tx.onabort=()=>resolve(fallback);
     const guard=(fn:()=>void)=>()=>{try{fn();}catch{try{tx.abort();}catch{resolve(fallback);}}};
     if(!layout(drafts)||!layout(fences)){tx.abort();return;}
     const s=frozen.scope,id=JSON.stringify([s.reviewer,s.client,s.order,s.custodian,s.location,frozen.request]),count=drafts.count();
     count.onsuccess=guard(()=>{
      if(!Number.isSafeInteger(count.result)||count.result<0||count.result>64)return;
      const d=drafts.get(id),f=fences.get(id);let left=2;
      const ready=guard(()=>{
       if(--left!==0)return;
       if(d.result!==undefined&&f.result!==undefined)return;
       const raw=f.result===undefined?d.result:f.result;let before:PackingLocalRecord|undefined;
       if(raw!==undefined){
        const plan=planPackingLocalPartition([raw]);if(plan.mode!=='partition')return;
        const rows=f.result===undefined?plan.editing:plan.fences;
        if(rows.length!==1||rows[0].id!==id)return;before=rows[0].record;
       }
       const next=compute(before);
       if(!next.write){output=next.result;return;}
       if(next.write.kind==='edit'){
        if(before===undefined&&count.result>=64)return;
        const row={id,record:next.write.record};
        const save=before===undefined?drafts.add(row):drafts.put(row);
        save.onsuccess=guard(()=>{output=next.result;});return;
       }
       // add, never upsert: permanent fences are immutable. Move the old draft
       // only after add success and in this same serialized two-store commit.
       const add=fences.add({id,record:next.write.record});
       add.onsuccess=guard(()=>{const remove=drafts.delete(id);remove.onsuccess=guard(()=>{output=next.result;});});
      });
      d.onsuccess=f.onsuccess=ready;
     });
    }catch{resolve(fallback);}
   });
  }
  // Canonical parsing makes private copies before any asynchronous storage I/O.
  // Synthetic creation below validates input only; it is not persisted proof.
  function prepare(scope:unknown,request:unknown,expected:unknown,now:unknown,text:unknown,consent:unknown){
   const change={kind:'edit',consent,text},seed=changePackingLocalRecord(undefined,scope,request,null,now,change);
   if(seed.mode!=='editing'||!seed.record||changePackingLocalRecord(undefined,seed.record.scope,seed.record.request,expected,now,{kind:'edit',consent:true,text:seed.record.text}).mode==='invalid')return null;
   return seed.record;
  }
  return {
   close:()=>db.close(),
   async edit(scope:unknown,request:unknown,expected:unknown,now:unknown,text:unknown,consent:unknown):Promise<PackingLocalResult>{
    try{
     const frozen=prepare(scope,request,expected,now,text,consent);if(!frozen)return {authority:'local_hint_only',mode:'invalid'};
     return await transaction(frozen,before=>{
      const result=changePackingLocalRecord(before,frozen.scope,frozen.request,expected,now,{kind:'edit',consent:true,text:frozen.text});
      return {result,...(result.mode==='editing'&&result.record?{write:{kind:'edit' as const,record:result.record}}:{})};
     },unavailable());
    }catch{return unavailable();}
   },
   async handoff(scope:unknown,request:unknown,expected:unknown,now:unknown,text:unknown):Promise<PackingLocalHandoff>{
    try{
     const frozen=prepare(scope,request,expected,now,text,true);if(!frozen||expected===null)return blocked();
     return await transaction(frozen,before=>{
      const result=fencePackingLocalHandoff(before,frozen.scope,frozen.request,expected,now,frozen.text);
      return {result,...(result.mode==='handoff-fenced'&&result.record?{write:{kind:'fence' as const,record:result.record}}:{})};
     },blocked());
    }catch{return blocked();}
   }
  };
 }catch{return null;}
}
