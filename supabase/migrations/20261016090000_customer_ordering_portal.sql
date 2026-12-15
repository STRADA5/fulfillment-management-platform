-- Customer ordering portal foundation.
-- Customer users can request access, but membership and commercial terms remain
-- explicitly approved by a seller. Orders use the canonical orders, order_items,
-- reservation, stock-ledger, and bulk_buyer_orders records.

begin;

-- Source and commercial terms are approved by the seller, never inferred from
-- the customer's other memberships or an arbitrary warehouse balance.
alter table public.bulk_buyer_accounts add column fulfillment_location_id uuid
  references public.fulfillment_locations(id) on delete restrict;
alter table public.fulfillment_stock_ledger drop constraint fulfillment_stock_ledger_event_type_check,
  add constraint fulfillment_stock_ledger_event_type_check check(event_type in
    ('opening_balance','transfer_dispatch','transfer_receive','title_receive','return_receive','quarantine',
     'discrepancy_adjustment','pos_reserve','pos_release','bulk_order_reserve','bulk_order_release'));
alter table public.fulfillment_stock_ledger drop constraint fulfillment_stock_ledger_source_type_check,
  add constraint fulfillment_stock_ledger_source_type_check check(source_type in
    ('batch','transfer','return','reconciliation','pos_sale','bulk_buyer_order'));

create function app_private.require_customer_portal_actor()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := app_private.require_fulfillment_actor();
begin
  if auth.role() is distinct from 'authenticated' or not exists (
    select 1 from auth.users where id = actor and email_confirmed_at is not null
  ) then raise exception 'bulk_buyer_verified_email_required' using errcode = '42501'; end if;
  return actor;
end $$;
revoke all on function app_private.require_customer_portal_actor() from public,anon,authenticated,service_role;

create table if not exists public.bulk_buyer_access_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.bulk_buyer_portals(tenant_id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null check (email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  requested_name text not null check (char_length(btrim(requested_name)) between 2 and 120),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, user_id)
);

create index if not exists bulk_buyer_access_requests_review_idx
  on public.bulk_buyer_access_requests(tenant_id, status, created_at desc);

alter table public.bulk_buyer_access_requests enable row level security;
revoke all on public.bulk_buyer_access_requests from public, anon, authenticated, service_role;

