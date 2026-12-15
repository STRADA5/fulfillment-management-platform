// Explicit opt-in fictional browser transport, never installed in production.
// This checks the compiled UI protocol, not database authority/transactions.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {sourceIntentFixture} from './buyer-source-intents.mjs';
import {sourceId} from './buyer-account-source.mjs';
const copy=x=>JSON.parse(JSON.stringify(x));
export function buyerSourceProtocol({owner,actor,account}){
 const source=sourceIntentFixture(),context=copy(source.context),drafts=new Map();Object.assign(context,{owner_tenant_id:owner,reviewing_actor_id:actor});Object.assign(context.account,{id:account,tenant_id:owner});context.current_source.client_tenant_id=owner;
 const lookup=key=>({owner_tenant_id:owner,account_id:account,actor_user_id:actor,request_id:key,read_only:true,intent:drafts.get(key)?.intent??null});
 const proof=r=>({owner_tenant_id:owner,account_id:account,actor_user_id:actor,request_id:r.request_id,read_only:true,event:{id:r.source_event_id,owner_tenant_id:owner,account_id:account,actor_user_id:actor,request_id:r.request_id,audit_id:r.audit_id,
  account_version_after:r.account_version_after,input:r.input,context:r.context,review:r.review,after_image:r.after_image,result:r,created_at:r.recorded_at}});
 const fail=code=>({data:{code,message:'Fictional source transport condition'},status:409});
 return{locations:()=>[context.current_source,context.target_source].map(s=>({id:s.id,name:s.name})),handle(name,p){
  if(!['read_fulfillment_buyer_account_source_context','read_fulfillment_buyer_account_source_intent','register_fulfillment_buyer_account_source_intent','list_fulfillment_buyer_account_source_intents','confirm_fulfillment_buyer_account_source','read_fulfillment_buyer_account_source','abandon_fulfillment_buyer_account_source_intent'].includes(name))return null;
  if(p.p_owner!==owner||(p.p_account??p.p_input?.account_id)!==account)return fail('42501');
  if(name==='read_fulfillment_buyer_account_source_context')return p.p_location===context.target_source.id?{data:copy(context),status:200}:fail('23514');
  if(name==='list_fulfillment_buyer_account_source_intents')return{data:{owner_tenant_id:owner,account_id:account,actor_user_id:actor,read_only:true,items:[...drafts.values()].map(d=>({id:d.intent.id,request_id:d.intent.request_id,name:d.intent.context.account.name,status:d.intent.terminal?.status??'prepared',created_at:d.intent.created_at})).sort((a,b)=>a.id.localeCompare(b.id)),next_cursor:null},status:200};
  const key=p.p_request,draft=drafts.get(key);
  if(name==='read_fulfillment_buyer_account_source_intent'){if(key===sourceId(991))return fail('40001');if(draft?.denyDraftProof){draft.denyDraftProof=false;return fail('42501');}return{data:copy(lookup(key)),status:200};}
  if(name==='read_fulfillment_buyer_account_source'){
   if(draft?.denyCoreProof){draft.denyCoreProof=false;return fail('42501');}if(key===sourceId(991))return fail('40001');
   return{data:draft?.intent.terminal?.status==='saved'?copy(proof(draft.intent.terminal.result)):{owner_tenant_id:owner,account_id:account,actor_user_id:actor,request_id:key,read_only:true,event:null},status:200};
  }
  if(name==='register_fulfillment_buyer_account_source_intent'){
   if(draft){assert.deepEqual(p.p_input,draft.intent.input);assert.deepEqual(p.p_context,draft.intent.context);assert.deepEqual(p.p_review,draft.intent.review);if(draft.lostDraft&&!draft.staleDraft){draft.staleDraft=true;return fail('40001');}return{data:copy(lookup(key)),status:200};}
   assert.deepEqual(p.p_context,context);const intent={id:randomUUID(),owner_tenant_id:owner,account_id:account,actor_user_id:actor,request_id:key,audit_id:randomUUID(),input:copy(p.p_input),context:copy(p.p_context),review:copy(p.p_review),created_at:source.intent.created_at,terminal:null};
   drafts.set(key,{intent,lostDraft:p.p_review.reference.includes('lost draft'),lostChange:p.p_review.reference.includes('lost change'),denyDraftProof:p.p_review.reference.includes('lost draft'),staleDraft:false,staleChange:false,denyCoreProof:false});return{data:copy(lookup(key)),status:200};
  }
  if(!draft)return fail('23514');
  if(name==='abandon_fulfillment_buyer_account_source_intent'){
   if(draft.intent.terminal?.status==='saved')return fail('23514');if(!draft.intent.terminal)draft.intent.terminal={status:'abandoned',audit_id:randomUUID(),source_event_id:null,reason:p.p_reason,result:null,created_at:source.result.recorded_at};return{data:copy(lookup(key)),status:200};
  }
  assert.deepEqual(p.p_input,draft.intent.input);assert.deepEqual(p.p_context,draft.intent.context);assert.deepEqual(p.p_review,draft.intent.review);
  if(draft.intent.terminal?.status==='abandoned')return fail('23514');
  if(draft.intent.terminal?.status==='saved'){if(draft.lostChange&&!draft.staleChange){draft.staleChange=true;return fail('40001');}return{data:{...copy(draft.intent.terminal.result),replayed:true},status:200};}
  const r=copy(source.result);Object.assign(r,{owner_tenant_id:owner,account_id:account,actor_user_id:actor,request_id:key,source_event_id:randomUUID(),audit_id:randomUUID(),input:copy(p.p_input),context:copy(context),review:copy(p.p_review),after_image:{...context.account,fulfillment_location_id:p.p_input.fulfillment_location_id,commercial_version:context.account.commercial_version+1}});
  draft.intent.terminal={status:'saved',audit_id:r.audit_id,source_event_id:r.source_event_id,reason:null,result:r,created_at:r.recorded_at};draft.denyCoreProof=draft.lostChange;return{data:copy(r),status:200};
 }};
}

