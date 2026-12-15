export const id=n=>`ea620000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const stamp='2026-10-18T21:00:00.123456Z';
export const snapshot=()=>({owner_tenant_id:id(1),access_request_id:id(2),reviewing_actor_id:id(3),applicant_user_id:id(4),email:'applicant@example.test',requested_name:'Fictional applicant',status:'pending',review_version:'9007199254740993',member_active_before:null,
 portal:{slug:'fictional-approval',name:'Fictional portal',enabled:true},account:{id:id(5),name:'Fictional buyer account',customer_id:id(6),customer_email:'account@example.test',address_id:id(7),active:true,currency:'USD',commercial_version:2,shipping_cents:500,tax_basis_points:750,pricing_tier:'tier_2',fulfillment_location_id:id(8),address:{line1:'1 Fictional St',line2:null,city:'Reno',region:'NV',postal_code:'89501',country:'US'}}});
export const review=()=>({reference:'FICTIONAL-APPROVAL',identity_checked:true,account_checked:true,scope_checked:true});
export function result(s=snapshot(),r=review(),request=id(9)){
 return{status:'customer_access_approved',owner_tenant_id:s.owner_tenant_id,access_request_id:s.access_request_id,account_id:s.account.id,applicant_user_id:s.applicant_user_id,actor_user_id:s.reviewing_actor_id,request_id:request,approval_event_id:id(10),audit_id:id(11),review_version_before:s.review_version,review_version_after:String(BigInt(s.review_version)+BigInt(1)),recorded_at:stamp,snapshot:s,review:r,historical:true,staff_access_changed:false,inventory_changed:false,pricing_changed:false,payment_changed:false,replayed:false};
}
export function lookup(saved=result()){
 return JSON.parse(JSON.stringify({owner_tenant_id:saved.owner_tenant_id,access_request_id:saved.access_request_id,actor_user_id:saved.actor_user_id,request_id:saved.request_id,read_only:true,event:{id:saved.approval_event_id,owner_tenant_id:saved.owner_tenant_id,access_request_id:saved.access_request_id,account_id:saved.account_id,applicant_user_id:saved.applicant_user_id,actor_user_id:saved.actor_user_id,request_id:saved.request_id,review_version_before:saved.review_version_before,audit_id:saved.audit_id,snapshot:saved.snapshot,review:saved.review,result:{...saved,replayed:false},created_at:saved.recorded_at}}));
}
export function form(){const f=new FormData();for(const[k,v]of Object.entries({ownerTenantId:id(1),accessId:id(2),accountId:id(5),requestId:id(9),snapshot:JSON.stringify(snapshot()),reference:review().reference,identityChecked:'yes',accountChecked:'yes',scopeChecked:'yes',reviewed:'yes'}))f.set(k,v);return f;}

