// Fictional browser protocol only; native PostgreSQL proves transactions.
export const packId=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export function makePackingVerification(order=2100) {
 const stamp='2026-10-17T20:00:00.123456+00:00';
 return {preview_only:true,inventory_changed:false,packing_saved:false,confirmation_supported:true,owner_tenant_id:packId(1),custodian_provider_id:null,
  location_id:packId(300),order_id:packId(order),order_updated_at:stamp,linked_order_id:packId(order+1),linked_order_version:2,
  lines:[1,6,10,12].map((size,i)=>({reservation_id:packId(order+10+i),order_item_id:packId(order+20+i),variant_id:packId(order+30+i),batch_id:packId(order+40+i),
   sku:size===1?'PACK-S1':`PACK-K${size}`,units_per_pack:size,allocated_packages:2,allocated_contents:2*size,reservation_updated_at:stamp,item_updated_at:stamp,batch_updated_at:stamp,
   balance_version:2,source_available_packages:0,batch_available_packages:0,lot_number:`SYN-LOT-${size}`,supplier_lot_number:`SUPPLIER-${size}`,manufactured_at:'2025-01-01',expires_at:'2099-12-31',packed_packages:0,remaining_packages:2}))};
}
export function packingResult(snapshot,data,request,actor=packId(99)) {
 const l=snapshot.lines.find(l=>l.reservation_id===data.reservation_id);
 if(!l||l.remaining_packages<1||data.expected_packed_packages!==l.packed_packages||data.sku!==l.sku)throw new Error('Synthetic packing mismatch');
 l.packed_packages++;l.remaining_packages--;
 // Distinct synthetic identities exercise event lookup separately from retry-key deduplication.
 const eventId=(Number.parseInt(request[0],16)^1).toString(16)+request.slice(1);
 const result={packing_event_id:eventId,owner_tenant_id:snapshot.owner_tenant_id,custodian_provider_id:snapshot.custodian_provider_id,location_id:snapshot.location_id,
  order_id:snapshot.order_id,reservation_id:l.reservation_id,order_item_id:l.order_item_id,variant_id:l.variant_id,batch_id:l.batch_id,sku:l.sku,units_per_pack:l.units_per_pack,
  package_count:1,packed_packages_after:l.packed_packages,remaining_packages_after:l.remaining_packages,allocated_packages:l.allocated_packages,
  source_available_packages_at_confirmation:0,batch_available_packages_at_confirmation:0,lot_number:l.lot_number,supplier_lot_number:l.supplier_lot_number,expires_at:l.expires_at,
  actor_user_id:actor,recorded_at:'2026-10-17T20:01:00.123456+00:00',inventory_changed:false,packing_saved:true,replayed:false};
 return {event_id:eventId,actor_user_id:actor,request_id:request,recorded_at:result.recorded_at,input:structuredClone(data),result,historical:true};
}

