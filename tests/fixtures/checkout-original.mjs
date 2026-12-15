import {mixedKitOrderFixture} from './mixed-kit-order.mjs';
export const observed='2026-10-24T13:40:00.123456Z';
export function canonicalRead(document){return {account_id:document.account_id,actor_user_id:document.actor_user_id,request_id:document.request_id,read_only:true,observed_at:observed,intent:document.request?.base_intent??null};}
export function checkoutOriginalFixture(kind='mixed',submitted=false){
 const f=mixedKitOrderFixture(submitted),mixed=kind==='mixed'?f.read:{...f.read,request:null},canonical=canonicalRead(f.read);
 if(kind==='unknown')canonical.intent=null;
 const read={...f.identity,read_only:true,kind,...(kind==='mixed'?{document:mixed}:kind==='standard'?{document:canonical}:{})};
 return {...f,canonical,mixed,original:read};
}

