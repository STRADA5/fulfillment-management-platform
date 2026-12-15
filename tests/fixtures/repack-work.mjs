// Fictional UI protocol fixtures only. These do not test inventory transactions.
// Real authorization, holds, conservation and races run in disposable PostgreSQL.
export const workStamp='2026-10-17T17:00:00.123456+00:00';
export function makeHeldWork({owner,location,actor,id,reference='SYNTHETIC-WORK',sourcePackages=1,targetSize=6}) {
 const plan={owner_tenant_id:owner,custodian_provider_id:null,location_id:location,preview_only:true,inventory_changed:false,product_id:id(5),family_code:'REPACK',
  source:{receipt_id:id(3),batch_id:id(2),variant_id:id(6),quality_event_id:id(4),sku:'REPACK-K10',units_per_pack:10,package_count:sourcePackages,
   batch_quantity_available:3,source_quantity_available:3,batch_updated_at:'2026-10-17T16:59:00.654321+00:00',balance_version:1,supplier_lot_number:'SYNTHETIC-LOT',manufactured_at:'2025-01-01',expires_at:'2099-12-31'},
  input_item_count:sourcePackages*10,output_item_count:sourcePackages*10,outputs:[{variant_id:id(7),sku:`REPACK-K${targetSize}`,units_per_pack:targetSize,package_count:1},
   {variant_id:id(8),sku:'REPACK-S1',units_per_pack:1,package_count:sourcePackages*10-targetSize}],remaining_source_packages:3-sourcePackages};
 const result={work_id:id(1),status_at_stage:'staged',version_at_stage:1,source_batch_status_at_stage:'held',hold_saved:true,inventory_deducted:false,
  owner_tenant_id:owner,custodian_provider_id:null,location_id:location,source_batch_id:id(2),operation_reference:reference,held_batch_updated_at:workStamp,
  balance_version_at_stage:1,full_batch_packages_held:3,plan_at_stage:plan,replayed:false};
 return {work_id:id(1),status:'staged',version:1,created_by:actor,operation_reference:reference,owner_tenant_id:owner,custodian_provider_id:null,location_id:location,
  source_batch_id:id(2),full_batch_packages_held_at_stage:3,requires_reconciliation:false,plan_at_stage:plan,current_batch_status:'held',current_batch_quantity:3,
  current_batch_updated_at:workStamp,current_source_quantity:3,current_balance_version:1,events:[{event_id:id(9),event_type:'staged',version:1,actor_user_id:actor,created_at:workStamp,
   evidence:{input:{operation_reference:reference,notes:'Synthetic hold before opening',physical_work_not_started:true},result}}]};
}
export function applyWorkProtocol(work,operation,data,actor,uuid) {
 const plan=work.plan_at_stage,scope={owner_tenant_id:work.owner_tenant_id,custodian_provider_id:work.custodian_provider_id,location_id:work.location_id};
 let result;
 if(operation==='complete') {
  const remaining=plan.remaining_source_packages;
  result={work_id:work.work_id,status_at_completion:'completed',version_at_completion:work.version+1,source_batch_status_at_completion:remaining?'available':'depleted',inventory_deducted:true,replayed:false,
   conversion:{...scope,repack_event_id:uuid(),source_batch_id:work.source_batch_id,source_receipt_id:plan.source.receipt_id,product_id:plan.product_id,source_sku:plan.source.sku,
    source_units_per_pack:10,source_package_count:plan.source.package_count,input_item_count:plan.input_item_count,output_item_count:plan.output_item_count,
    source_batch_quantity_available_at_repack:remaining,source_quantity_available_at_repack:remaining,supplier_lot_number:plan.source.supplier_lot_number,
    manufactured_at:plan.source.manufactured_at,expires_at:plan.source.expires_at,operation_reference:work.operation_reference,notes:data.notes,
    outputs:plan.outputs.map(o=>{const batch=uuid();return {...o,batch_id:batch,internal_lot_number:`REPACK-${batch}`,item_count:o.units_per_pack*o.package_count,status_at_repack:'quarantined',quantity_available_at_repack:0};}),replayed:false}};
  work.status='completed';work.current_batch_status=remaining?'available':'depleted';work.current_batch_quantity=remaining;work.current_source_quantity=remaining;work.current_balance_version++;
 }else if(operation==='cancel') {
  result={work_id:work.work_id,status_at_cancel:'cancelled',version_at_cancel:work.version+1,source_batch_status_at_cancel:'available',source_batch_id:work.source_batch_id,
   source_quantity_at_cancel:3,inventory_deducted:false,replayed:false};work.status='cancelled';work.current_batch_status='available';
 }else {
  result={...scope,work_id:work.work_id,exception_event_id:uuid(),status_at_report:'staged',version_at_report:work.version+1,requires_reconciliation:true,source_batch_id:work.source_batch_id,
   reason:data.reason,stock_changed:false,recorded_batch_status_at_report:work.current_batch_status,recorded_batch_quantity_at_report:work.current_batch_quantity,recorded_source_quantity_at_report:work.current_source_quantity,
   batch_updated_at_report:work.current_batch_updated_at,balance_version_at_report:work.current_balance_version,replayed:false};work.requires_reconciliation=true;
 }
 work.version++;work.events.push({event_id:operation==='report'?result.exception_event_id:uuid(),event_type:operation==='cancel'?'cancelled_untouched':operation==='report'?'exception_reported':'completed',
  version:work.version,actor_user_id:actor,created_at:'2026-10-17T17:02:00.654321+00:00',evidence:{[operation==='report'?'report':'review']:structuredClone(data),result:structuredClone(result)}});
 return result;
}