create or replace function public.request_bulk_buyer_access(
  p_portal_slug text,
  p_name text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := app_private.require_customer_portal_actor();
  portal public.bulk_buyer_portals;
  existing_member boolean;
  request_row public.bulk_buyer_access_requests;
  email_address text;
  requested_name text := nullif(pg_catalog.btrim(p_name), '');
begin
  if actor is null or auth.role() <> 'authenticated' then
    raise exception 'bulk_buyer_authentication_required' using errcode = '42501';
  end if;
  if requested_name is null or pg_catalog.char_length(requested_name) not between 2 and 120 then
    raise exception 'bulk_buyer_name_invalid' using errcode = '22023';
  end if;

  select * into portal
  from public.bulk_buyer_portals
  where slug = pg_catalog.lower(pg_catalog.btrim(p_portal_slug))
    and enabled and exists(select 1 from public.tenants tenant
      where tenant.id = tenant_id and tenant.status = 'active' and tenant.deleted_at is null);
  if portal.tenant_id is null then
    raise exception 'bulk_buyer_portal_unavailable' using errcode = '40400';
  end if;

  select exists(
    select 1
    from public.bulk_buyer_members member
    join public.bulk_buyer_accounts account on account.id = member.account_id
      and account.tenant_id = portal.tenant_id
      and account.active
    where member.user_id = actor and member.active
  ) into existing_member;
  if existing_member then
    return jsonb_build_object('status', 'approved', 'portal_name', portal.name);
  end if;

  select lower(email) into email_address from auth.users where id = actor;
  if email_address is null or email_address !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'bulk_buyer_verified_email_required' using errcode = '23514';
  end if;

  insert into public.bulk_buyer_access_requests(tenant_id, user_id, email, requested_name)
  values (portal.tenant_id, actor, email_address, requested_name)
  on conflict (tenant_id, user_id) do update set
    email = excluded.email,
    requested_name = excluded.requested_name,
    status = 'pending', reviewed_by = null, reviewed_at = null,
    updated_at = now()
  returning * into request_row;

  insert into public.bulk_buyer_audit(tenant_id, actor_id, action, subject_id)
  values (portal.tenant_id, actor, 'access_requested', request_row.id)
  on conflict do nothing;
  return jsonb_build_object(
    'status', request_row.status,
    'request_id', request_row.id,
    'portal_name', portal.name
  );
end
$$;

create or replace function public.read_bulk_buyer_portal(p_portal_slug text default null, p_account uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor uuid := app_private.require_customer_portal_actor();
  portal public.bulk_buyer_portals;
  account public.bulk_buyer_accounts;
  request_status text;
  uses_organization_pricing boolean;
begin
  if actor is null or auth.role() <> 'authenticated' then
    raise exception 'bulk_buyer_authentication_required' using errcode = '42501';
  end if;

  if nullif(pg_catalog.btrim(coalesce(p_portal_slug, '')), '') is null then
    select portal_row.* into portal
    from public.bulk_buyer_portals portal_row
    join public.bulk_buyer_accounts account_row on account_row.tenant_id = portal_row.tenant_id
    join public.bulk_buyer_members member on member.account_id = account_row.id
      and member.user_id = actor and member.active
    where portal_row.enabled and account_row.active
      and (p_account is null or account_row.id = p_account)
      and exists(select 1 from public.tenants tenant where tenant.id = portal_row.tenant_id
        and tenant.status = 'active' and tenant.deleted_at is null)
    order by portal_row.name, portal_row.tenant_id
    limit 1;
    if portal.tenant_id is null and p_account is null then
      select portal_row.* into portal from public.bulk_buyer_portals portal_row
      join public.bulk_buyer_access_requests request on request.tenant_id = portal_row.tenant_id and request.user_id = actor
      join public.tenants tenant on tenant.id = portal_row.tenant_id and tenant.status = 'active' and tenant.deleted_at is null
      where portal_row.enabled order by request.updated_at desc limit 1;
    end if;
  else
    select * into portal
    from public.bulk_buyer_portals
    where slug = pg_catalog.lower(pg_catalog.btrim(p_portal_slug))
      and enabled and exists(select 1 from public.tenants tenant where tenant.id = tenant_id
        and tenant.status = 'active' and tenant.deleted_at is null);
  end if;
  if portal.tenant_id is null then
    return jsonb_build_object('status', 'unavailable');
  end if;

  select account_row.* into account
  from public.bulk_buyer_accounts account_row
  join public.bulk_buyer_members member on member.account_id = account_row.id
    and member.user_id = actor and member.active
  where account_row.tenant_id = portal.tenant_id and account_row.active
    and (p_account is null or account_row.id = p_account)
  order by account_row.name, account_row.id limit 1;
  if account.id is null then
    select status into request_status
    from public.bulk_buyer_access_requests
    where tenant_id = portal.tenant_id and user_id = actor
    order by updated_at desc
    limit 1;
    return jsonb_build_object(
      'status', case when request_status = 'pending' then 'pending' else 'needs_request' end,
      'portal', jsonb_build_object('slug', portal.slug, 'name', portal.name)
    );
  end if;

  uses_organization_pricing := app_private.organization_pricing_enabled(account.tenant_id);
  if uses_organization_pricing and account.pricing_tier is null then
    raise exception 'bulk_buyer_pricing_required' using errcode = '23514';
  end if;

  return jsonb_build_object(
    'status', 'ready',
    'portal', jsonb_build_object('slug', portal.slug, 'name', portal.name),
    'account', jsonb_build_object(
      'id', account.id, 'name', account.name, 'currency', account.currency,
      'shipping_cents', account.shipping_cents, 'tax_basis_points', account.tax_basis_points
    ),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', other.id, 'name', other.name,
      'portal_slug', other_portal.slug) order by other.name, other.id)
      from public.bulk_buyer_accounts other
      join public.bulk_buyer_members member on member.account_id = other.id and member.user_id = actor and member.active
      join public.bulk_buyer_portals other_portal on other_portal.tenant_id = other.tenant_id and other_portal.enabled
      join public.tenants tenant on tenant.id = other.tenant_id and tenant.status = 'active' and tenant.deleted_at is null
      where other.active), '[]'::jsonb),
    'catalog', coalesce((
      select jsonb_agg(to_jsonb(item) order by item.product_name, item.variant_name, item.batch_id)
      from (
        select catalog.id, catalog.variant_id, catalog.batch_id,
          product.name as product_name, variant.name as variant_name,
          variant.sku, catalog.unit_price_cents, catalog.minimum_quantity,
          catalog.quantity_increment, catalog.maximum_quantity,
          case when uses_organization_pricing then '[]'::jsonb else catalog.price_tiers end as price_tiers,
          case when uses_organization_pricing then
            case account.pricing_tier when 'tier_2' then tier_price.tier_2_individual_cents else tier_price.tier_3_individual_cents end
            else null end as individual_cents,
          case when uses_organization_pricing then
            case account.pricing_tier when 'tier_2' then tier_price.tier_2_kit_cents else tier_price.tier_3_kit_cents end
            else null end as kit_cents,
          least(batch.quantity_available, coalesce(balance.quantity_on_hand,0)) as quantity_available,
          (select image.url from public.product_images image
           where image.product_id = product.id and image.tenant_id = portal.tenant_id
             and image.status = 'active' and image.deleted_at is null
           order by image.is_primary desc, image.sort_order, image.id limit 1) as image_url
        from public.bulk_buyer_catalog catalog
        join public.product_variants variant on variant.id = catalog.variant_id
          and variant.tenant_id = catalog.tenant_id and variant.status = 'active'
          and variant.deleted_at is null
        join public.products product on product.id = variant.product_id
          and product.tenant_id = catalog.tenant_id and product.status = 'active'
          and product.public_visible and product.deleted_at is null
        join public.batches batch on batch.id = catalog.batch_id
          and batch.tenant_id = catalog.tenant_id and batch.variant_id = variant.id
          and batch.status = 'available' and batch.deleted_at is null
          and (batch.expires_at is null or batch.expires_at > current_date)
        left join public.fulfillment_stock_balances balance on balance.batch_id = batch.id
          and balance.stock_owner_tenant_id = account.tenant_id and balance.location_id = account.fulfillment_location_id
        left join public.pos_organization_tier_prices tier_price on tier_price.tenant_id = account.tenant_id and tier_price.sku = variant.sku
        where catalog.account_id = account.id and catalog.tenant_id = portal.tenant_id
          and catalog.active and (not uses_organization_pricing or tier_price.sku is not null)
      ) item
    ), '[]'::jsonb),
    'orders', coalesce((
      select jsonb_agg(to_jsonb(item) order by item.created_at desc)
      from (
        select orders.id, orders.order_number, orders.status, orders.payment_status,
          orders.subtotal_cents, orders.shipping_cents, orders.tax_cents,
          orders.total_cents, orders.created_at
        from public.bulk_buyer_orders link
        join public.orders orders on orders.id = link.order_id and orders.tenant_id = link.tenant_id
        where link.account_id = account.id and link.tenant_id = portal.tenant_id
          and link.requested_by = actor and orders.deleted_at is null
        order by orders.created_at desc
        limit 50
      ) item
    ), '[]'::jsonb)
  );
