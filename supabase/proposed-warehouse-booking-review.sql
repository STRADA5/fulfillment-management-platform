-- LOCAL ONLY. Exact allocation review before a separate atomic stock-hold gateway.
-- No stock, order, reservation, membership or payment writes occur here.
begin;
do $$begin
 if to_regprocedure('public.read_fulfillment_order_route(uuid,uuid)') is null then
   raise exception 'warehouse_booking_route_prerequisite_missing';
 end if;
end $$;

create function app_private.require_warehouse_booking_actor()
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();
begin
 if not exists(select 1 from auth.users where id=actor and deleted_at is null and (banned_until is null or banned_until<=now())) then
  raise exception 'warehouse_booking_access_required' using errcode='42501';end if;
 return actor;
end $$;
revoke all on function app_private.require_warehouse_booking_actor() from public,anon,authenticated,service_role;

create function app_private.warehouse_order_fingerprint(p_client uuid,p_order uuid)
returns text language sql volatile security definer set search_path=''
as $$
 -- Core PostgreSQL SHA-256 is independent of pgcrypto's installation schema.
 -- Main keeps pgcrypto in extensions; never assume a public.digest wrapper.
 select encode(pg_catalog.sha256(convert_to(jsonb_build_object(
   'order',jsonb_build_object('id',sale.id,'tenant',sale.tenant_id,'status',sale.status,
     'payment',sale.payment_status,'hold',sale.compliance_hold,'currency',sale.currency,
     'subtotal',sale.subtotal_cents,'discount',sale.discount_cents,'tax',sale.tax_cents,
     'taxable',sale.taxable_amount_cents,'tax_rate',sale.sales_tax_rate_millionths,
     'total',sale.total_cents,'address',sale.shipping_address,'updated_at',sale.updated_at),
   'items',coalesce((select jsonb_agg(jsonb_build_object('id',item.id,'tenant',item.tenant_id,
     'product',item.product_id,'variant',item.variant_id,'batch',item.batch_id,
     'quantity',item.quantity,'unit_price',item.unit_price_cents,'total',item.total_cents) order by item.id)
     from public.order_items item where item.order_id=sale.id),'[]'::jsonb)
 )::text,'UTF8')),'hex')
 from public.orders sale where sale.id=p_order and sale.tenant_id=p_client and sale.deleted_at is null
$$;
revoke all on function app_private.warehouse_order_fingerprint(uuid,uuid) from public,anon,authenticated,service_role;

create function public.preview_fulfillment_warehouse_booking(p_client uuid,p_order uuid,p_location uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare actor uuid:=app_private.require_warehouse_booking_actor();route jsonb; warehouse jsonb; stock record; requested record; item record;
  chosen jsonb:='{}'::jsonb; allocations jsonb:='[]'::jsonb; fingerprint_before text; fingerprint_after text;
begin
 if not app_private.has_fulfillment_client_capability(actor,p_client,'client.orders.create') then
   raise exception 'fulfillment_route_access_required' using errcode='42501';
 end if;
 fingerprint_before:=app_private.warehouse_order_fingerprint(p_client,p_order);
 if fingerprint_before is null then raise exception 'warehouse_booking_order_unavailable' using errcode='42501';end if;
 route:=public.read_fulfillment_order_route(p_client,p_order);
 if (select count(*) from public.order_items where order_id=p_order)>100 then
   raise exception 'warehouse_booking_review_too_large' using errcode='22023';end if;
 if route->>'assignment'<>'unassigned' then raise exception 'warehouse_booking_already_assigned' using errcode='23514';end if;
 select value into warehouse from jsonb_array_elements(route->'warehouses') where value->>'location_id'=p_location::text;
 if warehouse is null then raise exception 'warehouse_booking_stock_unavailable' using errcode='23514';end if;
 for requested in select (line->>'variant_id')::uuid variant_id,(line->>'quantity')::integer quantity
   from jsonb_array_elements(route->'lines') line order by (line->>'variant_id')::uuid
 loop
   -- The canonical reservation table permits one lot per saved order item.
   -- Use one sufficient lot per variant; never split or rewrite priced items.
   for stock in
     select batch.id batch_id,batch.updated_at batch_updated_at,batch.quantity_available,
       batch.lot_number,batch.expires_at,balance.id balance_id,balance.version balance_version,
       balance.quantity_on_hand,
       least(batch.quantity_available::bigint,greatest(balance.quantity_on_hand::bigint-
         coalesce((select sum(reservation.quantity) from public.order_inventory_reservations reservation
           where reservation.batch_id=batch.id and reservation.status in ('reserved','allocated')),0),0)) available
     from public.fulfillment_stock_balances balance
     join public.batches batch on batch.id=balance.batch_id and batch.tenant_id=p_client
       and batch.variant_id=requested.variant_id and batch.status='available' and batch.deleted_at is null
       and (batch.expires_at is null or batch.expires_at>=(now() at time zone 'UTC')::date)
     where balance.stock_owner_tenant_id=p_client and balance.location_id=p_location
       and balance.custodian_provider_id=(warehouse->>'provider_id')::uuid
       -- Released repack outputs retain the existing purchasing-only lane.
       -- A new stock-hold source must not bypass that channel's ledger guard.
       and not exists(select 1 from app_private.fulfillment_package_repack_outputs where batch_id=batch.id)
       and balance.quantity_on_hand=(select coalesce(sum(ledger.quantity_delta),0) from public.fulfillment_stock_ledger ledger
         where ledger.stock_owner_tenant_id=p_client and ledger.custodian_provider_id=balance.custodian_provider_id
           and ledger.location_id=p_location and ledger.batch_id=batch.id)
     order by batch.expires_at nulls last,batch.created_at,batch.id
   loop
     if stock.available>=requested.quantity and app_private.buyer_catalog_repack_lot_visible(stock.batch_id) then
       chosen:=chosen||jsonb_build_object(requested.variant_id::text,to_jsonb(stock));exit;
     end if;
   end loop;
   if not chosen ? requested.variant_id::text then
     raise exception 'warehouse_booking_single_lot_required' using errcode='23514';
   end if;
 end loop;
 for item in select * from public.order_items where order_id=p_order and tenant_id=p_client order by id
 loop
   allocations:=allocations||jsonb_build_array(jsonb_build_object('order_item_id',item.id,'variant_id',item.variant_id,
     'quantity',item.quantity,'stock',chosen->item.variant_id::text));
 end loop;
 -- A review never silently combines an earlier basket with a later saved order.
 fingerprint_after:=app_private.warehouse_order_fingerprint(p_client,p_order);
 if fingerprint_before is distinct from fingerprint_after then raise exception 'warehouse_booking_order_changed' using errcode='40001';end if;
 return jsonb_build_object('client_tenant_id',p_client,'order_id',p_order,'location_id',p_location,
   'provider_id',warehouse->>'provider_id','warehouse_name',warehouse->>'name',
   'order_fingerprint',fingerprint_before,'allocations',allocations,'reserved',false);
end $$;
revoke all on function public.preview_fulfillment_warehouse_booking(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.preview_fulfillment_warehouse_booking(uuid,uuid,uuid) to authenticated;
commit;
