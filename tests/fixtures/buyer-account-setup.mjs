export const setupId=n=>`ab640000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export function setupFixture(){
 const input={name:'Fictional reviewed buyer',email:'fictional@example.test',line1:'7 Fictional Street',line2:'',city:'Reno',region:'NV',postal_code:'89501',shipping_cents:1200,tax_basis_points:725,pricing_tier:'tier_2',fulfillment_location_id:setupId(3)};
 const context={owner_tenant_id:setupId(1),reviewing_actor_id:setupId(2),owner:{name:'Fictional owner',version:'1'},
  pricing:{mode:'organization_tier',approved_by:setupId(2),reference:'Fictional existing approval',created_at:'2026-10-18T10:00:00.000001Z',version:'9007199254740993'},
  portal:{slug:'fictional-portal',name:'Fictional portal',enabled:false,version:'0'},source:{id:setupId(3),name:'Fictional store',provider_id:null,operator_tenant_id:null,relationship_id:null,
   versions:{location:'1',provider:null,operator:null,provider_service:null,relationship:null,service:null}}};
 const review={reference:'Fictional checked setup',address_checked:true,terms_checked:true,source_checked:true};
 const after_image={id:setupId(4),customer_id:setupId(5),address_id:setupId(6),name:input.name,customer_email:input.email,active:true,currency:'USD',commercial_version:1,
  shipping_cents:1200,tax_basis_points:725,pricing_tier:'tier_2',fulfillment_location_id:setupId(3),address:{line1:input.line1,line2:null,city:'Reno',region:'NV',postal_code:'89501',country:'US'}};
 const result={status:'buyer_account_setup_saved',owner_tenant_id:setupId(1),account_id:setupId(4),actor_user_id:setupId(2),request_id:setupId(7),setup_event_id:setupId(8),audit_id:setupId(9),
  recorded_at:'2026-10-18T10:01:00.000002Z',input,context,review,after_image,historical:true,membership_changed:false,inventory_changed:false,business_pricing_changed:false,portal_changed:false,payment_changed:false,replayed:false};
 const event={id:setupId(8),owner_tenant_id:setupId(1),account_id:setupId(4),actor_user_id:setupId(2),request_id:setupId(7),audit_id:setupId(9),input,context,review,after_image,result,created_at:result.recorded_at};
 return{input,context,review,result,proof:{owner_tenant_id:setupId(1),actor_user_id:setupId(2),request_id:setupId(7),read_only:true,event}};
}
export function setupReviewForm(f=setupFixture()){
 const form=new FormData();for(const[k,v]of Object.entries({ownerTenantId:setupId(1),requestId:setupId(7),input:JSON.stringify(f.input),context:JSON.stringify(f.context),reference:f.review.reference,
  addressChecked:'yes',termsChecked:'yes',sourceChecked:'yes',reviewed:'yes'}))form.set(k,v);return form;
}

