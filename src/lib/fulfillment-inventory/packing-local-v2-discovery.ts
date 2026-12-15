import {parsePackingLocalScope,viewPackingLocalRecord} from './packing-local-journal';
import {planPackingLocalPartition} from './packing-local-partition-plan';

export type PackingLocalPage={authority:'local_hint_only';mode:'ready'|'invalid'|'unavailable';items:{request:string;revision:number;mode:'editing'|'fenced'|'expired'}[];next:string|null};
type Item=PackingLocalPage['items'][number]&{key:string};
const DB='strada-packing-local-v1',DRAFTS='drafts',FENCES='fences',PAGE=25,LOOKAHEAD=26;
const empty=(mode:'invalid'|'unavailable'):PackingLocalPage=>({authority:'local_hint_only',mode,items:[],next:null});
const layout=(s:IDBObjectStore)=>s.keyPath==='id'&&!s.autoIncrement&&s.indexNames.length===0;

// STAGED ONLY. No app consumer, creation, migration or storage/global fallback.
// Metadata is a local hint, not authentication or proof of a server operation.
export async function openPackingLocalV2Discovery(factory:IDBFactory,ranges:Pick<typeof IDBKeyRange,'bound'>){
 try{
  if(!factory||typeof factory.open!=='function'||!ranges||typeof ranges.bound!=='function')return null;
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
  return {
   close:()=>db.close(),
   async list(scope:unknown,now:unknown,after:unknown=null):Promise<PackingLocalPage>{
    try{
     const s=parsePackingLocalScope(scope);
     // Reuse the exact existing UUID/time rules without allocating a new key.
     if(!s||viewPackingLocalRecord(undefined,s,after===null?s.order:after,now).mode==='invalid')return empty('invalid');
     const prefix=JSON.stringify([s.reviewer,s.client,s.order,s.custodian,s.location]).slice(0,-1)+',';
     const start=after===null?prefix:prefix+JSON.stringify(after)+']';
     const range=ranges.bound(start,prefix+'\uffff',after!==null,false);
     return await new Promise<PackingLocalPage>(resolve=>{
      let output=empty('unavailable');
      try{
       const tx=db.transaction([DRAFTS,FENCES],'readonly'),drafts=tx.objectStore(DRAFTS),fences=tx.objectStore(FENCES);
       tx.oncomplete=()=>resolve(output);tx.onerror=tx.onabort=()=>resolve(empty('unavailable'));
       const guard=(fn:()=>void)=>()=>{try{fn();}catch{try{tx.abort();}catch{resolve(empty('unavailable'));}}};
       if(!layout(drafts)||!layout(fences)){tx.abort();return;}
       const count=drafts.count();
       count.onsuccess=guard(()=>{
        if(!Number.isSafeInteger(count.result)||count.result<0||count.result>64)return;
        const pages:Item[][]=[[],[]];let done=0;
        const complete=()=>{
         if(++done!==2)return;
         const merged=[...pages[0],...pages[1]].sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
         // Any dual copy encountered in this bounded snapshot is corruption,
         // never editable text selected in preference to a permanent fence.
         if(merged.some((r,i)=>i>0&&r.key===merged[i-1].key))return;
         const page=merged.slice(0,PAGE);
         output={authority:'local_hint_only',mode:'ready',items:page.map(({request,revision,mode})=>({request,revision,mode})),next:merged.length>PAGE?page[page.length-1].request:null};
        };
        for(const [index,store]of [drafts,fences].entries()){
         const request=store.openCursor(range,'next');
         request.onsuccess=guard(()=>{
          const cursor=request.result;if(!cursor){complete();return;}
          const plan=planPackingLocalPartition([cursor.value]);if(plan.mode!=='partition'){tx.abort();return;}
          const rows=index===0?plan.editing:plan.fences;
          if(rows.length!==1||typeof cursor.key!=='string'||cursor.key!==rows[0].id||!cursor.key.startsWith(prefix)||cursor.key<=start||
           pages[index].length>0&&cursor.key<=pages[index][pages[index].length-1].key){tx.abort();return;}
          const record=rows[0].record,view=viewPackingLocalRecord(record,s,record.request,now);
          if(view.mode!=='editing'&&view.mode!=='fenced'&&view.mode!=='expired'){tx.abort();return;}
          pages[index].push({key:cursor.key,request:record.request,revision:record.revision,mode:view.mode});
          if(pages[index].length===LOOKAHEAD){complete();return;}
          cursor.continue();
         });
        }
       });
      }catch{resolve(empty('unavailable'));}
     });
    }catch{return empty('unavailable');}
   }
  };
 }catch{return null;}
}
