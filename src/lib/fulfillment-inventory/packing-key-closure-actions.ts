'use server';
import {closeUnregisteredPackingKey} from './packing-key-closures';
import {parsePackingKeyClosureForm,verifiedPackingKeyClosure,retainPackingClosureUncertainty,type PackingKeyClosureState} from './packing-key-closure-contracts';
export async function closePackingRequestAction(previous:unknown,form:unknown):Promise<PackingKeyClosureState>{
 const q=parsePackingKeyClosureForm(form),retain=(next:PackingKeyClosureState)=>retainPackingClosureUncertainty(previous,next);
 if(!q)return retain({error:'Check the exact original request, enter a clean reason and acknowledge both closure limits.'});
 const unknown=()=>retain({uncertain:true,error:'Request closure outcome unverified. Keep the original request and reason unchanged. Retry only this closure or read original evidence; do not create a replacement scan.'});
 try{
  // The server-only boundary authenticates the reviewer before RPC, derives
  // current source and verifies a second independent immutable certificate.
  const result=await closeUnregisteredPackingKey(form as FormData),closed=verifiedPackingKeyClosure(result.closure,q,q.reason);
  return closed?{closed}:unknown();
 }catch{return unknown();}
}
