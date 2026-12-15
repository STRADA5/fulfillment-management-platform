import {portalSettingsFixture,portalSettingsId} from './buyer-portal-settings.mjs';
export function portalIntentFixture(status='prepared'){
 const f=portalSettingsFixture(),intent={id:portalSettingsId(6),owner_tenant_id:f.result.owner_tenant_id,actor_user_id:f.result.actor_user_id,
  request_id:f.result.request_id,audit_id:portalSettingsId(7),input:f.input,context:f.context,review:f.review,
  created_at:'2026-10-18T11:00:59.000001Z',terminal:null};
 if(status==='saved')intent.terminal={status,audit_id:f.result.audit_id,settings_event_id:f.result.settings_event_id,reason:null,result:f.result,created_at:f.result.recorded_at};
 if(status==='abandoned')intent.terminal={status,audit_id:portalSettingsId(8),settings_event_id:null,reason:'Fictional deliberate abandonment',result:null,created_at:f.result.recorded_at};
 return{...f,intent,lookup:{owner_tenant_id:intent.owner_tenant_id,actor_user_id:intent.actor_user_id,request_id:intent.request_id,read_only:true,intent}};
}

