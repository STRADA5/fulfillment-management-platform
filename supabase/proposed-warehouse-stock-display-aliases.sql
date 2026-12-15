begin;
do $guard$begin if md5(replace(pg_get_functiondef('public.read_fulfillment_stock_workspace(uuid,uuid)'::regprocedure),E'\r\n',E'\n'))<>'00d7844c0517e42caedbc6b238575899'then raise exception 'warehouse_stock_alias_predecessor_changed';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.read_fulfillment_stock_workspace(p_provider uuid, p_client_tenant uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_fulfillment_actor();
begin
 if (p_provider is null)=(p_client_tenant is null) then raise exception 'fulfillment_inventory_scope_invalid' using errcode='22023'; end if;
 if p_provider is not null and not app_private.has_fulfillment_provider_capability(actor,p_provider,'fulfillment.read') then raise exception 'fulfillment_provider_read_required' using errcode='42501'; end if;
 if p_client_tenant is not null and not (app_private.has_fulfillment_client_capability(actor,p_client_tenant,'fulfillment.read') or app_private.has_fulfillment_client_capability(actor,p_client_tenant,'client.stock.read_assigned')) then raise exception 'fulfillment_client_read_required' using errcode='42501'; end if;
 return jsonb_build_object(
  'balances',coalesce((select jsonb_agg(to_jsonb(item) order by item.location_name,item.batch_id) from (
    select balance.id,balance.stock_owner_tenant_id,balance.custodian_provider_id,balance.location_id,location.name location_name,
      balance.batch_id,batch.lot_number,balance.quantity_on_hand,balance.version,
      app_private.fulfillment_blend_display_name(product.name,(select coalesce(book.wholesale_rows->mapping.wholesale_index->>'source_code',book.retail_rows->mapping.retail_index->>'source_code') from app_private.fulfillment_selling_price_variants mapping join app_private.fulfillment_selling_price_books book on book.id=mapping.book_id join app_private.fulfillment_selling_price_sellers seller on seller.seller_tenant_id=mapping.seller_tenant_id and seller.book_id=mapping.book_id and seller.status='active' where mapping.variant_id=variant.id and mapping.seller_tenant_id=product.tenant_id limit 1)) product_name,variant.sku,owner.name stock_owner_name,pack.units_per_pack,
      batch.status::text batch_status,batch.expires_at,
      batch.quantity_available+coalesce((select sum(reservation.quantity) from public.order_inventory_reservations reservation where reservation.batch_id=batch.id and reservation.status in('reserved','allocated')),0)::integer authoritative_on_hand
    from public.fulfillment_stock_balances balance join public.fulfillment_locations location on location.id=balance.location_id
    join public.batches batch on batch.id=balance.batch_id
    join public.products product on product.id=batch.product_id and product.tenant_id=batch.tenant_id
    left join public.product_variants variant on variant.id=batch.variant_id and variant.tenant_id=batch.tenant_id and variant.product_id=batch.product_id
    left join app_private.fulfillment_variant_packs pack on pack.variant_id=variant.id and pack.product_id=product.id
    join public.tenants owner on owner.id=balance.stock_owner_tenant_id
    where (p_provider is not null and balance.custodian_provider_id=p_provider)
      or (p_client_tenant is not null and balance.stock_owner_tenant_id=p_client_tenant and (app_private.has_fulfillment_client_capability(actor,p_client_tenant,'fulfillment.read') or exists(select 1 from public.fulfillment_location_assignments assignment join public.fulfillment_client_members member on member.id=assignment.client_membership_id where assignment.location_id=balance.location_id and assignment.membership_scope='client' and assignment.status='active' and member.user_id=actor and member.client_tenant_id=p_client_tenant and member.status='active')))
  ) item),'[]'::jsonb),
  'transfers',coalesce((select jsonb_agg(to_jsonb(item) order by item.requested_at desc,item.id) from (
    select transfer.id,transfer.relationship_id,transfer.source_location_id,source.name source_name,
      transfer.destination_location_id,destination.name destination_name,transfer.stock_owner_tenant_id,
      transfer.destination_owner_tenant_id,transfer.title_transfer,transfer.status,transfer.version,transfer.requested_at,
      coalesce((select jsonb_agg(jsonb_build_object('id',line.id,'batch_id',line.batch_id,'quantity_sent',line.quantity_sent,
        'destination_batch_id',line.destination_batch_id,'quantity_received',line.quantity_received,'discrepancy_quantity',line.discrepancy_quantity,'version',line.version) order by line.batch_id)
        from public.fulfillment_transfer_lines line where line.transfer_id=transfer.id),'[]'::jsonb) lines
    from public.fulfillment_transfers transfer join public.fulfillment_locations source on source.id=transfer.source_location_id
    join public.fulfillment_locations destination on destination.id=transfer.destination_location_id
    where (p_provider is not null and (source.provider_id=p_provider or destination.provider_id=p_provider))
      or (p_client_tenant is not null and (transfer.stock_owner_tenant_id=p_client_tenant or transfer.destination_owner_tenant_id=p_client_tenant) and (app_private.has_fulfillment_client_capability(actor,p_client_tenant,'fulfillment.read') or exists(select 1 from public.fulfillment_location_assignments assignment join public.fulfillment_client_members member on member.id=assignment.client_membership_id where assignment.location_id in(transfer.source_location_id,transfer.destination_location_id) and assignment.membership_scope='client' and assignment.status='active' and member.user_id=actor and member.client_tenant_id=p_client_tenant and member.status='active')))
  ) item),'[]'::jsonb)
 );
end $function$
;
commit;