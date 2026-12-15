export const portalSettingsId=n=>`ac660000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export function portalSettingsFixture(){
 const owner=portalSettingsId(1),actor=portalSettingsId(2),input={slug:'fictional-reviewed',name:'Fictional reviewed portal',enabled:false};
 const context={owner_tenant_id:owner,reviewing_actor_id:actor,owner:{name:'Fictional seller',version:'1'},portal:{tenant_id:owner,slug:'fictional-before',name:'Fictional previous portal',enabled:true},
  portal_version:'9007199254740993',pricing:{mode:'organization_tier',approved_by:actor,reference:'Fictional existing pricing approval',created_at:'2026-10-18T11:00:00.000001Z'},pricing_version:'2'};
 const review={reference:'Fictional identity and availability review',identity_checked:true,availability_checked:true};
 const result={status:'buyer_portal_settings_saved',owner_tenant_id:owner,actor_user_id:actor,request_id:portalSettingsId(3),settings_event_id:portalSettingsId(4),audit_id:portalSettingsId(5),
  recorded_at:'2026-10-18T11:01:00.000002Z',input,context,review,after_image:{tenant_id:owner,...input},portal_version_after:'9007199254740994',
  historical:true,membership_changed:false,accounts_changed:false,inventory_changed:false,business_pricing_changed:false,payment_changed:false,replayed:false};
 const event={id:result.settings_event_id,owner_tenant_id:owner,actor_user_id:actor,request_id:result.request_id,audit_id:result.audit_id,portal_version_after:result.portal_version_after,input,context,review,after_image:result.after_image,result,created_at:result.recorded_at};
 return{input,context,review,result,proof:{owner_tenant_id:owner,actor_user_id:actor,request_id:result.request_id,read_only:true,event}};
}
export function portalSettingsForm(f=portalSettingsFixture()){
 const form=new FormData();for(const[k,v]of Object.entries({ownerTenantId:f.result.owner_tenant_id,requestId:f.result.request_id,input:JSON.stringify(f.input),context:JSON.stringify(f.context),reference:f.review.reference,identityChecked:'yes',availabilityChecked:'yes',reviewed:'yes'}))form.set(k,v);return form;
}

