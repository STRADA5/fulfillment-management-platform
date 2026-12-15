import {isDeepStrictEqual} from 'node:util';
import {mixedKitCartFixture} from './mixed-kit-cart.mjs';
import {mixedKitId as id} from './mixed-kit-minimum.mjs';
// Explicit opt-in UI/read protocol only. Never fabricate a registered request,
// confirmed order, reservation, payment or successful provider write. Genuine
// transaction/authority proof comes from the separate local PostgreSQL runner.
export function mixedKitCartScreenRuntime(actor){
 const f=mixedKitCartFixture();f.page.actor_user_id=actor;f.review.policy_context.current_context.actor_user_id=actor;
 const first=structuredClone(f.page),base=first.catalog[0];
 first.catalog.push(...Array.from({length:7},(_,n)=>({...base,id:id(60+n),batch_id:id(80+n)})));first.next_cursor=id(66);
 const second={...structuredClone(first),after:id(66),catalog:[{...base,id:id(70),batch_id:id(88)}],next_cursor:null};
 return {handle(name,args){
  if(args.p_account!==f.identity.account_id)return null;
  if(name==='read_mixed_kit_cart')return {data:args.p_after===null?first:args.p_after===id(66)?second:{...second,after:args.p_after,catalog:[]},status:200};
  if(name==='review_mixed_kit_order')return isDeepStrictEqual(args.p_input,f.review.input)?{data:f.review,status:200}:{data:{code:'40001',message:'Synthetic reviewed selection changed'},status:400};
  if(name==='register_mixed_kit_order')return {data:{code:'40001',message:'Synthetic registration deliberately unavailable; no write occurred in this protocol fixture'},status:400};
  if(name==='read_mixed_kit_order_request')return {data:{...f.identity,actor_user_id:actor,request_id:args.p_request,read_only:true,order_ready:false,request:null},status:200};
  return null;
 }};
}

