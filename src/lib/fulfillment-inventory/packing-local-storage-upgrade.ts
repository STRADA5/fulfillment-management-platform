import {planPackingLocalPartition} from './packing-local-partition-plan';

export type PackingLocalStorageUpgrade=
 |{authority:'local_hint_only';mode:'unavailable'}
 |{authority:'local_hint_only';mode:'upgraded';fromVersion:0|1;toVersion:2;editing:number;fences:number};
const DB='strada-packing-local-v1',DRAFTS='drafts',FENCES='fences';
const unavailable=():PackingLocalStorageUpgrade=>({authority:'local_hint_only',mode:'unavailable'});
const layout=(store:IDBObjectStore)=>store.keyPath==='id'&&!store.autoIncrement&&store.indexNames.length===0;

// STAGED ONLY. No app entry imports/calls this. An explicit factory is required;
// there is no global browser fallback or automatic opening at import/render.
// Acknowledges only this upgrade transaction, NOT usable v2 access, packing,
// registration, stock, server proof or authorization to replay an operation.
// Do not connect until the separate dual-store accessor/discovery is verified.
export async function stagePackingLocalStorageUpgrade(factory:IDBFactory):Promise<PackingLocalStorageUpgrade>{
 try{
  if(!factory||typeof factory.open!=='function')return unavailable();
  return await new Promise<PackingLocalStorageUpgrade>(resolve=>{
   let finished=false,failed=false,committed=false;
   let opened:IDBDatabase|null=null,transaction:IDBTransaction|null=null,receipt:PackingLocalStorageUpgrade|null=null;
   const finish=(value:PackingLocalStorageUpgrade)=>{if(!finished){finished=true;resolve(value);}};
   const fail=()=>{
    failed=true;
    try{transaction?.abort();}catch{}
    try{opened?.close();}catch{}
    finish(unavailable());
   };
   const guard=(fn:()=>void)=>()=>{try{fn();}catch{fail();}};
   const request=factory.open(DB,2);
   request.onerror=request.onblocked=fail;
   request.onupgradeneeded=event=>{
    try{
     opened=request.result;transaction=request.transaction;
     const db=opened,tx=transaction;
     // An open that already failed/was blocked can still reach this callback.
     // Abort BEFORE creating stores or moving records; it must not upgrade later.
     if(failed||event.newVersion!==2||!tx||tx.mode!=='versionchange'||tx.db!==db||db.name!==DB||db.version!==2){fail();return;}
     tx.onabort=tx.onerror=fail;
     tx.oncomplete=()=>{if(!failed&&receipt)committed=true;else fail();};
     db.onversionchange=()=>db.close();
     if(event.oldVersion===0){
      if(db.objectStoreNames.length!==0){fail();return;}
      db.createObjectStore(DRAFTS,{keyPath:'id'});db.createObjectStore(FENCES,{keyPath:'id'});
      receipt={authority:'local_hint_only',mode:'upgraded',fromVersion:0,toVersion:2,editing:0,fences:0};return;
     }
     if(event.oldVersion!==1||db.objectStoreNames.length!==1||!db.objectStoreNames.contains(DRAFTS)){fail();return;}
     const drafts=tx.objectStore(DRAFTS);if(!layout(drafts)){fail();return;}
     const count=drafts.count();
     count.onsuccess=guard(()=>{
      if(!Number.isSafeInteger(count.result)||count.result<0||count.result>64){fail();return;}
      const read=drafts.getAll();
      read.onsuccess=guard(()=>{
       if(!Array.isArray(read.result)||read.result.length!==count.result){fail();return;}
       // Derive the complete plan inside this native versionchange transaction.
       // Never accept an outside/stale plan, trim rows or discard expired text.
       const plan=planPackingLocalPartition(read.result);if(plan.mode!=='partition'){fail();return;}
       const fences=db.createObjectStore(FENCES,{keyPath:'id'});
       receipt={authority:'local_hint_only',mode:'upgraded',fromVersion:1,toVersion:2,editing:plan.editing.length,fences:plan.fences.length};
       for(const row of plan.fences){
        // add, not upsert: a collision aborts. Removal is only the old physical
        // copy in THIS transaction; the permanent fence survives in full.
        const add=fences.add(row);
        add.onsuccess=guard(()=>{drafts.delete(row.id);});
       }
      });
     });
    }catch{fail();}
   };
   request.onsuccess=()=>{
    try{
     opened=request.result;
     // Existing v2 opens are deliberately NOT a second upgrade acknowledgment.
     // Supporting ordinary v2 reads/writes is a separate, unconnected adapter.
     if(failed||!committed||!receipt||opened.name!==DB||opened.version!==2||opened.objectStoreNames.length!==2||
      !opened.objectStoreNames.contains(DRAFTS)||!opened.objectStoreNames.contains(FENCES))finish(unavailable());
     else finish(receipt);
    }catch{fail();}finally{try{opened?.close();}catch{}}
   };
  });
 }catch{return unavailable();}
}
