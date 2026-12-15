// Fictional UI protocol only; real authorization/transactions use native SQL.
import {snapshot as baseSnapshot,id,stamp} from './catalog-withdrawal.mjs';
export const withdrawalAccount=n=>id(5100+n),withdrawalCatalog=n=>id(5900+n),withdrawalVariant=id(6),withdrawalBatch=id(7);
export function catalogWithdrawalProtocol({tenant,actor}){
 const current=new Map(),requests=new Map(),events=new Map();
 const denied=()=>({body:{code:'42501',message:'Synthetic denied'},status:403});
 const fresh=account=>{if(!current.has(account)){const s=baseSnapshot();s.owner_tenant_id=tenant;s.account.id=account;s.account.name='Synthetic inactive buyer';s.product.name='Synthetic held offering';s.existing_catalog.id=withdrawalCatalog(Number(account.slice(-12))-5100);if(account===withdrawalAccount(4))s.existing_catalog.active=false;current.set(account,s);}return current.get(account);};
 return {committedEvents:()=>structuredClone([...events.values()]),handle(name,p){
  if(p.p_owner!==tenant)return denied();
  if(name==='list_fulfillment_buyer_catalog_offerings'){
   const rows=Array.from({length:52},(_,n)=>{const s=fresh(withdrawalAccount(n));return {catalog_id:s.existing_catalog.id,account_id:s.account.id,account_name:s.account.name,account_active:s.account.active,
    variant_id:s.pack.variant_id,product_name:s.product.name,sku:s.pack.sku,units_per_pack:s.pack.units_per_pack,batch_id:s.lot.batch_id,lot_number:s.lot.lot_number,active:s.existing_catalog.active,version:s.existing_catalog.version};}).filter(v=>!p.p_after||v.catalog_id>p.p_after);
   const items=rows.slice(0,50);return {body:{owner_tenant_id:tenant,preview_only:true,inventory_changed:false,catalog_saved:false,items,next_cursor:rows.length>50?items.at(-1).catalog_id:null}};
  }
  if(name==='read_fulfillment_buyer_catalog_withdrawal_event'){const e=events.get(p.p_event);return e?{body:structuredClone(e)}:denied();}
  if(p.p_variant!==withdrawalVariant||p.p_batch!==withdrawalBatch||!Array.from({length:52},(_,n)=>withdrawalAccount(n)).includes(p.p_account))return denied();
  const s=fresh(p.p_account);
  if(name==='read_fulfillment_buyer_catalog_withdrawal_review')return s.readUnavailable?denied():{body:structuredClone(s)};
  const previous=requests.get(p.p_request);
  if(previous){if(previous.fingerprint!==JSON.stringify(p))return {body:{code:'23505',message:'Synthetic changed retry'},status:409};previous.retries++;
   if(previous.recover&&previous.retries===1)return denied();if(previous.recover&&previous.retries===2)return {body:{code:'40001',message:'Synthetic later stale'},status:409};return {body:{...previous.event.result,replayed:true}};
  }
  if(p.p_review.reference.startsWith('DENIED'))return denied();
  if(p.p_review.reference.startsWith('STALE')){s.account.commercial_version++;return {body:{code:'40001',message:'Synthetic changed review'},status:409};}
  if(JSON.stringify(s)!==JSON.stringify(p.p_snapshot))return {body:{code:'40001',message:'Synthetic stale'},status:409};
  const {id:catalogId,version,active,pack_price_event_id,...terms}=s.existing_catalog;
  const result={owner_tenant_id:tenant,account_id:p.p_account,variant_id:p.p_variant,batch_id:p.p_batch,catalog_event_id:id(6100+events.size),catalog_id:catalogId,catalog_version:version+1,audit_id:id(7100+events.size),actor_user_id:actor,recorded_at:stamp,
   status:'buyer_catalog_withdrawn',catalog_saved:true,operation:'withdrawn',snapshot:structuredClone(s),terms,catalog:{...s.existing_catalog,active:false,version:version+1},inventory_changed:false,pricing_settings_changed:false,source_changed:false,payment_changed:false,orders_changed:false,reservations_changed:false,replayed:false};
  const event={id:result.catalog_event_id,owner_tenant_id:tenant,account_id:p.p_account,variant_id:p.p_variant,batch_id:p.p_batch,catalog_id:catalogId,catalog_version:version+1,audit_id:result.audit_id,actor_user_id:actor,request_id:p.p_request,snapshot:result.snapshot,terms,review:p.p_review,result,created_at:stamp};
  const recover=p.p_review.reference.startsWith('RECOVER');events.set(event.id,event);requests.set(p.p_request,{fingerprint:JSON.stringify(p),event,retries:0,recover});s.existing_catalog=result.catalog;
  if(recover){s.readUnavailable=true;return {body:null};}return {body:result};
 }};
}

