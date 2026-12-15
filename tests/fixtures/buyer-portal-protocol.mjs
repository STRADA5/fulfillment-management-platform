// Explicitly opt-in fictional browser transport. Never installed in the app,
// and never used as evidence of database authorization or transaction behavior.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {portalIntentFixture} from './buyer-portal-intents.mjs';
import {portalSettingsId} from './buyer-portal-settings.mjs';
const copy=x=>JSON.parse(JSON.stringify(x));
export function buyerPortalProtocol({owner,actor}){
 const source=portalIntentFixture(),context=copy(source.context),drafts=new Map();Object.assign(context,{owner_tenant_id:owner,reviewing_actor_id:actor});context.portal.tenant_id=owner;context.pricing.approved_by=actor;
 const lookup=key=>({owner_tenant_id:owner,actor_user_id:actor,request_id:key,read_only:true,intent:drafts.get(key)?.intent??null});
 const proof=r=>({owner_tenant_id:owner,actor_user_id:actor,request_id:r.request_id,read_only:true,event:{id:r.settings_event_id,owner_tenant_id:owner,actor_user_id:actor,request_id:r.request_id,audit_id:r.audit_id,
  portal_version_after:r.portal_version_after,input:r.input,context:r.context,review:r.review,after_image:r.after_image,result:r,created_at:r.recorded_at}});
 const fail=code=>({data:{code,message:'Fictional portal transport condition'},status:409});
 return{handle(name,p){
  if(!['read_fulfillment_buyer_portal_settings_context','read_fulfillment_buyer_portal_settings_intent','register_fulfillment_buyer_portal_settings_intent','list_fulfillment_buyer_portal_settings_intents','confirm_fulfillment_buyer_portal_settings','read_fulfillment_buyer_portal_settings','abandon_fulfillment_buyer_portal_settings_intent'].includes(name))return null;
  if(p.p_owner!==owner)return fail('42501');
  if(name==='read_fulfillment_buyer_portal_settings_context')return{data:copy(context),status:200};
  if(name==='list_fulfillment_buyer_portal_settings_intents')return{data:{owner_tenant_id:owner,actor_user_id:actor,read_only:true,items:[...drafts.values()].map(d=>({id:d.intent.id,request_id:d.intent.request_id,name:d.intent.input.name,status:d.intent.terminal?.status??'prepared',created_at:d.intent.created_at})).sort((a,b)=>a.id.localeCompare(b.id)),next_cursor:null},status:200};
  const key=p.p_request,draft=drafts.get(key);
  if(name==='read_fulfillment_buyer_portal_settings_intent'){if(key===portalSettingsId(991))return fail('40001');if(draft?.denyDraftProof){draft.denyDraftProof=false;return fail('42501');}return{data:copy(lookup(key)),status:200};}
  if(name==='read_fulfillment_buyer_portal_settings'){
   if(draft?.denyCoreProof){draft.denyCoreProof=false;return fail('42501');}
   if(key===portalSettingsId(991))return fail('40001');
   return{data:draft?.intent.terminal?.status==='saved'?copy(proof(draft.intent.terminal.result)):{owner_tenant_id:owner,actor_user_id:actor,request_id:key,read_only:true,event:null},status:200};
  }
  if(name==='register_fulfillment_buyer_portal_settings_intent'){
   if(draft){assert.deepEqual(p.p_input,draft.intent.input);assert.deepEqual(p.p_context,draft.intent.context);assert.deepEqual(p.p_review,draft.intent.review);if(draft.lostDraft&&!draft.staleDraft){draft.staleDraft=true;return fail('40001');}return{data:copy(lookup(key)),status:200};}
   assert.deepEqual(p.p_context,context);const intent={id:randomUUID(),owner_tenant_id:owner,actor_user_id:actor,request_id:key,audit_id:randomUUID(),input:copy(p.p_input),context:copy(p.p_context),review:copy(p.p_review),created_at:source.intent.created_at,terminal:null};
   drafts.set(key,{intent,lostDraft:p.p_input.name.includes('lost draft'),lostChange:p.p_input.name.includes('lost change'),denyDraftProof:p.p_input.name.includes('lost draft'),staleDraft:false,staleChange:false,denyCoreProof:false});return{data:copy(lookup(key)),status:200};
  }
  if(!draft)return fail('23514');
  if(name==='abandon_fulfillment_buyer_portal_settings_intent'){
   if(draft.intent.terminal?.status==='saved')return fail('23514');if(!draft.intent.terminal)draft.intent.terminal={status:'abandoned',audit_id:randomUUID(),settings_event_id:null,reason:p.p_reason,result:null,created_at:source.result.recorded_at};return{data:copy(lookup(key)),status:200};
  }
  assert.deepEqual(p.p_input,draft.intent.input);assert.deepEqual(p.p_context,draft.intent.context);assert.deepEqual(p.p_review,draft.intent.review);
  if(draft.intent.terminal?.status==='abandoned')return fail('23514');
  if(draft.intent.terminal?.status==='saved'){if(draft.lostChange&&!draft.staleChange){draft.staleChange=true;return fail('40001');}return{data:{...copy(draft.intent.terminal.result),replayed:true},status:200};}
  const r=copy(source.result);Object.assign(r,{owner_tenant_id:owner,actor_user_id:actor,request_id:key,settings_event_id:randomUUID(),audit_id:randomUUID(),input:copy(p.p_input),context:copy(context),review:copy(p.p_review),after_image:{tenant_id:owner,...p.p_input}});
  draft.intent.terminal={status:'saved',audit_id:r.audit_id,settings_event_id:r.settings_event_id,reason:null,result:r,created_at:r.recorded_at};draft.denyCoreProof=draft.lostChange;return{data:copy(r),status:200};
 }};
}

