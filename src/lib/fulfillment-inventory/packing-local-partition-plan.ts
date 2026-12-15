import {parsePackingLocalRecord,type PackingLocalRecord} from './packing-local-journal';

type Row={id:string;record:PackingLocalRecord};
export type PackingLocalPartitionPlan=
 |{authority:'local_hint_only';mode:'blocked'}
 |{authority:'local_hint_only';mode:'partition';fromVersion:1;toVersion:2;editing:Row[];fences:Row[]};

// Staged migration prerequisite, NOT called by the journal or staff screens.
// Classify one complete, bounded v1 snapshot without opening storage, deleting
// anything, or deciding that an expired/unknown original is safe to discard.
// A future adapter must re-read/validate inside its atomic upgrade transaction;
// this detached plan is never authority to mutate a database or dispatch a scan.
export function planPackingLocalPartition(raw:unknown):PackingLocalPartitionPlan{
 const blocked: PackingLocalPartitionPlan={authority:'local_hint_only',mode:'blocked'};
 try{
  if(!Array.isArray(raw)||Object.getPrototypeOf(raw)!==Array.prototype||raw.length>64||Reflect.ownKeys(raw).length!==raw.length+1)return blocked;
  const editing:Row[]=[],fences:Row[]=[],seen=new Set<string>();
  for(let i=0;i<raw.length;i++){
   const descriptor=Object.getOwnPropertyDescriptor(raw,String(i));
   if(!descriptor||!('value'in descriptor))return blocked;
   const row:unknown=descriptor.value;
   if(!row||typeof row!=='object'||Array.isArray(row)||(Object.getPrototypeOf(row)!==Object.prototype&&Object.getPrototypeOf(row)!==null))return blocked;
   const names=Reflect.ownKeys(row),id=Object.getOwnPropertyDescriptor(row,'id'),record=Object.getOwnPropertyDescriptor(row,'record');
   if(names.length!==2||!id||!('value'in id)||!record||!('value'in record)||typeof id.value!=='string')return blocked;
   const r=parsePackingLocalRecord(record.value);if(!r)return blocked;
   const k=JSON.stringify([r.scope.reviewer,r.scope.client,r.scope.order,r.scope.custodian,r.scope.location,r.request]);
   if(id.value!==k||seen.has(k))return blocked;
   seen.add(k);
   (r.phase==='editing'?editing:fences).push({id:k,record:r});
  }
  // All fields/revisions/lifetimes survive verbatim; only physical placement
  // would differ. Fences remain permanent, text-free original-key tombstones.
  const sort=(a:Row,b:Row)=>a.id<b.id?-1:a.id>b.id?1:0;
  return {authority:'local_hint_only',mode:'partition',fromVersion:1,toVersion:2,editing:editing.sort(sort),fences:fences.sort(sort)};
 }catch{return blocked;}
}
