export const tierStamp='2026-10-18T03:30:00.123456Z';
export const tierId=n=>`ee300000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const makeTierTerms=()=>({tier_2:{unit_price_cents:613,minimum_quantity:5,quantity_increment:5,maximum_quantity:25},tier_3:null});
export const makeTierSnapshot=()=>({owner_tenant_id:tierId(1),product_id:tierId(2),variant_id:tierId(6),family_code:'TIERPRICE',product_name:'Synthetic tier product',variant_name:'Kit of 6',
 sku:'TIERPRICE-K6',units_per_pack:6,currency:'USD',classification:'cosmetic',requires_age_gate:false,compliance_summary:'Synthetic review only',
 product_status:'draft',variant_status:'hidden',product_visible:false,variant_visible:false,base_price_cents:600,
 product_updated_at:tierStamp,variant_updated_at:tierStamp,pricing_mode:'organization_tier',pricing_approved_by:tierId(3),pricing_approval_reference:'SYNTHETIC-BASIS',pricing_created_at:tierStamp});
export const makeTierReview=()=>({reference:'SYNTHETIC-PRICE-REVIEW',notes:'Exact fictional package prices and quantity rules',identity_checked:true,prices_checked:true,package_rules_checked:true});
export const makeTierResult=()=>({owner_tenant_id:tierId(1),variant_id:tierId(6),price_event_id:tierId(7),actor_user_id:tierId(3),recorded_at:tierStamp,status:'pack_tier_price_recorded',
 snapshot:makeTierSnapshot(),terms:makeTierTerms(),inventory_changed:false,catalog_assigned:false,pricing_settings_changed:false,customer_consumption_supported:false,replayed:false});
export const makeTierEvent=()=>({id:tierId(7),owner_tenant_id:tierId(1),variant_id:tierId(6),actor_user_id:tierId(3),request_id:tierId(8),snapshot:makeTierSnapshot(),terms:makeTierTerms(),review:makeTierReview(),result:makeTierResult(),created_at:tierStamp});
export function makeTierForm(patch={}){const form=new FormData();for(const[k,v]of Object.entries({ownerTenantId:tierId(1),variantId:tierId(6),requestId:tierId(8),snapshot:JSON.stringify(makeTierSnapshot()),tier3Mode:'unavailable',
 price2:'6.13',minimum2:'5',increment2:'5',maximum2:'25',price3:'',minimum3:'',increment3:'',maximum3:'',reference:makeTierReview().reference,notes:makeTierReview().notes,
 identityChecked:'yes',pricesChecked:'yes',packageRulesChecked:'yes',reviewed:'yes',...patch}))form.set(k,v);return form;}

