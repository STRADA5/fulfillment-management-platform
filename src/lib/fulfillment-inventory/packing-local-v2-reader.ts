import {parsePackingLocalScope,viewPackingLocalRecord,type PackingLocalResult} from './packing-local-journal';
import {planPackingLocalPartition} from './packing-local-partition-plan';

const DB='strada-packing-local-v1',DRAFTS='drafts',FENCES='fences';
const unavailable=():PackingLocalResult=>({authority:'local_hint_only',mode:'unavailable'});
const layout=(store:IDBObjectStore)=>store.keyPath==='id'&&!store.autoIncrement&&store.indexNames.length===0;

// STAGED READ ONLY. Never creates/upgrades a database or performs a handoff.
// No app entry calls this. A local hint is not current source/actor/server proof.
// Ordinary v2 mutation and bounded discovery must be verified before activation.
export async function openPackingLocalV2Reader(factory:IDBFactory){
 try{
  if(!factory||typeof factory.open!=='function')return null;
  const db=await new Promise<IDBDatabase|null>(resolve=>{
   let finished=false,failed=false,opened:IDBDatabase|null=null;
   const fail=()=>{failed=true;try{opened?.close();}catch{}if(!finished){finished=true;resolve(null);}};
   const request=factory.open(DB,2);
   request.onerror=request.onblocked=fail;
   request.onupgradeneeded=()=>{
    // Even a previously blocked request can reach here later. Abort, including
    // version0 creation or version1 migration; opening is never upgrade consent.
    try{request.transaction?.abort();}catch{}fail();
   };
   request.onsuccess=()=>{
    try{
     opened=request.result;
     if(failed||opened.name!==DB||opened.version!==2||opened.objectStoreNames.length!==2||
      !opened.objectStoreNames.contains(DRAFTS)||!opened.objectStoreNames.contains(FENCES)){fail();return;}
     opened.onversionchange=()=>{failed=true;opened?.close();};
     const tx=opened.transaction([DRAFTS,FENCES],'readonly');
     tx.onerror=tx.onabort=fail;
     tx.oncomplete=()=>{if(failed){fail();return;}if(!finished){finished=true;resolve(opened);}};
     if(!layout(tx.objectStore(DRAFTS))||!layout(tx.objectStore(FENCES))){tx.abort();fail();}
    }catch{fail();}
   };
  });
  if(!db)return null;
  return {
   close:()=>db.close(),
   async read(scope:unknown,request:unknown,now:unknown):Promise<PackingLocalResult>{
    try{
     // Reuse the exact existing scope/key/time rules before storage I/O.
     const initial=viewPackingLocalRecord(undefined,scope,request,now),s=parsePackingLocalScope(scope);
     if(initial.mode==='invalid'||!s)return {authority:'local_hint_only',mode:'invalid'};
     const id=JSON.stringify([s.reviewer,s.client,s.order,s.custodian,s.location,request]);
     return await new Promise<PackingLocalResult>(resolve=>{
      let output=unavailable();
      try{
       const tx=db.transaction([DRAFTS,FENCES],'readonly');
       const fail=()=>resolve(unavailable());
       tx.onerror=tx.onabort=fail;tx.oncomplete=()=>resolve(output);
       const guard=(fn:()=>void)=>()=>{try{fn();}catch{try{tx.abort();}catch{fail();}}};
       const drafts=tx.objectStore(DRAFTS),fences=tx.objectStore(FENCES);
       if(!layout(drafts)||!layout(fences)){tx.abort();return;}
       const count=drafts.count();
       count.onsuccess=guard(()=>{
        if(!Number.isSafeInteger(count.result)||count.result<0||count.result>64)return;
        // Two exact-key reads in one snapshot. Never materialize the permanent
        // ledger or combine values from independently committed transactions.
        const d=drafts.get(id),f=fences.get(id);let left=2;
        const ready=guard(()=>{
         if(--left!==0)return;
         if(d.result!==undefined&&f.result!==undefined)return; // impossible dual copy
         const raw=f.result===undefined?d.result:f.result;
         if(raw===undefined){output=initial;return;}
         const plan=planPackingLocalPartition([raw]);if(plan.mode!=='partition')return;
         const rows=f.result===undefined?plan.editing:plan.fences;
         if(rows.length!==1||rows[0].id!==id)return; // wrong store/identity/phase
         output=viewPackingLocalRecord(rows[0].record,s,request,now);
        });
        d.onsuccess=f.onsuccess=ready;
       });
      }catch{resolve(unavailable());}
     });
    }catch{return unavailable();}
   }
  };
 }catch{return null;}
}
