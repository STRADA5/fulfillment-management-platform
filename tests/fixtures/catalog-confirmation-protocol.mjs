// Fictional UI protocol, not an authorization/transaction database substitute.
import {snapshot as baseSnapshot,id,stamp} from './catalog-confirmation.mjs';
export const catalogAccount=n=>id(4100+n),catalogVariant=id(6),catalogBatch=id(7);
export function catalogConfirmationProtocol({tenant,actor}) {
 const requests=new Map(),events=new Map(),current=new Map();
 const denied=()=>({body:{code:'42501',message:'Synthetic denied'},status:403});
 function fresh(account){
  if(!current.has(account)){
   const s=baseSnapshot();s.owner_tenant_id=tenant;s.account.id=account;s.account.name='Synthetic catalog buyer';
   if(account===catalogAccount(2)||account===catalogAccount(3)){
    s.account.pricing_tier=account===catalogAccount(2)?'tier_2':'tier_3';s.pricing.mode='organization_tier';
    s.pricing.approved_pack_terms={unit_price_cents:631,minimum_quantity:3,quantity_increment:3,maximum_quantity:30,price_event_id:id(4200),pricing_tier:s.account.pricing_tier};
   }
   current.set(account,s);
  }return current.get(account);
 }
 return {committedEvents:()=>structuredClone([...events.values()]),management:{accounts:[0,1,2,3,4,5,6,7].map(n=>({id:catalogAccount(n),name:`Synthetic catalog buyer ${n}`,active:true,customer_email:'catalog@example.invalid',fulfillment_location_id:id(3),commercial_version:3})),products:[
  {variant_id:catalogVariant,batch_id:catalogBatch,name:'Synthetic catalog product · Kit of 6 · Fictional lot',sku:'CATCONFIRM-K6',price_cents:600,registered_pack:true},
  {variant_id:id(4400),batch_id:id(4401),name:'Synthetic unregistered legacy product',sku:'LEGACY-K6',price_cents:100,registered_pack:false},
  {variant_id:id(4402),batch_id:id(4403),name:'Synthetic unknown registration product',sku:'UNKNOWN-S1',price_cents:100},
 ]},
  handle(name,p){
   if(p.p_owner!==tenant)return denied();
   if(name==='read_fulfillment_buyer_catalog_event'){const event=events.get(p.p_event);return event?{body:structuredClone(event)}:denied();}
   if(p.p_variant!==catalogVariant||p.p_batch!==catalogBatch||![0,1,2,3,4,5,6,7].some(n=>catalogAccount(n)===p.p_account))return denied();
   if(p.p_account===catalogAccount(3))return {body:{code:'23514',message:'fulfillment_catalog_review_pack_price_required'},status:400};
   const s=fresh(p.p_account);
   if(name==='read_fulfillment_buyer_catalog_review'){
    if(s.readUnavailable)return denied();return {body:structuredClone(s)};
   }
   const previous=requests.get(p.p_request);
   if(previous){
    if(previous.fingerprint!==JSON.stringify(p))return {body:{code:'23505',message:'Synthetic changed retry'},status:409};
    previous.retries++;
    if(previous.reference.startsWith('RECOVER')&&previous.retries===1)return denied();
    if(previous.reference.startsWith('RECOVER')&&previous.retries===2)return {body:{code:'40001',message:'Synthetic later stale'},status:409};
    return {body:{...previous.event.result,replayed:true}};
   }
   if(p.p_review.reference.startsWith('DENIED'))return denied();
   if(p.p_review.reference.startsWith('STALE')){s.source.balance_version++;return {body:{code:'40001',message:'Synthetic changed source'},status:409};}
   if(JSON.stringify(p.p_snapshot)!==JSON.stringify(s))return {body:{code:'40001',message:'Synthetic stale snapshot'},status:409};
   const number=events.size+4300,catalog={id:s.existing_catalog?.id??id(number+1000),version:(s.existing_catalog?.version??0)+1,active:true,...p.p_terms,pack_price_event_id:s.pricing.approved_pack_terms?.price_event_id??null};
   const result={owner_tenant_id:tenant,account_id:p.p_account,variant_id:p.p_variant,batch_id:p.p_batch,catalog_event_id:id(number),catalog_id:catalog.id,catalog_version:catalog.version,audit_id:id(number+2000),actor_user_id:actor,recorded_at:stamp,status:'buyer_catalog_saved',catalog_saved:true,operation:s.existing_catalog?'updated':'created',snapshot:structuredClone(s),terms:p.p_terms,catalog,inventory_changed:false,pricing_settings_changed:false,source_changed:false,payment_changed:false,replayed:false};
   const event={id:result.catalog_event_id,owner_tenant_id:tenant,account_id:p.p_account,variant_id:p.p_variant,batch_id:p.p_batch,catalog_id:catalog.id,catalog_version:catalog.version,audit_id:result.audit_id,actor_user_id:actor,request_id:p.p_request,snapshot:result.snapshot,terms:p.p_terms,review:p.p_review,result,created_at:stamp};
   events.set(event.id,event);requests.set(p.p_request,{fingerprint:JSON.stringify(p),event,retries:0,reference:p.p_review.reference});
   s.existing_catalog=catalog;
   if(p.p_review.reference.startsWith('RECOVER')){s.readUnavailable=true;return {body:null};}
   return {body:result};
  }
 };
}

