// Fictional UI protocol only. Real stock and authorization run in PostgreSQL.
import {makeHeldWork,applyWorkProtocol} from './repack-work.mjs';
export function makeIncident(options) {
 const w=makeHeldWork(options);let n=40;applyWorkProtocol(w,'report',{reason:'interrupted',physical_work_started:true,incident_reference:'SYN-INCIDENT',notes:'Synthetic interrupted work'},options.actor,()=>options.id(n++));return w;
}
export function recoveryPreview(w,counts,id) {
 const s=w.plan_at_stage.source,scope={owner_tenant_id:w.owner_tenant_id,custodian_provider_id:w.custodian_provider_id,location_id:w.location_id};
 const restriction=w.current_batch_status==='recalled'?'recalled':w.current_batch_status==='expired'?'expired':'held';
 return {...scope,preview_only:true,inventory_changed:false,reconciliation_saved:false,resolution_supported:false,quality_release_supported:false,requires_reconciliation:true,
  work_id:w.work_id,work_version:w.version,exception_event_id:w.events[1].event_id,reason:w.events[1].evidence.report.reason,product_id:w.plan_at_stage.product_id,family_code:'REPACK',
  source:{receipt_id:s.receipt_id,batch_id:s.batch_id,variant_id:s.variant_id,sku:s.sku,units_per_pack:10,package_count:3,item_count:30,historical_quality_event_id:s.quality_event_id,
   supplier_lot_number:s.supplier_lot_number,manufactured_at:s.manufactured_at,expires_at:s.expires_at,current_status:w.current_batch_status,current_batch_updated_at:w.current_batch_updated_at,held_batch_updated_at_at_stage:w.events[0].evidence.result.held_batch_updated_at,balance_version:w.current_balance_version},
  observed_counts:structuredClone(counts),counted_item_count:30,required_hold_status:restriction,proposed_outputs:[1,6,10,12].filter(size=>counts[size]>0).map(size=>({variant_id:size===10?s.variant_id:id(100+size),sku:`REPACK-${size===1?'S1':`K${size}`}`,units_per_pack:size,package_count:counts[size],item_count:size*counts[size],required_hold_status:restriction,quantity_available:0}))};
}
export function applyRecoveryProtocol(w,p,data,actor,uuid) {
 const outputs=p.proposed_outputs.map(o=>{const batch=uuid();return {...o,batch_id:batch,internal_lot_number:`REPACK-${batch}`,status_at_repack:o.required_hold_status,quantity_available_at_repack:0};});
 const result={work_id:w.work_id,status_at_reconciliation:'reconciled',version_at_reconciliation:w.version+1,exception_event_id:p.exception_event_id,requires_reconciliation:false,reconciliation_saved:true,inventory_deducted:true,quality_released:false,source_batch_status_at_reconciliation:w.current_batch_status,replayed:false,
  conversion:{repack_event_id:uuid(),owner_tenant_id:w.owner_tenant_id,custodian_provider_id:w.custodian_provider_id,location_id:w.location_id,source_batch_id:w.source_batch_id,source_receipt_id:p.source.receipt_id,product_id:p.product_id,source_sku:p.source.sku,source_units_per_pack:10,source_package_count:3,input_item_count:30,output_item_count:30,source_batch_quantity_available_at_repack:0,source_quantity_available_at_repack:0,supplier_lot_number:p.source.supplier_lot_number,manufactured_at:p.source.manufactured_at,expires_at:p.source.expires_at,operation_reference:`RECONCILE-${w.work_id}`,notes:data.notes,outputs,replayed:false}};
 w.status='reconciled';w.version++;w.requires_reconciliation=false;w.current_batch_quantity=0;w.current_source_quantity=0;w.current_balance_version++;
 w.events.push({event_id:uuid(),event_type:'reconciled',version:w.version,actor_user_id:actor,created_at:'2026-10-17T18:00:00.123456+00:00',evidence:{review:structuredClone(data),result:structuredClone(result)}});return result;
}

