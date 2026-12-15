// Loopback UI protocol only, not database authorization/transaction evidence.
import {event as baseEvent,id} from './catalog-confirmation.mjs';
export const recoveryUnavailableRequest=id(9901),recoveryMissingRequest=id(9902);
export function catalogRecoveryProtocol({tenant,actor,catalog,withdrawal}){
 const seed=Array.from({length:52},(_,n)=>{
  const e=baseEvent();e.id=id(20000+n);e.request_id=id(21000+n);e.catalog_id=id(22000+n);e.audit_id=id(23000+n);e.owner_tenant_id=tenant;e.actor_user_id=actor;e.created_at='2026-10-17T00:00:00.000001Z';
  e.snapshot.owner_tenant_id=tenant;e.snapshot.product.name=`Synthetic saved catalog product ${n}`;e.review.reference=`SYNTHETIC-HISTORY-${n}`;
  e.result={...e.result,owner_tenant_id:tenant,actor_user_id:actor,catalog_event_id:e.id,catalog_id:e.catalog_id,audit_id:e.audit_id,recorded_at:e.created_at,snapshot:e.snapshot,catalog:{...e.result.catalog,id:e.catalog_id}};
  return e;
 });
 const all=()=>[...seed,...catalog.committedEvents(),...withdrawal.committedEvents()].filter(e=>e.owner_tenant_id===tenant&&e.actor_user_id===actor)
  .sort((a,b)=>a.created_at===b.created_at?b.id.localeCompare(a.id):b.created_at.localeCompare(a.created_at));
 const flags={owner_tenant_id:tenant,actor_user_id:actor,read_only:true,inventory_changed:false,catalog_changed:false};
 return {event:(owner,event)=>owner===tenant?structuredClone(all().find(e=>e.id===event)??null):null,
  handle(name,p){
   if(p.p_owner!==tenant||p.p_request===recoveryUnavailableRequest)return {body:{code:'42501',message:'PRIVATE_RECOVERY_FAILURE'},status:403};
   if(name==='read_fulfillment_buyer_catalog_request')return {body:{...flags,request_id:p.p_request,event:structuredClone(all().find(e=>e.request_id===p.p_request)??null)}};
   const candidates=all().filter(e=>!p.p_before_at||e.created_at<p.p_before_at||(e.created_at===p.p_before_at&&e.id<p.p_before_id)),page=candidates.slice(0,50);
   const items=page.map(e=>({event_id:e.id,request_id:e.request_id,catalog_id:e.catalog_id,catalog_version:e.catalog_version,account_id:e.account_id,variant_id:e.variant_id,batch_id:e.batch_id,
    operation:e.result.operation,recorded_at:e.created_at,reference:e.review.reference,account_name:e.snapshot.account.name,product_name:e.snapshot.product.name,sku:e.snapshot.pack.sku,units_per_pack:e.snapshot.pack.units_per_pack,lot_number:e.snapshot.lot.lot_number}));
   return {body:{...flags,items,next_cursor:candidates.length>50?{event_id:items.at(-1).event_id,recorded_at:items.at(-1).recorded_at}:null}};
  }};
}

