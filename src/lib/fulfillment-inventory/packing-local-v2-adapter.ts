import {openPackingLocalV2Reader} from './packing-local-v2-reader';
import {openPackingLocalV2Writer} from './packing-local-v2-writer';
import {openPackingLocalV2Discovery,type PackingLocalPage} from './packing-local-v2-discovery';
import type {PackingLocalResult,PackingLocalHandoff} from './packing-local-journal';

const unavailable=():PackingLocalResult=>({authority:'local_hint_only',mode:'unavailable'});
const blocked=():PackingLocalHandoff=>({authority:'local_hint_only',mode:'blocked'});
const noPage=():PackingLocalPage=>({authority:'local_hint_only',mode:'unavailable',items:[],next:null});

// STAGED ONLY. Opens an already valid v2 database; never creates or migrates.
// No active client imports this. Migration consent and current server authority
// remain separate, and listPage must not be disguised as the old unpaged list.
export async function openPackingLocalV2Adapter(factory:IDBFactory,ranges:Pick<typeof IDBKeyRange,'bound'>){
 let reader:Awaited<ReturnType<typeof openPackingLocalV2Reader>>=null;
 let writer:Awaited<ReturnType<typeof openPackingLocalV2Writer>>=null;
 let discovery:Awaited<ReturnType<typeof openPackingLocalV2Discovery>>=null;
 let ready=false,closed=false;
 const close=()=>{
  if(closed)return;closed=true;
  for(const component of [reader,writer,discovery])try{component?.close();}catch{}
 };
 try{
  if(!factory||typeof factory.open!=='function'||!ranges||typeof ranges.bound!=='function')return null;
  reader=await openPackingLocalV2Reader(factory);if(!reader)return null;
  writer=await openPackingLocalV2Writer(factory);if(!writer)return null;
  discovery=await openPackingLocalV2Discovery(factory,ranges);if(!discovery)return null;
  const r=reader,w=writer,d=discovery;
  async function run<T>(operation:()=>Promise<T>,fallback:()=>T):Promise<T>{
   if(closed)return fallback();
   try{
    const result=await operation();
    // close() is not cancellation or proof of failure. A native transaction
    // may have committed; suppress the abandoned caller's acknowledgment, keep
    // its original key and require a new explicit read, never replay the write.
    return closed?fallback():result;
   }catch{return fallback();}
  }
  ready=true;
  return {
   authority:'local_hint_only' as const,version:2 as const,close,
   read:(...args:Parameters<typeof r.read>)=>run(()=>r.read(...args),unavailable),
   edit:(...args:Parameters<typeof w.edit>)=>run(()=>w.edit(...args),unavailable),
   handoff:(...args:Parameters<typeof w.handoff>)=>run(()=>w.handoff(...args),blocked),
   listPage:(...args:Parameters<typeof d.list>)=>run(()=>d.list(...args),noPage)
  };
 }catch{return null;}finally{if(!ready)close();}
}