end
$$;

create or replace function public.submit_bulk_buyer_order(
  p_request uuid,
  p_account uuid,
  p_lines jsonb,
  p_expected_total integer,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := app_private.require_customer_portal_actor();
  account public.bulk_buyer_accounts;
  portal public.bulk_buyer_portals;
  entry jsonb;
  line jsonb;
  catalog_row record;
  batch_row public.batches;
  balance_row public.fulfillment_stock_balances;
  existing_order record;
  order_id uuid := gen_random_uuid();
  item_id uuid;
  order_number text := 'WEB-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 1, 12));
  line_quantity integer;
  line_price integer;
  line_total integer;
  subtotal integer := 0;
  tax integer;
  shipping integer;
  total integer;
  order_lines jsonb := '[]'::jsonb;
  line_count integer;
  source_location public.fulfillment_locations;
  source_relationship uuid;
  linked_order_id uuid := gen_random_uuid();
  uses_organization_pricing boolean;
  tier_price public.pos_organization_tier_prices;
  kit_price integer;
  note text := nullif(pg_catalog.btrim(coalesce(p_notes, '')), '');
begin
  if actor is null or auth.role() <> 'authenticated' then
    raise exception 'bulk_buyer_authentication_required' using errcode = '42501';
  end if;
  if p_request is null or p_account is null or p_expected_total is null or jsonb_typeof(p_lines) is distinct from 'array'
    or jsonb_array_length(p_lines) = 0 or jsonb_array_length(p_lines) > 50
    or (note is not null and pg_catalog.char_length(note) > 500) then
    raise exception 'bulk_buyer_order_invalid' using errcode = '22023';
  end if;

  select account_row.* into account
  from public.bulk_buyer_accounts account_row
  join public.bulk_buyer_members member on member.account_id = account_row.id
    and member.user_id = actor and member.active
  join public.bulk_buyer_portals portal_row on portal_row.tenant_id = account_row.tenant_id
    and portal_row.enabled
  where account_row.id = p_account and account_row.active
    and exists(select 1 from public.tenants tenant where tenant.id = account_row.tenant_id
      and tenant.status = 'active' and tenant.deleted_at is null)
  for update of account_row;
  if account.id is null then
    raise exception 'bulk_buyer_access_pending' using errcode = '42501';
  end if;
  if account.currency <> 'USD' then raise exception 'bulk_buyer_currency_unavailable' using errcode = '23514'; end if;
  uses_organization_pricing := app_private.organization_pricing_enabled(account.tenant_id);
  if uses_organization_pricing and account.pricing_tier is null then raise exception 'bulk_buyer_pricing_required' using errcode = '23514'; end if;
  select * into portal from public.bulk_buyer_portals where tenant_id = account.tenant_id and enabled;

  select orders.id, orders.order_number, orders.total_cents, orders.payment_status, link.requested_by, link.request_payload
    into existing_order
  from public.bulk_buyer_orders link
  join public.orders orders on orders.id = link.order_id and orders.tenant_id = link.tenant_id
  where link.account_id = account.id and link.request_id = p_request;
  if existing_order.id is not null then
    if existing_order.requested_by <> actor or existing_order.request_payload->'input_lines' is distinct from p_lines
      or existing_order.request_payload->>'notes' is distinct from note
      or (existing_order.request_payload->>'expected_total')::integer is distinct from p_expected_total then
      raise exception 'bulk_buyer_request_conflict' using errcode = '23505';
    end if;
    return jsonb_build_object(
      'status', 'submitted', 'order_id', existing_order.id,
      'order_number', existing_order.order_number, 'total_cents', existing_order.total_cents,
      'payment_status', existing_order.payment_status, 'replayed', true
    );
  end if;

  select * into source_location from public.fulfillment_locations where id = account.fulfillment_location_id and status = 'active' for share;
  if source_location.id is null then raise exception 'bulk_buyer_source_required' using errcode = '23514'; end if;
  perform app_private.validate_fulfillment_stock_location(account.tenant_id, source_location.provider_id, source_location.id);
  if source_location.provider_id is not null then
    select relation.id into source_relationship from public.fulfillment_client_relationships relation
    where relation.provider_id = source_location.provider_id and relation.client_tenant_id = account.tenant_id and relation.status = 'active';
    perform app_private.require_active_fulfillment_relationship(source_relationship, source_location.provider_id, account.tenant_id, 'fulfillment');
  end if;

  select count(*) into line_count
  from jsonb_array_elements(p_lines) item
  where item ->> 'variant_id' is not null and item ->> 'batch_id' is not null;
  if line_count <> jsonb_array_length(p_lines) then
    raise exception 'bulk_buyer_order_invalid' using errcode = '22023';
  end if;
  if exists(
    select 1 from jsonb_array_elements(p_lines) item
    group by item ->> 'variant_id'
    having count(*) > 1
  ) then
    raise exception 'bulk_buyer_duplicate_line' using errcode = '22023';
  end if;

  for entry in select value from jsonb_array_elements(p_lines) order by value->>'batch_id', value->>'variant_id'
  loop
    if jsonb_typeof(entry) is distinct from 'object' or (entry ->> 'variant_id') !~ '^[0-9a-fA-F-]{36}$'
      or (entry ->> 'batch_id') !~ '^[0-9a-fA-F-]{36}$'
      or (entry ->> 'quantity') is null or (entry ->> 'quantity') !~ '^[0-9]{1,6}$' then
      raise exception 'bulk_buyer_order_invalid' using errcode = '22023';
    end if;
    line_quantity := (entry ->> 'quantity')::integer;
    select catalog.*, product.name as product_name, variant.name as variant_name,
      variant.sku, variant.product_id
      into catalog_row
    from public.bulk_buyer_catalog catalog
    join public.product_variants variant on variant.id = catalog.variant_id
      and variant.tenant_id = catalog.tenant_id and variant.status = 'active'
      and variant.deleted_at is null
    join public.products product on product.id = variant.product_id
      and product.tenant_id = catalog.tenant_id and product.status = 'active'
      and product.public_visible and product.deleted_at is null
    where catalog.account_id = account.id and catalog.tenant_id = account.tenant_id
      and catalog.variant_id = (entry ->> 'variant_id')::uuid
      and catalog.batch_id = (entry ->> 'batch_id')::uuid and catalog.active
    for update of catalog;
    select * into batch_row from public.batches
    where id = (entry ->> 'batch_id')::uuid and tenant_id = account.tenant_id
      and variant_id = (entry ->> 'variant_id')::uuid and status = 'available'
      and deleted_at is null and (expires_at is null or expires_at > current_date) for update;
    if catalog_row.id is null or batch_row.id is null
      or line_quantity < catalog_row.minimum_quantity
      or line_quantity > catalog_row.maximum_quantity
      or mod(line_quantity - catalog_row.minimum_quantity, catalog_row.quantity_increment) <> 0
      or line_quantity > batch_row.quantity_available then
      raise exception 'bulk_buyer_stock_or_quantity_invalid' using errcode = '23514';
    end if;
    select coalesce((
      select (tier ->> 'unit_price_cents')::integer
      from pg_catalog.jsonb_array_elements(catalog_row.price_tiers) tier
      where (tier ->> 'minimum_quantity')::integer <= line_quantity
      order by (tier ->> 'minimum_quantity')::integer desc
      limit 1
    ), catalog_row.unit_price_cents) into line_price;
    kit_price := null;
    if uses_organization_pricing then
      select * into tier_price from public.pos_organization_tier_prices where tenant_id = account.tenant_id and sku = catalog_row.sku for share;
      if tier_price.sku is null then raise exception 'bulk_buyer_pricing_required' using errcode = '23514'; end if;
      line_price := case account.pricing_tier when 'tier_2' then tier_price.tier_2_individual_cents else tier_price.tier_3_individual_cents end;
      kit_price := case account.pricing_tier when 'tier_2' then tier_price.tier_2_kit_cents else tier_price.tier_3_kit_cents end;
    end if;
    if line_price::bigint * line_quantity > 2000000000 then
      raise exception 'bulk_buyer_order_invalid' using errcode = '22023';
    end if;
    line_total := case when kit_price is not null then app_private.pos_tier_line_total(line_price, kit_price, line_quantity) else line_price * line_quantity end;
    if line_total < 0 or subtotal::bigint + line_total > 2000000000 then
      raise exception 'bulk_buyer_order_invalid' using errcode = '22023';
    end if;
    subtotal := subtotal + line_total;
    order_lines := order_lines || jsonb_build_array(jsonb_build_object(
      'variant_id', catalog_row.variant_id, 'batch_id', catalog_row.batch_id,
      'product_id', catalog_row.product_id, 'product_name', catalog_row.product_name,
      'variant_name', catalog_row.variant_name, 'sku', catalog_row.sku,
      'quantity', line_quantity, 'unit_price_cents', line_price, 'total_cents', line_total
    ));
  end loop;

  shipping := account.shipping_cents;
  tax := ((subtotal::bigint * account.tax_basis_points + 5000) / 10000)::integer;
  if subtotal::bigint + tax + shipping > 2000000000 then raise exception 'bulk_buyer_order_invalid' using errcode = '22023'; end if;
  total := subtotal + tax + shipping;
  if total <> p_expected_total then raise exception 'bulk_buyer_price_changed' using errcode = '40001'; end if;
  insert into public.orders(
    id, tenant_id, customer_id, order_number, email, status, payment_status,
    currency, subtotal_cents, discount_cents, taxable_amount_cents,
    tax_cents, shipping_cents, total_cents, sales_tax_rate_millionths,
    shipping_address, notes
  )
  select order_id, account.tenant_id, account.customer_id, order_number,
    lower(auth_user.email), 'awaiting_payment', 'pending', account.currency,
    subtotal, 0, subtotal, tax, shipping, total, account.tax_basis_points * 100,
    jsonb_build_object(
      'name', coalesce(address.name, account.name), 'line1', address.line1,
      'line2', address.line2, 'city', address.city, 'region', address.region,
      'postal_code', address.postal_code, 'country', address.country
    ), note
  from auth.users auth_user
  join public.customer_addresses address on address.id = account.address_id
    and address.customer_id = account.customer_id and address.tenant_id = account.tenant_id
    and address.deleted_at is null
  join public.customers customer on customer.id = account.customer_id and customer.tenant_id = account.tenant_id
    and customer.status = 'active' and customer.deleted_at is null
  where auth_user.id = actor;
  if not found then raise exception 'bulk_buyer_address_unavailable' using errcode = '23514'; end if;

  insert into public.bulk_buyer_orders(order_id, tenant_id, account_id, requested_by, request_id, request_payload)
  values(order_id, account.tenant_id, account.id, actor, p_request,
    jsonb_build_object('lines', order_lines, 'input_lines', p_lines, 'notes', note, 'portal', portal.slug, 'expected_total', p_expected_total));

  for line in select value from jsonb_array_elements(order_lines)
  loop
    select * into batch_row from public.batches
    where id = (line ->> 'batch_id')::uuid and tenant_id = account.tenant_id for update;
    if batch_row.id is null or batch_row.quantity_available < (line ->> 'quantity')::integer then
      raise exception 'bulk_buyer_stock_changed' using errcode = '40001';
    end if;
    select balance.* into balance_row
    from public.fulfillment_stock_balances balance
    join public.fulfillment_locations location on location.id = balance.location_id
      and location.id = source_location.id and location.status = 'active'
    where balance.stock_owner_tenant_id = account.tenant_id
      and balance.batch_id = batch_row.id and balance.custodian_provider_id is not distinct from source_location.provider_id
      and balance.quantity_on_hand >= (line ->> 'quantity')::integer
    order by balance.quantity_on_hand desc, balance.id
    limit 1 for update of balance;
    if balance_row.id is null then
      raise exception 'bulk_buyer_stock_unavailable' using errcode = '23514';
    end if;
    update public.batches
    set quantity_available = quantity_available - (line ->> 'quantity')::integer, updated_at = now()
    where id = batch_row.id and quantity_available >= (line ->> 'quantity')::integer;
    if not found then raise exception 'bulk_buyer_stock_changed' using errcode = '40001'; end if;
    perform app_private.apply_fulfillment_stock_delta(
      account.tenant_id, balance_row.custodian_provider_id, balance_row.location_id,
      batch_row.id, -((line ->> 'quantity')::integer), 'bulk_order_reserve',
      'bulk_buyer_order', order_id, p_request, actor
    );
    item_id := gen_random_uuid();
    insert into public.order_items(
      id, tenant_id, order_id, product_id, variant_id, batch_id,
      product_name, sku, quantity, unit_price_cents, total_cents
    ) values(
      item_id, account.tenant_id, order_id, (line ->> 'product_id')::uuid,
      (line ->> 'variant_id')::uuid, batch_row.id, line ->> 'product_name',
      line ->> 'sku', (line ->> 'quantity')::integer,
      (line ->> 'unit_price_cents')::integer, (line ->> 'total_cents')::integer
    );
    insert into public.order_inventory_reservations(
      tenant_id, order_id, order_item_id, batch_id, quantity, status, expires_at
    ) values(account.tenant_id, order_id, item_id, batch_row.id,
      (line ->> 'quantity')::integer, 'allocated', 'infinity');
  end loop;
  insert into public.fulfillment_linked_orders(id,client_tenant_id,provider_id,relationship_id,retail_order_id,
    stock_source_location_id,fulfillment_method,workflow,status,hold_code,created_by)
  values(linked_order_id,account.tenant_id,source_location.provider_id,source_relationship,order_id,source_location.id,
    'shipment',case when source_location.provider_id is null then 'local' else 'client_warehouse' end,'review_required','payment_review',actor);
  insert into public.fulfillment_order_obligations(linked_order_id,obligation_kind,source_order_id,amount_cents,status)
  values(linked_order_id,'retail_revenue',order_id,total,'pending'),(linked_order_id,'fulfillment_fee',null,null,'unpriced');
  insert into public.fulfillment_linked_order_events(linked_order_id,event_type,to_status,to_version,actor_user_id,request_id,evidence)
  values(linked_order_id,'linked','review_required',1,actor,p_request,'{"source":"customer_portal","hold_code":"payment_review"}');
  insert into public.order_status_events(tenant_id, order_id, status, note, actor_user_id, actor_label)
  values(account.tenant_id, order_id, 'awaiting_payment', 'Customer order submitted through the approved buyer portal.', actor, 'Buyer portal');
  insert into public.bulk_buyer_audit(tenant_id, actor_id, action, subject_id)
  values(account.tenant_id, actor, 'order_submitted', order_id);
  return jsonb_build_object(
    'status', 'submitted', 'order_id', order_id, 'order_number', order_number,
    'total_cents', total, 'payment_status', 'pending', 'replayed', false
  );
end
$$;

create or replace function public.list_bulk_buyer_access_requests(p_tenant uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app_private.require_bulk_seller(p_tenant);
  return coalesce((
    select jsonb_agg(to_jsonb(item) order by item.created_at)
    from (
      select request.id, request.email, request.requested_name, request.status,
        request.created_at, request.updated_at
      from public.bulk_buyer_access_requests request
      where request.tenant_id = p_tenant
    ) item
  ), '[]'::jsonb);
end
$$;

create or replace function public.approve_bulk_buyer_access_request(
  p_request uuid,
  p_account uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := app_private.require_fulfillment_actor();
  request_row public.bulk_buyer_access_requests;
  account_row public.bulk_buyer_accounts;
begin
  select * into request_row from public.bulk_buyer_access_requests where id = p_request for update;
  if request_row.id is null then raise exception 'bulk_buyer_request_missing' using errcode = '40400'; end if;
  perform app_private.require_bulk_seller(request_row.tenant_id);
  perform app_private.require_customer_portal_actor();
  if not exists(select 1 from auth.users where id = request_row.user_id and email_confirmed_at is not null
    and deleted_at is null and (banned_until is null or banned_until <= now())) then
    raise exception 'bulk_buyer_verified_email_required' using errcode = '23514';
  end if;
  select * into account_row from public.bulk_buyer_accounts
  where id = p_account and tenant_id = request_row.tenant_id and active for share;
  if account_row.id is null then raise exception 'bulk_buyer_account_required' using errcode = '23514'; end if;
  insert into public.bulk_buyer_members(account_id, user_id, active)
  values(account_row.id, request_row.user_id, true)
  on conflict(account_id, user_id) do update set active = true;
  update public.bulk_buyer_access_requests
  set status = 'approved', reviewed_by = actor, reviewed_at = now(), updated_at = now()
  where id = request_row.id;
  insert into public.bulk_buyer_audit(tenant_id, actor_id, action, subject_id)
  values(request_row.tenant_id, actor, 'access_approved', request_row.id);
  return jsonb_build_object('status', 'approved', 'request_id', request_row.id, 'account_id', account_row.id);
end
$$;

create or replace function public.read_bulk_buyer_management(p_tenant uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app_private.require_bulk_seller(p_tenant);
  return jsonb_build_object(
    'portal', (
      select to_jsonb(portal) from public.bulk_buyer_portals portal where portal.tenant_id = p_tenant
    ),
    'accounts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', account.id, 'name', account.name, 'active', account.active,
        'customer_email', customer.email, 'fulfillment_location_id', account.fulfillment_location_id,
        'commercial_version', account.commercial_version
      ) order by account.name, account.id)
      from public.bulk_buyer_accounts account
      join public.customers customer on customer.id = account.customer_id
        and customer.tenant_id = account.tenant_id
      where account.tenant_id = p_tenant
    ), '[]'::jsonb),
    'locations', coalesce((select jsonb_agg(jsonb_build_object('id', location.id, 'name', location.name)
      order by location.name, location.id)
      from public.fulfillment_locations location where location.status = 'active' and (
        location.client_tenant_id = p_tenant or exists(
          select 1 from public.fulfillment_client_relationships relation
          join public.fulfillment_provider_accounts provider on provider.id = relation.provider_id and provider.status = 'active'
          join public.fulfillment_client_services service on service.relationship_id = relation.id
            and service.service_key = 'fulfillment' and service.status = 'enabled'
          where relation.client_tenant_id = p_tenant and relation.provider_id = location.provider_id and relation.status = 'active'
        ))), '[]'::jsonb),
    'catalog', coalesce((select jsonb_agg(jsonb_build_object('id', catalog.id, 'account_id', catalog.account_id,
      'variant_id', catalog.variant_id,'batch_id',catalog.batch_id,'unit_price_cents',catalog.unit_price_cents,
      'minimum_quantity',catalog.minimum_quantity,'quantity_increment',catalog.quantity_increment,
      'maximum_quantity',catalog.maximum_quantity,'active',catalog.active) order by catalog.id)
      from public.bulk_buyer_catalog catalog where catalog.tenant_id = p_tenant), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object('variant_id',variant.id,'batch_id',batch.id,
      'name',product.name || ' · ' || variant.name || ' · ' || batch.lot_number,'sku',variant.sku,
      'price_cents',variant.price_cents) order by product.name,variant.name,batch.lot_number)
      from public.products product join public.product_variants variant on variant.product_id = product.id and variant.tenant_id = p_tenant
      join public.batches batch on batch.variant_id = variant.id and batch.tenant_id = p_tenant
      where product.tenant_id = p_tenant and product.public_visible and product.status = 'active' and product.deleted_at is null
      and variant.status = 'active' and variant.deleted_at is null and batch.status = 'available' and batch.deleted_at is null
      and (batch.expires_at is null or batch.expires_at > current_date)), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', request.id, 'email', request.email,
        'requested_name', request.requested_name, 'status', request.status,
        'created_at', request.created_at
      ) order by request.created_at)
      from public.bulk_buyer_access_requests request
      where request.tenant_id = p_tenant
    ), '[]'::jsonb)
  );
