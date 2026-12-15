import {planPackingLocalPartition} from './packing-local-partition-plan';
import {preparePackingLocalRetirement,parsePackingLocalRetirementReview,reviewPackingLocalRetirement,retirePackingLocalRecord,blockedPackingLocalRetirement,type PackingLocalRetirementResult} from './packing-local-retirement-plan';
import type {PackingLocalRecord} from './packing-local-journal';

const DB='strada-packing-local-v1',DRAFTS='drafts',FENCES='fences';
const layout=(s:IDBObjectStore)=>s.keyPath==='id'&&!s.autoIncrement&&s.indexNames.length===0;
// STAGED ONLY: no app consumer, SDK authority, implicit preparation, automatic
// expiry cleanup or fallback. Certificate shape alone never authorizes activation.
export async function openPackingLocalRetirementStorage(factory:IDBFactory){
 let opened:IDBDatabase|null=null,closed=false,ready=false;
 const close=()=>{if(closed)return;closed=true;try{opened?.close();}catch{}};
 try{
  if(!factory||typeof factory.open!=='function')return null;
  const db=await new Promise<IDBDatabase|null>(resolve=>{
   let finished=false,failed=false;
   const fail=()=>{failed=true;close();if(!finished){finished=true;resolve(null);}};
   const request=factory.open(DB,2);request.onerror=request.onblocked=fail;
   request.onupgradeneeded=()=>{try{request.transaction?.abort();}catch{}fail();};
   request.onsuccess=()=>{
    try{
     opened=request.result;
     if(failed||closed){opened.close();return;}
     if(opened.name!==DB||opened.version!==2||opened.objectStoreNames.length!==2||!opened.objectStoreNames.contains(DRAFTS)||!opened.objectStoreNames.contains(FENCES)){fail();return;}
     opened.onversionchange=close;
     const tx=opened.transaction([DRAFTS,FENCES],'readonly');tx.onerror=tx.onabort=fail;
     tx.oncomplete=()=>{if(failed||closed){fail();return;}if(!finished){finished=true;resolve(opened);}};
     if(!layout(tx.objectStore(DRAFTS))||!layout(tx.objectStore(FENCES))){tx.abort();fail();}
    }catch{fail();}
   };
  });
  if(!db)return null;
  type Prepared=NonNullable<ReturnType<typeof preparePackingLocalRetirement>>;
  const transaction=(mode:IDBTransactionMode,prepared:Prepared,compute:(record:PackingLocalRecord)=>PackingLocalRetirementResult):Promise<PackingLocalRetirementResult>=>new Promise(resolve=>{
   let output=blockedPackingLocalRetirement();
   if(closed){resolve(output);return;}
   try{
    const tx=db.transaction([DRAFTS,FENCES],mode),drafts=tx.objectStore(DRAFTS),fences=tx.objectStore(FENCES);
    tx.oncomplete=()=>resolve(closed?blockedPackingLocalRetirement():output);
    tx.onerror=tx.onabort=()=>resolve(blockedPackingLocalRetirement());
    const guard=(fn:()=>void)=>()=>{try{fn();}catch{try{tx.abort();}catch{resolve(blockedPackingLocalRetirement());}}};
    if(!layout(drafts)||!layout(fences)){tx.abort();return;}
    const s=prepared.seed.scope,id=JSON.stringify([s.reviewer,s.client,s.order,s.custodian,s.location,prepared.seed.request]),count=drafts.count();
    count.onsuccess=guard(()=>{
     if(!Number.isSafeInteger(count.result)||count.result<0||count.result>64)return;
     const d=drafts.get(id),f=fences.get(id);let left=2;
     const compare=guard(()=>{
      if(--left!==0)return;
      if(d.result===undefined||f.result!==undefined)return;
      const plan=planPackingLocalPartition([d.result]);
      if(plan.mode!=='partition'||plan.editing.length!==1||plan.fences.length!==0||plan.editing[0].id!==id)return;
      const next=compute(plan.editing[0].record);
      if(next.mode!=='retired'){output=next;return;}
      if(mode!=='readwrite'){tx.abort();return;}
      const add=fences.add({id,record:next.record});
      add.onsuccess=guard(()=>{const remove=drafts.delete(id);remove.onsuccess=guard(()=>{output=next;});});
     });d.onsuccess=f.onsuccess=compare;
    });
   }catch{resolve(blockedPackingLocalRetirement());}
  });
  ready=true;
  return {authority:'local_hint_only' as const,close,
   async review(scope:unknown,request:unknown,now:unknown,certificate:unknown):Promise<PackingLocalRetirementResult>{
    try{const p=preparePackingLocalRetirement(scope,request,now,certificate);return p?await transaction('readonly',p,r=>reviewPackingLocalRetirement(r,p.seed.scope,p.seed.request,now,p.closure)):blockedPackingLocalRetirement();}catch{return blockedPackingLocalRetirement();}
   },
   async retire(scope:unknown,request:unknown,now:unknown,certificate:unknown,review:unknown,consent:unknown):Promise<PackingLocalRetirementResult>{
    try{
     if(consent!==true)return blockedPackingLocalRetirement();
     const p=preparePackingLocalRetirement(scope,request,now,certificate),expected=parsePackingLocalRetirementReview(review);
     return p&&expected?await transaction('readwrite',p,r=>retirePackingLocalRecord(r,p.seed.scope,p.seed.request,now,p.closure,expected,true)):blockedPackingLocalRetirement();
    }catch{return blockedPackingLocalRetirement();}
   }
  };
 }catch{return null;}finally{if(!ready)close();}
}
