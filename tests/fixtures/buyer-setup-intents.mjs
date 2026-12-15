import {setupFixture,setupId} from './buyer-account-setup.mjs';
export function setupIntentFixture(status='prepared'){
 const f=setupFixture(),intent={id:setupId(11),owner_tenant_id:f.result.owner_tenant_id,actor_user_id:f.result.actor_user_id,request_id:f.result.request_id,audit_id:setupId(12),
  input:f.input,context:f.context,review:f.review,created_at:'2026-10-18T10:00:30.000001Z',terminal:null};
 if(status==='saved')intent.terminal={status,audit_id:f.result.audit_id,setup_event_id:f.result.setup_event_id,reason:null,result:f.result,created_at:f.result.recorded_at};
 if(status==='abandoned')intent.terminal={status,audit_id:setupId(13),setup_event_id:null,reason:'Fictional deliberate abandonment',result:null,created_at:'2026-10-18T10:01:00.000003Z'};
 return{...f,intent,lookup:{owner_tenant_id:intent.owner_tenant_id,actor_user_id:intent.actor_user_id,request_id:intent.request_id,read_only:true,intent}};
}

