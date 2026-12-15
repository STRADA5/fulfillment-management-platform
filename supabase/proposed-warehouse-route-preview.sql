-- Local rehearsal: read-only candidates for a fresh client-owned shipping order.
-- This does not reserve stock, reassign an order, or expand supplier buyer scope.
begin;
do $$begin
 if to_regprocedure('app_private.buyer_catalog_repack_lot_visible(uuid)') is null then
   raise exception 'fulfillment_route_safety_prerequisite_missing';
 end if;
end $$;
create function public.read_fulfillment_order_route(p_client uuid,p_order uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare actor uuid:=app_private.require_fulfillment_actor(); sale public.orders;
  lines jsonb; result jsonb; postal text; country text; fixed boolean;
begin
  if not exists(select 1 from auth.users where id=actor and deleted_at is null and (banned_until is null or banned_until<=now()))
    or not app_private.has_fulfillment_client_capability(actor,p_client,'client.orders.create') then
    raise exception 'fulfillment_route_access_required' using errcode='42501';
  end if;
  select * into sale from public.orders where id=p_order and tenant_id=p_client and deleted_at is null;
  if sale.id is null or sale.status not in ('draft','awaiting_payment','paid','processing')
    or sale.payment_status in ('refunded','partially_refunded','failed') or sale.compliance_hold then
    raise exception 'fulfillment_route_order_unavailable' using errcode='42501';
  end if;
  if not exists(select 1 from public.order_items where order_id=sale.id and tenant_id=p_client)
    or exists(select 1 from public.order_items item left join public.product_variants variant
      on variant.id=item.variant_id and variant.tenant_id=p_client and variant.status='active' and variant.deleted_at is null
      left join public.products product on product.id=item.product_id
      where item.order_id=sale.id and (item.tenant_id<>p_client or variant.id is null or product.id is null or product.tenant_id<>p_client
        or product.id is distinct from variant.product_id or product.status<>'active' or product.deleted_at is not null
        or item.quantity<=0)) then
    raise exception 'fulfillment_route_order_unavailable' using errcode='42501';
  end if;
  select jsonb_agg(jsonb_build_object('variant_id',variant_id,'quantity',quantity) order by variant_id) into lines
    from (select variant_id,sum(quantity)::bigint quantity from public.order_items
      where order_id=sale.id and tenant_id=p_client group by variant_id) requested;
  if jsonb_array_length(lines)>100 or exists(select 1 from jsonb_array_elements(lines) line
      where (line->>'quantity')::bigint>2147483647) then
    raise exception 'fulfillment_route_order_unavailable' using errcode='42501';
  end if;
  -- Any prior physical/source binding is a separate reviewed workflow, even if cancelled.
  fixed:=exists(select 1 from public.fulfillment_linked_orders where retail_order_id=sale.id)
    or exists(select 1 from public.pos_sales where order_id=sale.id)
    or exists(select 1 from public.bulk_buyer_orders where order_id=sale.id)
    or exists(select 1 from public.order_inventory_reservations where order_id=sale.id)
    or exists(select 1 from public.order_items where order_id=sale.id and batch_id is not null);
  postal:=btrim(coalesce(sale.shipping_address->>'postal_code',''));
  country:=upper(btrim(coalesce(sale.shipping_address->>'country_code',sale.shipping_address->>'country','')));
  if sale.shipping_address ? 'country_code' and sale.shipping_address ? 'country'
    and upper(btrim(sale.shipping_address->>'country_code')) is distinct from upper(btrim(sale.shipping_address->>'country')) then country:='';end if;
  result:=jsonb_build_object('client_tenant_id',p_client,'order_id',sale.id,'order_updated_at',sale.updated_at,
    'assignment',case when fixed then 'fixed' else 'unassigned' end,
    'destination',jsonb_build_object('postal_code',postal,'country_code',country),'lines',lines,'warehouses','[]'::jsonb);
  if fixed then return result;end if;
  with requested as (
    select (line->>'variant_id')::uuid variant_id,(line->>'quantity')::bigint quantity
    from jsonb_array_elements(lines) line
  ), authorized as materialized (
    select location.id,location.name,location.provider_id,address.postal_code,address.country_code,
      batch.id batch_id,batch.variant_id,
      -- Conservative lower bound: subtract all active batch holds at each location.
      -- This also withholds ambiguous-location holds rather than inventing free stock.
      least(batch.quantity_available::bigint,greatest(balance.quantity_on_hand::bigint-
        coalesce((select sum(reservation.quantity) from public.order_inventory_reservations reservation
          where reservation.batch_id=batch.id and reservation.status in ('reserved','allocated')),0),0)) quantity
    from public.fulfillment_stock_balances balance
    join public.batches batch on batch.id=balance.batch_id and batch.tenant_id=p_client
      and batch.status='available' and batch.deleted_at is null
      and (batch.expires_at is null or batch.expires_at>=(now() at time zone 'UTC')::date)
    join requested on requested.variant_id=batch.variant_id
    join public.fulfillment_locations location on location.id=balance.location_id
      and location.kind='warehouse' and location.status='active' and location.provider_id=balance.custodian_provider_id
    join public.fulfillment_location_addresses address on address.id=location.address_id
    join public.fulfillment_provider_accounts provider on provider.id=location.provider_id and provider.status='active'
    join public.tenants operator on operator.id=provider.operator_tenant_id and operator.status='active' and operator.deleted_at is null
    join public.fulfillment_provider_software_entitlements software on software.provider_id=provider.id and software.status='active'
    join public.fulfillment_provider_services service on service.provider_id=provider.id and service.service_key='fulfillment' and service.status='enabled'
    where balance.stock_owner_tenant_id=p_client and balance.quantity_on_hand>0
      and balance.quantity_on_hand=(select coalesce(sum(ledger.quantity_delta),0) from public.fulfillment_stock_ledger ledger
        where ledger.stock_owner_tenant_id=p_client and ledger.custodian_provider_id=balance.custodian_provider_id
          and ledger.location_id=balance.location_id and ledger.batch_id=batch.id)
      and (provider.operator_tenant_id=p_client or exists(
        select 1 from public.fulfillment_client_relationships relation
        join public.fulfillment_client_services client_service on client_service.relationship_id=relation.id
          and client_service.service_key='fulfillment' and client_service.status='enabled'
        where relation.provider_id=provider.id and relation.client_tenant_id=p_client and relation.status='active'))
  ), eligible as (
    -- Fence ownership/relationship checks before the existing safety guard can
    -- inspect or NOWAIT-lock a repack's source lot. Busy or held lots are omitted.
    select * from authorized where app_private.buyer_catalog_repack_lot_visible(batch_id)
  ), capacity as (
    select id,name,provider_id,postal_code,country_code,variant_id,least(sum(quantity),2147483647)::integer quantity
    from eligible group by id,name,provider_id,postal_code,country_code,variant_id
  ), complete as (
    select capacity.id,capacity.name,capacity.provider_id,capacity.postal_code,capacity.country_code,
      jsonb_agg(jsonb_build_object('variant_id',capacity.variant_id,'quantity',capacity.quantity) order by capacity.variant_id) available
    from capacity join requested on requested.variant_id=capacity.variant_id and capacity.quantity>=requested.quantity
    group by capacity.id,capacity.name,capacity.provider_id,capacity.postal_code,capacity.country_code
    having count(*)=(select count(*) from requested)
  ) select coalesce(jsonb_agg(jsonb_build_object('location_id',id,'name',name,'provider_id',provider_id,
      'postal_code',postal_code,'country_code',country_code,'available',available) order by id),'[]'::jsonb)
    into lines from complete;
  return result || jsonb_build_object('warehouses',lines);
end $$;
revoke all on function public.read_fulfillment_order_route(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_order_route(uuid,uuid) to authenticated;
commit;