end
$$;

-- A seller approves the address, terms and fulfillment source explicitly. The
-- separate approval action connects a requesting identity to this account.
create function public.configure_bulk_buyer_portal(p_tenant uuid,p_input jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_bulk_seller(p_tenant);
  return public.manage_bulk_buyer(p_tenant,'portal',p_input);
end $$;
revoke all on function public.configure_bulk_buyer_portal(uuid,jsonb) from public,anon,service_role;
grant execute on function public.configure_bulk_buyer_portal(uuid,jsonb) to authenticated;

create function public.configure_bulk_buyer_catalog(p_tenant uuid,p_input jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_bulk_seller(p_tenant);
  return public.manage_bulk_buyer(p_tenant,'catalog',p_input);
end $$;
revoke all on function public.configure_bulk_buyer_catalog(uuid,jsonb) from public,anon,service_role;
grant execute on function public.configure_bulk_buyer_catalog(uuid,jsonb) to authenticated;

create function public.configure_bulk_buyer_account(p_tenant uuid,p_input jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := app_private.require_fulfillment_actor(); result jsonb; replay jsonb;
  account_id uuid := (p_input->>'id')::uuid; customer_id uuid; address_id uuid;
  account public.bulk_buyer_accounts; location public.fulfillment_locations;
  email_address text := lower(btrim(p_input->>'email'));
begin
  perform app_private.require_bulk_seller(p_tenant);
  if jsonb_typeof(p_input) is distinct from 'object' or nullif(btrim(p_input->>'name'),'') is null
    or char_length(p_input->>'name') not between 2 and 120 or email_address is null
    or email_address !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or nullif(btrim(p_input->>'line1'),'') is null or nullif(btrim(p_input->>'city'),'') is null
    or (p_input->>'region') !~ '^[A-Z]{2}$' or nullif(btrim(p_input->>'postal_code'),'') is null
    or coalesce(p_input->>'country','') <> 'US' or coalesce(p_input->>'currency','') <> 'USD'
    or (p_input->>'shipping_cents') is null or (p_input->>'tax_basis_points') is null then
    raise exception 'bulk_buyer_account_invalid' using errcode = '22023';
  end if;
  select * into location from public.fulfillment_locations where id = (p_input->>'fulfillment_location_id')::uuid for share;
  if location.id is null then raise exception 'bulk_buyer_source_required' using errcode = '23514'; end if;
  perform app_private.validate_fulfillment_stock_location(p_tenant,location.provider_id,location.id);
  replay := app_private.begin_fulfillment_access_request(actor,p_request,'configure_buyer_account',jsonb_build_object('tenant',p_tenant,'input',p_input));
  if replay is not null then return replay; end if;
  if account_id is not null then
    select * into account from public.bulk_buyer_accounts where id = account_id and tenant_id = p_tenant for update;
    if account.id is null then raise exception 'bulk_seller_access_denied' using errcode = '42501'; end if;
    customer_id := account.customer_id;
  else
    select customer.id into customer_id from public.customers customer where tenant_id = p_tenant
      and lower(email) = email_address and status = 'active' and deleted_at is null order by created_at,id limit 1;
    if customer_id is null then
      insert into public.customers(tenant_id,email,first_name) values(p_tenant,email_address,p_input->>'name') returning id into customer_id;
    end if;
  end if;
  insert into public.customer_addresses(tenant_id,customer_id,name,line1,line2,city,region,postal_code,country)
  values(p_tenant,customer_id,p_input->>'name',p_input->>'line1',nullif(p_input->>'line2',''),p_input->>'city',
    p_input->>'region',p_input->>'postal_code','US') returning id into address_id;
  account_id := public.manage_bulk_buyer(p_tenant,'account',p_input || jsonb_build_object('id',account_id,
    'customer_id',customer_id,'address_id',address_id,'active',true));
  update public.bulk_buyer_accounts set fulfillment_location_id = location.id where id = account_id and tenant_id = p_tenant;
  result := jsonb_build_object('account_id',account_id);
  return app_private.finish_fulfillment_access_request(actor,p_request,'configure_buyer_account',jsonb_build_object('tenant',p_tenant,'input',p_input),result);
end $$;
revoke all on function public.configure_bulk_buyer_account(uuid,jsonb,uuid) from public,anon,service_role;
grant execute on function public.configure_bulk_buyer_account(uuid,jsonb,uuid) to authenticated;

create function public.set_bulk_buyer_account_source(p_account uuid,p_location uuid,p_expected_version integer)
returns void language plpgsql security definer set search_path = '' as $$
declare account public.bulk_buyer_accounts; location public.fulfillment_locations;
begin
  select * into account from public.bulk_buyer_accounts where id = p_account for update;
  if account.id is null then raise exception 'bulk_seller_access_denied' using errcode = '42501'; end if;
  perform app_private.require_bulk_seller(account.tenant_id);
  if account.commercial_version is distinct from p_expected_version then
    raise exception 'bulk_buyer_account_changed' using errcode = '40001'; end if;
  select * into location from public.fulfillment_locations where id = p_location for share;
  if location.id is null then raise exception 'bulk_buyer_source_required' using errcode = '23514'; end if;
  perform app_private.validate_fulfillment_stock_location(account.tenant_id,location.provider_id,location.id);
  update public.bulk_buyer_accounts set fulfillment_location_id = location.id,commercial_version = commercial_version + 1 where id = account.id;
  insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id)
  values(account.tenant_id,auth.uid(),'fulfillment_source_approved',account.id);
end $$;
revoke all on function public.set_bulk_buyer_account_source(uuid,uuid,integer) from public,anon,service_role;
grant execute on function public.set_bulk_buyer_account_source(uuid,uuid,integer) to authenticated;

-- Unpaid orders can be withdrawn without inventing payment/refund evidence.
-- The linked workflow keeps the exact source so both inventory representations
-- are restored once, even if the approved account's source changes later.
create function public.cancel_bulk_buyer_order(p_order uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := app_private.require_customer_portal_actor(); customer_order public.orders;
  buyer_order public.bulk_buyer_orders; link public.fulfillment_linked_orders; reservation record;
begin
  if p_request is null then raise exception 'bulk_buyer_order_invalid' using errcode = '22023'; end if;
  select * into buyer_order from public.bulk_buyer_orders where order_id = p_order;
  if buyer_order.requested_by is distinct from actor or not exists(select 1 from public.bulk_buyer_members member
    join public.bulk_buyer_accounts account on account.id = member.account_id and account.active
    join public.tenants tenant on tenant.id = account.tenant_id and tenant.status = 'active' and tenant.deleted_at is null
    where member.account_id = buyer_order.account_id and member.user_id = actor and member.active) then
    raise exception 'bulk_buyer_order_denied' using errcode = '42501'; end if;
  select * into customer_order from public.orders where id = p_order for update;
  select * into link from public.fulfillment_linked_orders where retail_order_id = p_order for update;
  if customer_order.status = 'cancelled' and link.status = 'cancelled' then return jsonb_build_object('status','cancelled'); end if;
  if link.id is null or customer_order.deleted_at is not null or customer_order.status <> 'awaiting_payment' or customer_order.payment_status <> 'pending'
    or link.status <> 'review_required' or link.hold_code <> 'payment_review'
    or exists(select 1 from public.payment_transactions where order_id = p_order)
    or exists(select 1 from public.shipments where order_id = p_order) then
    raise exception 'bulk_buyer_cancellation_requires_review' using errcode = '23514'; end if;
  for reservation in select * from public.order_inventory_reservations
    where order_id = p_order and status = 'allocated' order by batch_id for update loop
    update public.batches set quantity_available = quantity_available + reservation.quantity,updated_at = now()
      where id = reservation.batch_id and tenant_id = customer_order.tenant_id;
    perform app_private.apply_fulfillment_stock_delta(customer_order.tenant_id,link.provider_id,link.stock_source_location_id,
      reservation.batch_id,reservation.quantity,'bulk_order_release','bulk_buyer_order',p_order,p_request,actor);
    update public.order_inventory_reservations set status = 'released',updated_at = now() where id = reservation.id;
  end loop;
  update public.orders set status = 'cancelled',updated_at = now() where id = p_order;
  update public.fulfillment_linked_orders set status = 'cancelled',hold_code = null,version = version + 1,updated_at = now() where id = link.id;
  update public.fulfillment_order_obligations set status = 'cancelled',updated_at = now() where linked_order_id = link.id and obligation_kind = 'retail_revenue';
  insert into public.fulfillment_linked_order_events(linked_order_id,event_type,from_status,to_status,from_version,to_version,actor_user_id,request_id)
  values(link.id,'cancelled',link.status,'cancelled',link.version,link.version+1,actor,p_request);
  insert into public.order_status_events(tenant_id,order_id,status,note,actor_user_id,actor_label)
  values(customer_order.tenant_id,p_order,'cancelled','Unpaid order withdrawn by the customer.',actor,'Buyer portal');
  insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id) values(customer_order.tenant_id,actor,'order_cancelled',p_order);
  return jsonb_build_object('status','cancelled');
end $$;
revoke all on function public.cancel_bulk_buyer_order(uuid,uuid) from public,anon,service_role;
grant execute on function public.cancel_bulk_buyer_order(uuid,uuid) to authenticated;

revoke all on function public.request_bulk_buyer_access(text,text), public.read_bulk_buyer_portal(text,uuid),
  public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text), public.list_bulk_buyer_access_requests(uuid),
  public.approve_bulk_buyer_access_request(uuid,uuid),public.read_bulk_buyer_management(uuid) from public,anon,service_role;
grant execute on function public.request_bulk_buyer_access(text, text) to authenticated;
grant execute on function public.read_bulk_buyer_portal(text,uuid) to authenticated;
grant execute on function public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text) to authenticated;
grant execute on function public.list_bulk_buyer_access_requests(uuid) to authenticated;
grant execute on function public.approve_bulk_buyer_access_request(uuid, uuid) to authenticated;
grant execute on function public.read_bulk_buyer_management(uuid) to authenticated;

commit;
