CREATE OR REPLACE FUNCTION public.read_fulfillment_operations_v3(p_tenant uuid, p_view text DEFAULT 'dashboard'::text, p_filter text DEFAULT 'all'::text, p_page integer DEFAULT 1, p_category text DEFAULT 'all'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare workspace jsonb;
begin
  workspace := app_private.require_fulfillment_workspace(p_tenant);
  if p_category is null or (p_category<>'all' and not app_private.valid_inventory_category(p_category)) or (p_view<>'inventory' and p_category<>'all') then raise exception 'inventory_category_filter_invalid' using errcode='22023';end if;
  if p_view is null or p_filter is null or not (
    (p_view = 'dashboard' and p_filter = 'all')
    or (p_view = 'orders' and p_filter in ('all','open','payment','held'))
    or (p_view = 'inventory' and p_filter in ('all','review','expiring','low-stock'))
    or (p_view = 'shipments' and p_filter in ('all','ready','today'))
  ) then raise exception 'fulfillment_invalid_filter' using errcode = '22023'; end if;

  if p_page is null or p_page < 1 or p_page > 1000000 then raise exception 'fulfillment_invalid_page' using errcode = '22023'; end if;
  return (
    with scoped_orders as materialized (
      select o.*,
        o.status not in ('cancelled','shipped','delivered','refunded') as is_open,
        o.payment_status = 'paid' and o.status in ('paid','processing') and not o.compliance_hold as is_ready
      from public.orders o
      where o.tenant_id = p_tenant and o.deleted_at is null and (
        exists (select 1 from public.bulk_buyer_orders b where b.tenant_id = p_tenant and b.order_id = o.id)
        or exists (select 1 from public.pos_sales s where s.client_tenant_id = p_tenant and s.order_id = o.id)
      )
    ), scoped_inventory as materialized (
      select b.id,b.product_id,b.lot_number,b.status,b.quantity_available,b.expires_at,p.name,v.sku,
        b.quantity_available > 0 and (b.status in ('quarantined','held','recalled','expired')
          or coalesce(b.expires_at < (now() at time zone 'UTC')::date,false)) as needs_review,
        b.quantity_available > 0 and b.status = 'available'
          and b.expires_at between (now() at time zone 'UTC')::date
            and (now() at time zone 'UTC')::date + 30 as expiring_soon
      from public.batches b
      join public.products p on p.id = b.product_id and p.tenant_id = b.tenant_id and p.deleted_at is null
      left join public.product_variants v on v.id = b.variant_id and v.tenant_id = b.tenant_id
      where b.tenant_id = p_tenant and b.deleted_at is null
 and (p_category='all' or exists(select 1 from public.product_categories c where c.id=p.category_id and c.tenant_id=p_tenant and c.slug=p_category))
    ), stock_levels as materialized (
      select p.id,p.name,
        coalesce(sum(b.quantity_available) filter (where b.status = 'available'
          and (b.expires_at is null or b.expires_at >= (now() at time zone 'UTC')::date)),0) as available_quantity,
        case when jsonb_typeof(p.metadata->'inventoryThreshold') = 'number'
          then case when (p.metadata->>'inventoryThreshold')::numeric >= 0
          and trunc((p.metadata->>'inventoryThreshold')::numeric) = (p.metadata->>'inventoryThreshold')::numeric
          then (p.metadata->>'inventoryThreshold')::numeric else coalesce(settings.low_stock_threshold,10) end
          else coalesce(settings.low_stock_threshold,10) end as threshold
      from public.products p
      join scoped_inventory b on b.product_id = p.id
      left join public.inventory_automation_settings settings on settings.tenant_id = p_tenant
      where p.tenant_id = p_tenant and p.deleted_at is null and p.status <> 'archived'
      group by p.id,p.name,p.metadata,settings.low_stock_threshold
    ), low_stock as materialized (
      select * from stock_levels where available_quantity <= threshold
    ), scoped_shipments as materialized (
      select s.id,o.order_number,s.status,s.carrier,s.tracking_number,s.shipped_at,s.created_at,
        s.shipped_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
        and s.shipped_at < (date_trunc('day', now() at time zone 'UTC') + interval '1 day') at time zone 'UTC' as shipped_today
      from public.shipments s join scoped_orders o on o.id = s.order_id
      where s.tenant_id = p_tenant and s.deleted_at is null
    ), filtered_orders as (
      select * from scoped_orders where
        case when p_view = 'shipments' then is_ready
        when p_view <> 'orders' or p_filter = 'all' then true
        when p_filter = 'open' then is_open
        when p_filter = 'held' then is_open and compliance_hold
        when p_filter = 'payment' then is_open and not compliance_hold and payment_status in ('pending','authorized','failed')
        else false end
    ), filtered_inventory as (
      select * from scoped_inventory where p_view <> 'inventory' or p_filter = 'all'
        or (p_filter = 'review' and needs_review)
        or (p_filter = 'expiring' and expiring_soon)
    ), filtered_shipments as (
      select * from scoped_shipments where p_view <> 'shipments' or p_filter <> 'today' or shipped_today
    )
    select jsonb_build_object(
      'workspace',workspace,
      'pos_enabled',exists (
        select 1 from public.fulfillment_client_relationships r
        join public.fulfillment_client_entitlements e on e.client_tenant_id = r.client_tenant_id and e.status = 'active'
        where r.client_tenant_id = p_tenant and r.status = 'active'
      ),
      'filter',p_filter,'category',p_category,
      'page',p_page,
      'metrics',jsonb_build_object(
        'open_orders',(select count(*) from scoped_orders where is_open),
        'awaiting_fulfillment',(select count(*) from scoped_orders where is_ready),
        'awaiting_payment',(select count(*) from scoped_orders where is_open and not compliance_hold and payment_status in ('pending','authorized','failed')),
        'held_orders',(select count(*) from scoped_orders where is_open and compliance_hold),
        'inventory_batches',(select count(*) from scoped_inventory),
        'inventory_review',(select count(*) from scoped_inventory where needs_review),
        'inventory_expiring',(select count(*) from scoped_inventory where expiring_soon),
        'low_stock_products',(select count(*) from low_stock),
        'shipments_today',(select count(*) from scoped_shipments where shipped_today)
      ),
      'totals',jsonb_build_object(
        'orders',(select count(*) from filtered_orders),
        'inventory',(select count(*) from filtered_inventory),
        'stock',(select count(*) from low_stock),
        'shipments',(select count(*) from filtered_shipments)
      ),
      'stock',coalesce((select jsonb_agg(to_jsonb(item) order by item.available_quantity,item.name,item.id) from (
        select id,name,available_quantity,threshold from low_stock order by available_quantity,name,id limit 200 offset (p_page - 1) * 200
      ) item),'[]'::jsonb),
      'orders',coalesce((select jsonb_agg(to_jsonb(item) order by item.created_at desc,item.id) from (
        select o.id,o.order_number,o.status,o.created_at,o.compliance_hold,
          (select code from public.fulfillment_user_codes where user_id=coalesce(
            (select requested_by from public.bulk_buyer_orders where order_id=o.id and tenant_id=p_tenant),
            (select actor_user_id from public.pos_sales where order_id=o.id and client_tenant_id=p_tenant)
          )) as submitted_by_code,
          o.payment_status = 'paid' and not o.compliance_hold as released,
          case when o.payment_status = 'paid' and not o.compliance_hold then o.shipping_address else null end as shipping_address,
          coalesce((select jsonb_agg(jsonb_build_object('name',i.product_name,'sku',i.sku,'quantity',i.quantity))
            from public.order_items i where i.order_id = o.id and i.tenant_id = p_tenant),'[]'::jsonb) as items,
          exists (select 1 from public.tenant_managed_fulfillment_work_orders m where m.order_id = o.id and m.tenant_id = p_tenant) as managed,
          case when exists (select 1 from public.pos_sales s where s.client_tenant_id = p_tenant and s.order_id = o.id) then 'pos' else 'bulk' end as source
        from filtered_orders o order by o.created_at desc,o.id limit 100 offset (p_page - 1) * 100
      ) item),'[]'::jsonb),
      'inventory',coalesce((select jsonb_agg(to_jsonb(item) order by item.expires_at nulls last,item.lot_number,item.id) from (
        select id,lot_number,status,quantity_available,expires_at,needs_review,name,sku from filtered_inventory order by expires_at nulls last,lot_number,id limit 200 offset (p_page - 1) * 200
      ) item),'[]'::jsonb),
      'shipments',coalesce((select jsonb_agg(to_jsonb(item) - 'created_at' order by item.created_at desc,item.id) from (
        select id,order_number,status,carrier,tracking_number,shipped_at,created_at from filtered_shipments order by created_at desc,id limit 100 offset (p_page - 1) * 100
      ) item),'[]'::jsonb)
    )
  );
end $function$
;
revoke all on function public.read_fulfillment_operations_v3(uuid,text,text,integer,text)from public,anon,authenticated,service_role;grant execute on function public.read_fulfillment_operations_v3(uuid,text,text,integer,text)to authenticated;