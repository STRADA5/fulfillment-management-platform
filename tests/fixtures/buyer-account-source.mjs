export const sourceId=n=>`ac680000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export function sourceFixture(){
 const owner=sourceId(1),actor=sourceId(2),account=sourceId(3),location=sourceId(4),old=sourceId(5),input={account_id:account,fulfillment_location_id:location};
 const before={id:account,tenant_id:owner,customer_id:sourceId(6),address_id:sourceId(7),name:'Fictional existing account',active:false,currency:'USD',commercial_version:3,shipping_cents:1200,tax_basis_points:725,pricing_tier:'tier_2',fulfillment_location_id:old};
 const context={owner_tenant_id:owner,reviewing_actor_id:actor,owner:{name:'Fictional owner',version:'1'},account:before,account_version:'9007199254740993',
  current_source:{id:old,name:'Fictional held store',status:'held',provider_id:null,client_tenant_id:owner,version:'4'},
  target_source:{id:location,name:'Fictional replacement store',provider_id:null,operator_tenant_id:null,relationship_id:null,versions:{location:'1',provider:null,operator:null,provider_service:null,relationship:null,service:null}}};
 const review={reference:'Fictional account/source/existing-order review',account_checked:true,source_checked:true,existing_orders_checked:true};
 const result={status:'buyer_account_source_saved',owner_tenant_id:owner,account_id:account,actor_user_id:actor,request_id:sourceId(8),source_event_id:sourceId(9),audit_id:sourceId(10),recorded_at:'2026-10-19T01:00:00.000001Z',
  input,context,review,after_image:{...before,fulfillment_location_id:location,commercial_version:4},account_version_after:'9007199254740994',historical:true,membership_changed:false,inventory_changed:false,existing_orders_changed:false,business_pricing_changed:false,portal_changed:false,payment_changed:false,replayed:false};
 const event={id:result.source_event_id,owner_tenant_id:owner,account_id:account,actor_user_id:actor,request_id:result.request_id,audit_id:result.audit_id,account_version_after:result.account_version_after,input,context,review,after_image:result.after_image,result,created_at:result.recorded_at};
 return{input,context,review,result,proof:{owner_tenant_id:owner,account_id:account,actor_user_id:actor,request_id:result.request_id,read_only:true,event}};
}
export function sourceReviewForm(f=sourceFixture()){
 const form=new FormData();for(const[k,v]of Object.entries({ownerTenantId:f.result.owner_tenant_id,requestId:f.result.request_id,input:JSON.stringify(f.input),context:JSON.stringify(f.context),reference:f.review.reference,accountChecked:'yes',sourceChecked:'yes',existingOrdersChecked:'yes',reviewed:'yes'}))form.set(k,v);return form;
}

