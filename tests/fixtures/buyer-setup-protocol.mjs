// Fictional local browser transport only; it cannot create real accounts/users.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setupIntentFixture} from './buyer-setup-intents.mjs';
import {setupId} from './buyer-account-setup.mjs';
const copy=x=>JSON.parse(JSON.stringify(x));
export const setupLocation=setupId(30);
export function buyerSetupProtocol({owner,actor}){
 const source=setupIntentFixture(),context=copy(source.context);context.owner_tenant_id=owner;context.reviewing_actor_id=actor;context.pricing.approved_by=actor;
 context.owner.name='Fictional setup business';context.source.id=setupLocation;context.source.name='Fictional setup store';const drafts=new Map();
 const lookup=(key)=>({owner_tenant_id:owner,actor_user_id:actor,request_id:key,read_only:true,intent:drafts.get(key)?.intent??null});
 const proof=r=>({owner_tenant_id:owner,actor_user_id:actor,request_id:r.request_id,read_only:true,event:{id:r.setup_event_id,owner_tenant_id:owner,account_id:r.account_id,actor_user_id:actor,
  request_id:r.request_id,audit_id:r.audit_id,input:r.input,context:r.context,review:r.review,after_image:r.after_image,result:r,created_at:r.recorded_at}});
 const fail=code=>({data:{code,message:'Fictional setup transport condition'},status:409});
 return{locations:()=>[{id:setupLocation,name:context.source.name}],handle(name,p){
  if(!['read_fulfillment_buyer_account_setup_context','register_fulfillment_buyer_setup_intent','read_fulfillment_buyer_setup_intent','list_fulfillment_buyer_setup_intents','confirm_fulfillment_buyer_account_setup','read_fulfillment_buyer_account_setup','abandon_fulfillment_buyer_setup_intent'].includes(name))return null;
  if(p.p_owner!==owner)return fail('42501');
  if(name==='read_fulfillment_buyer_account_setup_context')return p.p_location===setupLocation?{data:copy(context),status:200}:fail('42501');
  if(name==='list_fulfillment_buyer_setup_intents'){const items=[...drafts.values()].map(d=>({id:d.intent.id,request_id:d.intent.request_id,name:d.intent.input.name,status:d.intent.terminal?.status??'prepared',created_at:d.intent.created_at})).sort((a,b)=>a.id.localeCompare(b.id));return{data:{owner_tenant_id:owner,actor_user_id:actor,read_only:true,items,next_cursor:null},status:200};}
  const key=p.p_request,draft=drafts.get(key);
  if(name==='read_fulfillment_buyer_setup_intent'){
   if(key===setupId(991))return fail('40001');if(draft?.denyDraftProof){draft.denyDraftProof=false;return fail('42501');}return{data:copy(lookup(key)),status:200};
  }
  if(name==='read_fulfillment_buyer_account_setup'){
   if(draft?.denyCoreProof){draft.denyCoreProof=false;return fail('42501');}return{data:draft?.intent.terminal?.status==='saved'?copy(proof(draft.intent.terminal.result)):{owner_tenant_id:owner,actor_user_id:actor,request_id:key,read_only:true,event:null},status:200};
  }
  if(name==='register_fulfillment_buyer_setup_intent'){
   if(draft){assert.deepEqual(p.p_input,draft.intent.input);assert.deepEqual(p.p_context,draft.intent.context);assert.deepEqual(p.p_review,draft.intent.review);if(draft.lostDraft&&!draft.staleDraft){draft.staleDraft=true;return fail('40001');}return{data:copy(lookup(key)),status:200};}
   assert.deepEqual(p.p_context,context);const intent={id:randomUUID(),owner_tenant_id:owner,actor_user_id:actor,request_id:key,audit_id:randomUUID(),input:copy(p.p_input),context:copy(p.p_context),review:copy(p.p_review),created_at:source.intent.created_at,terminal:null};
   drafts.set(key,{intent,lostDraft:p.p_input.name.includes('lost draft'),lostCreation:p.p_input.name.includes('lost creation'),denyDraftProof:p.p_input.name.includes('lost draft'),staleDraft:false,staleCreation:false,denyCoreProof:false});return{data:copy(lookup(key)),status:200};
  }
  if(!draft)return fail('23514');
  if(name==='abandon_fulfillment_buyer_setup_intent'){
   if(draft.intent.terminal?.status==='saved')return fail('23514');if(!draft.intent.terminal)draft.intent.terminal={status:'abandoned',audit_id:randomUUID(),setup_event_id:null,reason:p.p_reason,result:null,created_at:'2026-10-18T10:01:00.000003Z'};
   return{data:copy(lookup(key)),status:200};
  }
  assert.deepEqual(p.p_input,draft.intent.input);assert.deepEqual(p.p_context,draft.intent.context);assert.deepEqual(p.p_review,draft.intent.review);
  if(draft.intent.terminal?.status==='abandoned')return fail('23514');
  if(draft.intent.terminal?.status==='saved'){if(draft.lostCreation&&!draft.staleCreation){draft.staleCreation=true;return fail('40001');}return{data:{...copy(draft.intent.terminal.result),replayed:true},status:200};}
  const r=copy(source.result),i=draft.intent.input;Object.assign(r,{owner_tenant_id:owner,actor_user_id:actor,request_id:key,account_id:randomUUID(),setup_event_id:randomUUID(),audit_id:randomUUID(),input:copy(i),context:copy(context),review:copy(draft.intent.review)});
  Object.assign(r.after_image,{id:r.account_id,customer_id:randomUUID(),address_id:randomUUID(),name:i.name,customer_email:i.email,shipping_cents:i.shipping_cents,tax_basis_points:i.tax_basis_points,pricing_tier:i.pricing_tier==='standard'?null:i.pricing_tier,fulfillment_location_id:setupLocation,
   address:{line1:i.line1,line2:i.line2||null,city:i.city,region:i.region,postal_code:i.postal_code,country:'US'}});
  draft.intent.terminal={status:'saved',audit_id:r.audit_id,setup_event_id:r.setup_event_id,reason:null,result:r,created_at:r.recorded_at};draft.denyCoreProof=draft.lostCreation;return{data:copy(r),status:200};
 }};
}

