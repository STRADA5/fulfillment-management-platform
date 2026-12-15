-- LOCAL ONLY. Separate exact hosted authorization, backup and ACL review required.
-- Read-only purchasing-first preparation. No packed counter, stock mutation,
-- payment release, shipping permission or scan confirmation is created here.
begin;
create function app_private.require_fulfillment_packing_source(p_owner uuid,p_custodian uuid,p_location uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();
begin
 perform app_private.require_fulfillment_workspace(p_owner);
 if auth.role() is distinct from 'authenticated' or
   not (exists(select 1 from public.bulk_warehouse_members where tenant_id=p_owner and user_id=actor and active)
     or app_private.is_fulfillment_platform_admin(actor)) or
   not app_private.can_work_fulfillment_location(actor,p_location,array['manager','operator']) then
   raise exception 'fulfillment_packing_access_denied' using errcode='42501'; end if;
 perform app_private.validate_fulfillment_stock_location(p_owner,p_custodian,p_location);
 return actor;
end $$;
revoke all on function app_private.require_fulfillment_packing_source(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function public.read_fulfillment_packing_snapshot(p_owner uuid,p_custodian uuid,p_location uuid,p_order uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid; retail public.orders; link public.fulfillment_linked_orders;
 reservation public.order_inventory_reservations; item public.order_items; batch public.batches;
 variant public.product_variants; product public.products; pack app_private.fulfillment_variant_packs;
 receipt app_private.fulfillment_package_receipts; output app_private.fulfillment_package_repack_outputs;
 conversion app_private.fulfillment_package_repack_events; balance public.fulfillment_stock_balances;
 source_receipt app_private.fulfillment_package_receipts; lines jsonb:='[]'; item_count integer; allocated bigint;
begin
 actor:=app_private.require_fulfillment_packing_source(p_owner,p_custodian,p_location);
 -- No reverse-order waits with cancellation/checkout/parent safety. A busy row
 -- rejects the whole read; callers must obtain a new snapshot, not reuse it.
 perform 1 from public.fulfillment_locations where id=p_location for share nowait;
 select * into retail from public.orders where id=p_order and tenant_id=p_owner for share nowait;
 if retail.id is null or retail.deleted_at is not null or not exists(
   select 1 from public.bulk_buyer_orders where order_id=p_order and tenant_id=p_owner) then
   raise exception 'fulfillment_packing_order_denied' using errcode='42501'; end if;
 if retail.payment_status<>'paid' or retail.compliance_hold or retail.status not in ('paid','processing') or
   exists(select 1 from public.shipments where order_id=p_order and deleted_at is null) then
   raise exception 'fulfillment_packing_order_not_released' using errcode='23514'; end if;
 select * into link from public.fulfillment_linked_orders where retail_order_id=p_order for share nowait;
 if link.id is null or link.client_tenant_id<>p_owner or link.provider_id is distinct from p_custodian or
   link.stock_source_location_id<>p_location or link.fulfillment_method<>'shipment' or
   link.workflow not in ('local','client_warehouse') or link.status<>'active' or link.hold_code is not null then
   raise exception 'fulfillment_packing_source_or_hold' using errcode='23514'; end if;
 if p_custodian is not null then
   perform app_private.require_active_fulfillment_relationship(link.relationship_id,p_custodian,p_owner,'fulfillment'); end if;
 select count(*) into item_count from public.order_items where order_id=p_order;
 if item_count not between 1 and 200 or (select count(*) from public.order_inventory_reservations where order_id=p_order)<>item_count then
   raise exception 'fulfillment_packing_allocation_invalid' using errcode='23514'; end if;
 perform 1 from public.order_items where order_id=p_order order by id for share nowait;
 for reservation in select * from public.order_inventory_reservations where order_id=p_order order by id for share nowait loop
   select * into item from public.order_items where id=reservation.order_item_id;
   if reservation.tenant_id<>p_owner or reservation.status<>'allocated' or
     item.id is null or item.order_id<>p_order or item.tenant_id<>p_owner or item.batch_id is distinct from reservation.batch_id or
     item.quantity<>reservation.quantity then
     raise exception 'fulfillment_packing_allocation_invalid' using errcode='23514'; end if;
   select * into batch from public.batches where id=reservation.batch_id for share nowait;
   select * into variant from public.product_variants where id=item.variant_id for share nowait;
   select * into product from public.products where id=item.product_id for share nowait;
   select * into pack from app_private.fulfillment_variant_packs where variant_id=item.variant_id;
   if batch.id is null or batch.tenant_id<>p_owner or batch.product_id is distinct from item.product_id or
     batch.variant_id is distinct from item.variant_id or batch.deleted_at is not null or batch.status not in ('available','depleted') or
     batch.expires_at is null or batch.expires_at<=current_date or variant.id is null or variant.tenant_id<>p_owner or
     variant.product_id is distinct from item.product_id or variant.status<>'active' or variant.deleted_at is not null or
     product.id is null or product.tenant_id<>p_owner or product.status<>'active' or product.deleted_at is not null or
     pack.variant_id is null or pack.product_id<>item.product_id or pack.sku is distinct from item.sku or pack.sku is distinct from variant.sku then
     raise exception 'fulfillment_packing_pack_or_safety_invalid' using errcode='23514'; end if;
   select * into receipt from app_private.fulfillment_package_receipts where batch_id=batch.id;
   select * into output from app_private.fulfillment_package_repack_outputs where batch_id=batch.id;
   if receipt.id is not null then
     if receipt.owner_tenant_id<>p_owner or receipt.custodian_provider_id is distinct from p_custodian or receipt.location_id<>p_location or
       not exists(select 1 from app_private.fulfillment_package_quality_events where receipt_id=receipt.id and decision='release') or
       exists(select 1 from app_private.fulfillment_repack_work where source_batch_id=batch.id and status='staged') then
       raise exception 'fulfillment_packing_lot_not_released' using errcode='23514'; end if;
     source_receipt:=receipt;
   elsif output.batch_id is not null then
     select * into conversion from app_private.fulfillment_package_repack_events where id=output.event_id;
     if conversion.owner_tenant_id<>p_owner or conversion.custodian_provider_id is distinct from p_custodian or conversion.location_id<>p_location then
       raise exception 'fulfillment_packing_lot_not_released' using errcode='23514'; end if;
     perform app_private.require_repack_output_sale_safe(batch.id);
     select * into source_receipt from app_private.fulfillment_package_receipts where id=conversion.source_receipt_id;
   else raise exception 'fulfillment_packing_lot_not_released' using errcode='23514'; end if;
   select * into balance from public.fulfillment_stock_balances where stock_owner_tenant_id=p_owner and
     custodian_provider_id is not distinct from p_custodian and location_id=p_location and batch_id=batch.id for share nowait;
   select sum(quantity)::bigint into allocated from public.order_inventory_reservations where order_id=p_order and batch_id=batch.id and status='allocated';
   if balance.id is null or (select coalesce(sum(quantity_delta),0) from public.fulfillment_stock_ledger
       where source_type='bulk_buyer_order' and source_id=p_order and batch_id=batch.id and stock_owner_tenant_id=p_owner
         and custodian_provider_id is not distinct from p_custodian and location_id=p_location)<>-allocated then
     raise exception 'fulfillment_packing_allocation_invalid' using errcode='23514'; end if;
   lines:=lines||jsonb_build_array(jsonb_build_object('reservation_id',reservation.id,'order_item_id',item.id,
     'variant_id',variant.id,'batch_id',batch.id,'sku',pack.sku,'units_per_pack',pack.units_per_pack,
     'allocated_packages',reservation.quantity,'allocated_contents',reservation.quantity::bigint*pack.units_per_pack,
     'reservation_updated_at',reservation.updated_at,'item_updated_at',item.updated_at,'batch_updated_at',batch.updated_at,
     'balance_version',balance.version,'source_available_packages',balance.quantity_on_hand,'batch_available_packages',batch.quantity_available,
     'lot_number',batch.lot_number,'supplier_lot_number',source_receipt.supplier_lot_number,
     'manufactured_at',batch.manufactured_at,'expires_at',batch.expires_at));
 end loop;
 perform app_private.require_fulfillment_packing_source(p_owner,p_custodian,p_location);
 return jsonb_build_object('preview_only',true,'inventory_changed',false,'packing_saved',false,'confirmation_supported',false,
   'owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,'order_id',p_order,
   'order_updated_at',retail.updated_at,'linked_order_id',link.id,'linked_order_version',link.version,'lines',lines);
exception when lock_not_available then
 raise exception 'fulfillment_packing_snapshot_busy' using errcode='40001';
end $$;
revoke all on function public.read_fulfillment_packing_snapshot(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_packing_snapshot(uuid,uuid,uuid,uuid) to authenticated;
commit;
