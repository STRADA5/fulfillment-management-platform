import {sourceFixture,sourceId} from './buyer-account-source.mjs';
export function sourceIntentFixture(status='prepared'){
 const f=sourceFixture(),intent={id:sourceId(11),owner_tenant_id:f.result.owner_tenant_id,account_id:f.result.account_id,actor_user_id:f.result.actor_user_id,
  request_id:f.result.request_id,audit_id:sourceId(12),input:f.input,context:f.context,review:f.review,created_at:'2026-10-19T00:59:59.000001Z',terminal:null};
 if(status==='saved')intent.terminal={status,audit_id:f.result.audit_id,source_event_id:f.result.source_event_id,reason:null,result:f.result,created_at:f.result.recorded_at};
 if(status==='abandoned')intent.terminal={status,audit_id:sourceId(13),source_event_id:null,reason:'Fictional deliberate abandonment',result:null,created_at:f.result.recorded_at};
 return{...f,intent,lookup:{owner_tenant_id:intent.owner_tenant_id,account_id:intent.account_id,actor_user_id:intent.actor_user_id,request_id:intent.request_id,read_only:true,intent}};
}

