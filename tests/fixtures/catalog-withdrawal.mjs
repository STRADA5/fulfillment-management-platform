import {id,stamp,terms} from './catalog-confirmation.mjs';
export {id,stamp};
export const snapshot=()=>({preview_only:true,inventory_changed:false,catalog_saved:false,owner_tenant_id:id(1),
 account:{id:id(2),name:'Fictional buyer',commercial_version:3,active:false,fulfillment_location_id:null},
 product:{id:id(5),name:'Fictional held product',family_code:'CATCONFIRM'},pack:{variant_id:id(6),sku:'CATCONFIRM-K6',units_per_pack:6,inventory_only:false},
 lot:{batch_id:id(7),lot_number:'Fictional held lot'},existing_catalog:{id:id(12),version:7,active:true,...terms(),pack_price_event_id:id(30)}});
export const review=()=>({reference:'SYNTHETIC-WITHDRAW',notes:'Hide this offering only; leave physical stock and orders unchanged',offering_checked:true,effect_checked:true});
export const result=()=>({owner_tenant_id:id(1),account_id:id(2),variant_id:id(6),batch_id:id(7),catalog_event_id:id(11),catalog_id:id(12),catalog_version:8,audit_id:id(13),actor_user_id:id(14),recorded_at:stamp,
 status:'buyer_catalog_withdrawn',catalog_saved:true,operation:'withdrawn',snapshot:snapshot(),terms:terms(),catalog:{...snapshot().existing_catalog,version:8,active:false},
 inventory_changed:false,pricing_settings_changed:false,source_changed:false,payment_changed:false,orders_changed:false,reservations_changed:false,replayed:false});
export const event=()=>({id:id(11),owner_tenant_id:id(1),account_id:id(2),variant_id:id(6),batch_id:id(7),catalog_id:id(12),catalog_version:8,audit_id:id(13),actor_user_id:id(14),request_id:id(15),
 snapshot:snapshot(),terms:terms(),review:review(),result:result(),created_at:stamp});
export const form=()=>{const f=new FormData();for(const[k,v]of Object.entries({ownerTenantId:id(1),accountId:id(2),variantId:id(6),batchId:id(7),requestId:id(15),snapshot:JSON.stringify(snapshot()),reference:review().reference,notes:review().notes,offeringChecked:'yes',effectChecked:'yes',reviewed:'yes'}))f.set(k,v);return f;};

