export const id=n=>`ec730000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const stamp='2026-10-18T07:30:00.123456Z';
export const snapshot=()=>({preview_only:true,inventory_changed:false,catalog_saved:false,owner_tenant_id:id(1),
 account:{id:id(2),name:'Fictional buyer',commercial_version:3,currency:'USD',pricing_tier:null},
 source:{location_id:id(3),location_name:'Fictional source',location_version:2,custodian_provider_id:null,balance_id:id(4),balance_version:5,available_packages:5,batch_available_packages:5},
 product:{id:id(5),name:'Fictional product',family_code:'CATCONFIRM',classification:'cosmetic',requires_age_gate:false,compliance_summary:null,updated_at:stamp},
 pack:{variant_id:id(6),name:'Kit of 6',sku:'CATCONFIRM-K6',units_per_pack:6,inventory_only:false,currency:'USD',base_price_cents:600,updated_at:stamp},
 lot:{batch_id:id(7),lot_number:'Fictional lot',supplier_lot_number:'Supplier lot',manufactured_at:'2025-01-01',expires_at:'2099-12-31',origin:'receipt',source_receipt_id:id(8),quality_event_id:id(9),parent_batch_id:null,parent_generation:null,updated_at:stamp},
 pricing:{mode:'standard',approved_by:id(10),approval_reference:'Fictional basis',created_at:stamp,approved_pack_terms:null},existing_catalog:null});
export const terms=()=>({unit_price_cents:613,minimum_quantity:2,quantity_increment:2,maximum_quantity:6,price_tiers:[{minimum_quantity:3,unit_price_cents:600},{minimum_quantity:5,unit_price_cents:590}]});
export const review=()=>({reference:'SYNTHETIC-REVIEW',notes:'Exact fictional account, source, pack, lot and supplied terms',account_source_checked:true,pack_lot_checked:true,prices_checked:true});
export const result=()=>({owner_tenant_id:id(1),account_id:id(2),variant_id:id(6),batch_id:id(7),catalog_event_id:id(11),catalog_id:id(12),catalog_version:1,audit_id:id(13),actor_user_id:id(14),recorded_at:stamp,
 status:'buyer_catalog_saved',catalog_saved:true,operation:'created',snapshot:snapshot(),terms:terms(),catalog:{id:id(12),version:1,active:true,...terms(),pack_price_event_id:null},
 inventory_changed:false,pricing_settings_changed:false,source_changed:false,payment_changed:false,replayed:false});
export const event=()=>({id:id(11),owner_tenant_id:id(1),account_id:id(2),variant_id:id(6),batch_id:id(7),catalog_id:id(12),catalog_version:1,audit_id:id(13),actor_user_id:id(14),request_id:id(15),
 snapshot:snapshot(),terms:terms(),review:review(),result:result(),created_at:stamp});
export const form=()=>{const f=new FormData();for(const[k,v]of Object.entries({ownerTenantId:id(1),accountId:id(2),variantId:id(6),batchId:id(7),requestId:id(15),snapshot:JSON.stringify(snapshot()),terms:JSON.stringify(terms()),reference:review().reference,notes:review().notes,accountSourceChecked:'yes',packLotChecked:'yes',pricesChecked:'yes',reviewed:'yes'}))f.set(k,v);return f;};

