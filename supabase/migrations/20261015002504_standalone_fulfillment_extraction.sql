-- Standalone fulfillment extraction. No users, records, credentials or named account grants seeded.
-- Reviewed empty target only; never shared Suite.
-- SECTION: schema
-- Extracted from StradaSuite a390fd8a06061d85e948cb9a201c3664685d886c. No production records or credentials.
do $empty_target$ begin
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname in ('public','app_private') and c.relkind in ('r','p','v','m','f','S')
 and not exists(select 1 from pg_depend d where d.classid='pg_class'::regclass and d.objid=c.oid and d.deptype='e'))
 or exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='app_private' and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e'))
 or exists(select 1 from unnest(ARRAY['app_private.apply_fulfillment_stock_delta(uuid,uuid,uuid,uuid,integer,text,text,uuid,uuid,uuid)','app_private.assign_fulfillment_user_code()','app_private.begin_fulfillment_access_request(uuid,uuid,text,jsonb)','app_private.can_manage_fulfillment_client_staff(uuid,uuid,text)','app_private.can_operate_pos_register(uuid,uuid)','app_private.can_work_fulfillment_location(uuid,uuid,text[])','app_private.consume_pos_quote(uuid,uuid,integer,text,text)','app_private.disable_revoked_fulfillment_purchasing_link()','app_private.enforce_fulfillment_client_staff_limit()','app_private.enforce_pos_organization_pricing()','app_private.ensure_fulfillment_user_code(uuid)','app_private.finish_fulfillment_access_request(uuid,uuid,text,jsonb,jsonb)','app_private.fulfillment_role_capabilities(text)','app_private.fulfillment_source_matches_order(uuid,uuid)','app_private.fulfillment_usage_evidence_is_allowed(jsonb)','app_private.guard_shipment_tracking_email_hold()','app_private.has_fulfillment_client_capability(uuid,uuid,text)','app_private.has_fulfillment_provider_capability(uuid,uuid,text)','app_private.is_direct_tenant_owner(uuid,uuid)','app_private.is_fulfillment_client_manager(uuid,uuid)','app_private.is_fulfillment_platform_admin(uuid)','app_private.is_fulfillment_provider_manager(uuid,uuid)','app_private.is_valid_timezone_name(text)','app_private.lock_payment_oauth_v2(uuid)','app_private.normalize_customer_profile_phone(text)','app_private.normalize_merch_partner_identity(text)','app_private.normalize_sms_phone(text)','app_private.pos_tier_line_total(integer,integer,integer)','app_private.reject_fulfillment_immutable_change()','app_private.reject_fulfillment_reconciliation_proof_mutation()','app_private.reject_order_payment_record_mutation()','app_private.require_active_fulfillment_relationship(uuid,uuid,uuid,text)','app_private.require_bulk_seller(uuid)','app_private.require_fulfillment_actor()','app_private.require_fulfillment_workspace(uuid)','app_private.valid_bulk_price_tiers(jsonb)','app_private.validate_customer_profile_source_url(text)','app_private.validate_fulfillment_stock_location(uuid,uuid,uuid)','public.accept_fulfillment_client_relationship(uuid,integer,uuid)','public.accept_fulfillment_staff_invitation(uuid,integer,uuid)','public.activate_pos_reader_registration(uuid,uuid,uuid,uuid,uuid,text,text,uuid,jsonb)','public.assign_pos_register(uuid,uuid,text,text,integer,uuid)','public.attach_pos_hardware_checkout(uuid,text,jsonb)','public.attach_pos_payment_link(uuid,text,text,text)','public.begin_pos_hardware_sale(uuid,integer,uuid,uuid)','public.begin_pos_online_sale(uuid,integer,uuid,text,uuid)','public.close_pos_register_session(uuid,integer,integer,uuid)','public.complete_fulfillment_provider_export(uuid,text,text,jsonb,timestamptz)','public.complete_pos_cash_sale(uuid,integer,uuid,integer,uuid)','public.configure_fulfillment_provider_profile(uuid,text,text,text,text,integer,uuid)','public.configure_pos_hardware_capability(uuid,uuid,text,text,integer,uuid)','public.configure_pos_tax_coverage(uuid,text,text,integer,uuid)','public.create_fulfillment_location(text,uuid,uuid,text,text,text,text,jsonb,uuid)','public.create_pos_register(uuid,uuid,text,text,boolean,uuid)','public.decide_fulfillment_sku_mapping(uuid,text,integer,uuid)','public.dispatch_fulfillment_transfer(uuid,integer,uuid)','public.initialize_fulfillment_batch_stock(uuid,uuid,uuid,uuid,uuid)','public.invite_fulfillment_staff(text,uuid,uuid,text,text,timestamptz,uuid)','public.invite_fulfillment_staff_v2(text,uuid,uuid,text,text,uuid)','public.is_fulfillment_invitation_email_eligible(uuid)','public.link_fulfillment_order_workflow(uuid,uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,uuid)','public.link_fulfillment_purchasing_account(uuid,uuid,uuid)','public.list_fulfillment_access_contexts()','public.list_fulfillment_admin_overview()','public.list_fulfillment_pending_invitations()','public.list_fulfillment_pending_relationships()','public.list_fulfillment_workspaces()','public.manage_bulk_buyer(uuid,text,jsonb)','public.open_fulfillment_provider_support_case(uuid,uuid,text,text,text,uuid)','public.open_pos_register_session(uuid,integer,uuid)','public.pos_quote_v1(uuid,uuid,uuid,text,text,text,jsonb,integer,uuid)','public.pos_quote_v2(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid)','public.pos_quote_v3(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid,uuid)','public.process_payment_webhook(text,text,text,text,text,jsonb,uuid,uuid,uuid,uuid,text,integer,text)','public.process_stripe_financial_event(uuid,uuid,text,text,uuid,uuid,text,text,text,integer,text,integer,text,text,text,text,timestamptz,text)','public.process_verified_payment_webhook(text,text,text,text,text,jsonb,uuid,uuid,uuid,uuid,text,integer,text,text)','public.propose_fulfillment_sku_mapping(uuid,uuid,uuid,uuid)','public.read_fulfillment_access_management(uuid,uuid)','public.read_fulfillment_inventory_configuration(uuid,uuid)','public.read_fulfillment_linked_orders(uuid)','public.read_fulfillment_operations(uuid)','public.read_fulfillment_operations_v2(uuid,text,text,integer)','public.read_fulfillment_packing_sheet(uuid,uuid)','public.read_fulfillment_provider_readiness(uuid)','public.read_fulfillment_stock_workspace(uuid,uuid)','public.read_fulfillment_workspace_profile(uuid)','public.read_my_fulfillment_user_code()','public.read_pos_hardware_workspace(uuid)','public.read_pos_seller_workspace(uuid)','public.read_pos_seller_workspace_v2(uuid)','public.read_pos_workspace(uuid)','public.receive_fulfillment_return(uuid,uuid,jsonb,uuid)','public.receive_fulfillment_transfer(uuid,integer,jsonb,uuid)','public.reconcile_pos_hardware_attempt(uuid,text,timestamptz,text,jsonb)','public.reconcile_pos_payment_attempt(uuid,text,timestamptz,text,jsonb)','public.record_bulk_warehouse_shipment(uuid,uuid,text,text)','public.record_fulfillment_link_cancellation(uuid,integer,uuid)','public.record_fulfillment_provider_recovery_event(uuid,text,text,jsonb,uuid)','public.record_fulfillment_tracking(uuid,uuid,uuid,text,text)','public.register_fulfillment_order_split(uuid,jsonb,uuid)','public.register_fulfillment_provider(uuid,text,text[],uuid)','public.release_order_inventory_reservations(uuid)','public.request_fulfillment_client_relationship(uuid,uuid,text[],uuid)','public.request_fulfillment_provider_export(uuid,text,text,uuid)','public.request_fulfillment_transfer(uuid,uuid,boolean,jsonb,uuid)','public.request_pos_refund(uuid,integer,text,uuid)','public.review_fulfillment_provider_readiness(uuid,text,text,text,jsonb,boolean,integer,uuid)','public.revoke_fulfillment_client_relationship(uuid,integer,uuid)','public.revoke_fulfillment_staff_invitation(uuid,integer,uuid)','public.revoke_oauth_payment_provider(text,text,text,text,text,timestamptz)','public.set_fulfillment_location_assignment(uuid,text,uuid,text,text,integer,uuid)','public.set_fulfillment_provider_software_entitlement(uuid,text,integer,uuid)','public.set_fulfillment_provider_status(uuid,text,integer,uuid)','public.set_fulfillment_staff_status(uuid,text,text,integer,uuid)','public.transfer_fulfillment_client_ownership(uuid,uuid,integer,integer,uuid)','public.update_fulfillment_workspace_profile(uuid,text,text,timestamptz)']::text[]) signature where to_regprocedure(signature) is not null)
 then raise exception 'standalone_requires_empty_application_database';end if;
end $empty_target$;
create schema if not exists app_private;
create extension if not exists pgcrypto;


create or replace function app_private.fulfillment_usage_evidence_is_allowed(payload jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  with recursive evidence_nodes(key, value) as (
    select null::text, payload
    union all
    select child.key, child.value
    from evidence_nodes parent
    cross join lateral pg_catalog.jsonb_each(
      case
        when pg_catalog.jsonb_typeof(parent.value) = 'object' then parent.value
        else '{}'::jsonb
      end
    ) child
  )
  select pg_catalog.jsonb_typeof(payload) = 'object'
    and pg_catalog.octet_length(payload::text) <= 32768
    and not exists (
      select 1
      from pg_catalog.jsonb_object_keys(
        case when pg_catalog.jsonb_typeof(payload) = 'object' then payload else '{}'::jsonb end
      ) as evidence_key(key)
      where evidence_key.key <> all (array[
        'amount',
        'currency',
        'document_id',
        'document_sha256',
        'document_type',
        'attestation_version',
        'lot_id',
        'material_sku',
        'measurement_end',
        'measurement_start',
        'notes',
        'order_number',
        'provider',
        'provider_account_owner',
        'provider_reconciliation_id',
        'shipment_id',
        'source_snapshot',
        'source_url',
        'transaction_id'
      ]::text[])
    )
    and not exists (
      select 1
      from evidence_nodes node
      where (
        node.key is not null
        and pg_catalog.lower(node.key) ~ '(address|card|credential|customer|email|password|phone|raw_response|secret|token)'
      )
      or (
        pg_catalog.jsonb_typeof(node.value) = 'array'
      )
      or (
        pg_catalog.jsonb_typeof(node.value) = 'string'
        and pg_catalog.length(node.value #>> '{}') > 2048
      )
      or (
        pg_catalog.jsonb_typeof(node.value) = 'string'
        and (node.value #>> '{}') ~* '([[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}|bearer[[:space:]]+|sk_(live|test)_|rk_(live|test)_|api[_-]?key|access[_-]?token|password|secret)'
      )
    )
    and (
      not payload ? 'source_snapshot'
      or pg_catalog.jsonb_typeof(payload->'source_snapshot') = 'object'
    )
    and (
      not payload ? 'notes'
      or (
        pg_catalog.jsonb_typeof(payload->'notes') = 'string'
        and pg_catalog.length(payload->>'notes') <= 1000
      )
    )
    and (
      not payload ? 'source_url'
      or (
        pg_catalog.jsonb_typeof(payload->'source_url') = 'string'
        and pg_catalog.length(payload->>'source_url') between 9 and 2048
        and payload->>'source_url' ~ '^https://[^[:space:]@?#]+$'
      )
    );
$$;
-- Billing periods and invoice numbers depend on PostgreSQL resolving this
-- value consistently. Keep the validator private and exact: callers must
-- store a name exposed by pg_timezone_names, not a silently trimmed/coerced
-- value. That catalog deliberately includes IANA links and PostgreSQL legacy
-- names such as US/Central and EST, but not tokens available only through
-- pg_timezone_abbrevs.
create or replace function app_private.is_valid_timezone_name(candidate_timezone text)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select candidate_timezone is not null
    and pg_catalog.length(candidate_timezone) between 1 and 100
    and candidate_timezone = pg_catalog.btrim(candidate_timezone)
    and exists (
      select 1
      from pg_catalog.pg_timezone_names timezone_definition
      where timezone_definition.name = candidate_timezone
    );
$$;


create or replace function app_private.normalize_merch_partner_identity(value text)
returns text
language sql
immutable
strict
set search_path = ''
as $$
  select pg_catalog.lower(
    pg_catalog.regexp_replace(pg_catalog.btrim(value), '[^[:alnum:]]+', '', 'g')
  );
$$;


create or replace function app_private.normalize_sms_phone(target_phone text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  digits text;
begin
  if target_phone is null or btrim(target_phone) = '' then
    return null;
  end if;

  digits := regexp_replace(target_phone, '[^0-9]', '', 'g');

  if length(digits) = 10 then
    return '+1' || digits;
  end if;

  if length(digits) = 11 and left(digits, 1) = '1' then
    return '+' || digits;
  end if;

  if target_phone ~ '^\+[1-9][0-9]{7,14}$' then
    return target_phone;
  end if;

  return null;
end;
$$;

create function app_private.valid_bulk_price_tiers(tiers jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare t jsonb; seen integer[]:='{}'; q integer; price integer; begin
  if jsonb_typeof(tiers) is distinct from 'array' or jsonb_array_length(tiers)>20 then return false; end if;
  for t in select value from jsonb_array_elements(tiers) loop
    if jsonb_typeof(t->'minimum_quantity') is distinct from 'number' or jsonb_typeof(t->'unit_price_cents') is distinct from 'number'
      or (t->>'minimum_quantity') !~ '^[0-9]+$' or (t->>'unit_price_cents') !~ '^[0-9]+$' then return false; end if;
    q:=(t->>'minimum_quantity')::integer; price:=(t->>'unit_price_cents')::integer;
    if q not between 1 and 100000 or price not between 1 and 100000000 or q=any(seen) then return false; end if;
    seen:=array_append(seen,q);
  end loop;
  return true;
exception when others then return false;
end $$;


create or replace function app_private.validate_customer_profile_source_url(
  candidate_url text
)
returns text
language plpgsql
immutable
set search_path = ''
as $function$
declare
  normalized_url text := nullif(candidate_url, '');
  remainder text;
  authority text;
  host_part text;
  port_part text;
  authority_suffix text;
  close_bracket integer;
  colon_count integer;
  host_label text;
  parsed_address pg_catalog.inet;
begin
  if normalized_url is null then
    return null;
  end if;

  if pg_catalog.char_length(normalized_url) > 2000
    or normalized_url <> pg_catalog.btrim(normalized_url)
    or normalized_url !~ '^[!-~]+$'
    or normalized_url !~ '^https://'
    or normalized_url ~ '[@?#\\]'
    or normalized_url ~* '%(25)*(40|3f|23|5c|0[0-9a-f]|1[0-9a-f]|20|7f)'
    or pg_catalog.strpos(
      pg_catalog.regexp_replace(normalized_url, '%[0-9A-Fa-f]{2}', '', 'g'),
      '%'
    ) > 0
  then
    raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
  end if;

  remainder := pg_catalog.substr(normalized_url, 9);
  authority := pg_catalog.split_part(remainder, '/', 1);
  if authority = '' then
    raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
  end if;

  if pg_catalog.left(authority, 1) = '[' then
    close_bracket := pg_catalog.strpos(authority, ']');
    if close_bracket <= 2 then
      raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
    end if;
    host_part := pg_catalog.substr(authority, 2, close_bracket - 2);
    authority_suffix := pg_catalog.substr(authority, close_bracket + 1);
    if authority_suffix <> '' then
      if authority_suffix !~ '^:[0-9]{1,5}$' then
        raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
      end if;
      port_part := pg_catalog.substr(authority_suffix, 2);
    end if;
    begin
      parsed_address := host_part::pg_catalog.inet;
      if pg_catalog.family(parsed_address) <> 6
        or pg_catalog.masklen(parsed_address) <> 128 then
        raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
      end if;
    exception
      when invalid_text_representation then
        raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
    end;
  else
    colon_count := pg_catalog.char_length(authority)
      - pg_catalog.char_length(pg_catalog.replace(authority, ':', ''));
    if colon_count > 1 then
      raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
    elsif colon_count = 1 then
      host_part := pg_catalog.split_part(authority, ':', 1);
      port_part := pg_catalog.split_part(authority, ':', 2);
      if port_part !~ '^[0-9]{1,5}$' then
        raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
      end if;
    else
      host_part := authority;
    end if;

    if host_part = '' or pg_catalog.char_length(host_part) > 253 then
      raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
    end if;

    if host_part ~ '^[0-9.]+$' then
      begin
        parsed_address := host_part::pg_catalog.inet;
        if pg_catalog.family(parsed_address) <> 4
          or pg_catalog.masklen(parsed_address) <> 32 then
          raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
        end if;
      exception
        when invalid_text_representation then
          raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
      end;
    else
      foreach host_label in array pg_catalog.string_to_array(host_part, '.')
      loop
        if pg_catalog.char_length(host_label) not between 1 and 63
          or host_label !~ '^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$'
        then
          raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
        end if;
      end loop;
    end if;
  end if;

  if port_part is not null
    and (port_part::integer < 1 or port_part::integer > 65535)
  then
    raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
  end if;

  return normalized_url;
end;
$function$;


create or replace function app_private.normalize_customer_profile_phone(
  candidate_phone text
)
returns text
language sql
immutable
set search_path = ''
as $function$
  select app_private.normalize_sms_phone(
    nullif(pg_catalog.btrim(candidate_phone), '')
  );
$function$;
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  status text not null default 'active' check (status in ('active', 'suspended', 'archived')),
  support_email text not null,
  public_contact_email text,
  branding jsonb not null default '{}'::jsonb,
  compliance_profile jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.profiles (
  id uuid primary key,
  display_name text,
  email text unique,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.tenant_members (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'operator', 'viewer')),
  status text not null default 'active' check (status in ('invited', 'active', 'disabled')),
  invited_email text,
  invited_at timestamptz,
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, user_id)
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.product_categories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  slug text not null,
  description text,
  status text not null default 'active' check (status in ('active', 'hidden', 'archived')),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (tenant_id, slug)
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.products (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  category_id uuid references public.product_categories(id) on delete set null,
  name text not null,
  slug text not null,
  short_description text,
  description text,
  classification text not null check (classification in ('research_only', 'cosmetic', 'supplement', 'prescription', 'compounded', 'other_regulated')),
  status text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  public_visible boolean not null default false,
  requires_age_gate boolean not null default false,
  compliance_summary text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (tenant_id, slug)
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  sku text,
  name text not null,
  option_values jsonb not null default '{}'::jsonb,
  price_cents integer not null default 0 check (price_cents >= 0),
  currency text not null default 'USD',
  status text not null default 'active' check (status in ('active', 'hidden', 'archived')),
  public_visible boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (tenant_id, sku)
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.product_images (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete cascade,
  url text not null,
  alt_text text,
  sort_order integer not null default 0,
  is_primary boolean not null default false,
  status text not null default 'active' check (status in ('active', 'hidden', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.batches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete set null,
  lot_number text not null,
  status text not null default 'quarantined' check (status in ('quarantined', 'available', 'held', 'recalled', 'expired', 'depleted')),
  manufactured_at date,
  expires_at date,
  quantity_received integer not null default 0 check (quantity_received >= 0),
  quantity_available integer not null default 0 check (quantity_available >= 0),
  storage_notes text,
  public_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (tenant_id, lot_number)
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.customers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  email text,
  phone text,
  first_name text,
  last_name text,
  status text not null default 'active' check (status in ('active', 'blocked', 'archived')),
  tags text[] not null default '{}'::text[],
  marketing_email_opt_in boolean not null default false,
  sms_opt_in boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  kind text not null default 'shipping' check (kind in ('shipping', 'billing')),
  name text,
  line1 text not null,
  line2 text,
  city text not null,
  region text not null,
  postal_code text not null,
  country text not null default 'US',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  order_number text not null,
  email text,
  phone text,
  status text not null default 'pending' check (status in ('pending', 'awaiting_payment', 'paid', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded')),
  payment_status text not null default 'pending' check (payment_status in ('not_required', 'pending', 'authorized', 'paid', 'failed', 'refunded')),
  currency text not null default 'USD',
  subtotal_cents integer not null default 0 check (subtotal_cents >= 0),
  tax_cents integer not null default 0 check (tax_cents >= 0),
  shipping_cents integer not null default 0 check (shipping_cents >= 0),
  total_cents integer not null default 0 check (total_cents >= 0),
  compliance_hold boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (tenant_id, order_number)
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  variant_id uuid references public.product_variants(id) on delete set null,
  batch_id uuid references public.batches(id) on delete set null,
  product_name text not null,
  sku text,
  quantity integer not null check (quantity > 0),
  unit_price_cents integer not null check (unit_price_cents >= 0),
  total_cents integer not null check (total_cents >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.order_status_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  status text not null,
  note text,
  actor_user_id uuid,
  actor_label text,
  created_at timestamptz not null default now()
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.shipments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  carrier text,
  service text,
  tracking_number text,
  status text not null default 'pending' check (status in ('pending', 'label_created', 'in_transit', 'delivered', 'exception', 'returned')),
  shipped_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.shipment_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  shipment_id uuid not null references public.shipments(id) on delete cascade,
  status text not null,
  occurred_at timestamptz not null default now(),
  location text,
  details text,
  created_at timestamptz not null default now()
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.payment_providers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  provider_type text not null check (provider_type in ('manual_invoice', 'external_checkout', 'stripe', 'authorize_net', 'nmi')),
  status text not null default 'inactive' check (status in ('inactive', 'active', 'testing', 'disabled')),
  display_name text not null,
  config_public jsonb not null default '{}'::jsonb,
  config_secret_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  provider_id uuid references public.payment_providers(id) on delete set null,
  provider_type text not null,
  external_id text,
  status text not null default 'pending' check (status in ('pending', 'authorized', 'paid', 'failed', 'refunded', 'voided')),
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null default 'USD',
  raw_response jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.email_templates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  template_key text not null,
  name text not null,
  subject text not null,
  body_html text,
  body_text text,
  status text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (tenant_id, template_key)
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.email_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  order_id uuid references public.orders(id) on delete set null,
  template_id uuid references public.email_templates(id) on delete set null,
  provider text,
  external_id text,
  event_type text not null,
  status text not null default 'queued' check (status in ('queued', 'sent', 'delivered', 'opened', 'clicked', 'bounced', 'failed')),
  to_email text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  actor_user_id uuid,
  actor_label text,
  action text not null,
  resource_type text,
  resource_id uuid,
  ip_address inet,
  user_agent text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql


create table public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  provider text not null,
  event_type text not null,
  external_id text,
  status text not null default 'received' check (status in ('received', 'processed', 'failed', 'ignored')),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  payload_hash text,
  error_message text,
  attempts integer not null default 0 check (attempts >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql

create index tenant_members_tenant_user_idx on public.tenant_members(tenant_id, user_id);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql

create index tenant_members_user_status_idx on public.tenant_members(user_id, status);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql

create index product_categories_tenant_id_idx on public.product_categories(tenant_id);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql

create index products_tenant_status_idx on public.products(tenant_id, status, public_visible);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql

create index product_variants_product_id_idx on public.product_variants(product_id);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql

create index product_images_product_id_idx on public.product_images(product_id);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql

create index batches_product_lot_idx on public.batches(product_id, lot_number);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql

create index customers_tenant_email_idx on public.customers(tenant_id, email);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql

create index orders_tenant_created_idx on public.orders(tenant_id, created_at desc);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql

create index order_items_order_id_idx on public.order_items(order_id);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql

create index shipments_order_id_idx on public.shipments(order_id);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql

create index payment_transactions_order_id_idx on public.payment_transactions(order_id);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql

create index email_events_tenant_created_idx on public.email_events(tenant_id, created_at desc);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql

create index audit_logs_tenant_created_idx on public.audit_logs(tenant_id, created_at desc);
-- source: supabase/migrations/20260626215422_phase_2_core_schema.sql

create index webhook_events_tenant_status_idx on public.webhook_events(tenant_id, status);
-- source: supabase/migrations/20260628154000_growth_marketing_discounts_education.sql
alter table public.orders
  add column if not exists discount_code_id uuid,
  add column if not exists discount_code text,
  add column if not exists discount_cents integer not null default 0 check (discount_cents >= 0);
-- source: supabase/migrations/20260628154000_growth_marketing_discounts_education.sql


create table if not exists public.discount_codes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  name text not null,
  description text,
  discount_type text not null check (discount_type in ('percent', 'fixed_amount')),
  percent_off numeric(5,2) check (percent_off is null or (percent_off > 0 and percent_off <= 100)),
  amount_off_cents integer check (amount_off_cents is null or amount_off_cents > 0),
  currency text not null default 'USD',
  minimum_order_cents integer not null default 0 check (minimum_order_cents >= 0),
  usage_limit integer check (usage_limit is null or usage_limit > 0),
  usage_count integer not null default 0 check (usage_count >= 0),
  starts_at timestamptz,
  ends_at timestamptz,
  status text not null default 'draft' check (status in ('draft', 'active', 'paused', 'expired', 'archived')),
  applies_to text not null default 'all_products' check (applies_to in ('all_products', 'selected_products')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (tenant_id, code),
  check (
    (discount_type = 'percent' and percent_off is not null and amount_off_cents is null)
    or
    (discount_type = 'fixed_amount' and amount_off_cents is not null and percent_off is null)
  )
);
-- source: supabase/migrations/20260628154000_growth_marketing_discounts_education.sql


alter table public.orders
  drop constraint if exists orders_discount_code_id_fkey,
  add constraint orders_discount_code_id_fkey foreign key (discount_code_id) references public.discount_codes(id) on delete set null;
-- source: supabase/migrations/20260628154000_growth_marketing_discounts_education.sql


create table if not exists public.email_segments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  description text,
  filter_type text not null default 'all_opted_in' check (filter_type in ('all_opted_in', 'tag', 'status')),
  filter_value text,
  status text not null default 'active' check (status in ('active', 'paused', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (tenant_id, name)
);
-- source: supabase/migrations/20260628154000_growth_marketing_discounts_education.sql


create table if not exists public.email_campaigns (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  segment_id uuid references public.email_segments(id) on delete set null,
  name text not null,
  subject text not null,
  preview_text text,
  body_text text not null,
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'queued', 'sent', 'paused', 'archived')),
  scheduled_at timestamptz,
  queued_at timestamptz,
  sent_at timestamptz,
  recipient_count integer not null default 0 check (recipient_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
-- source: supabase/migrations/20260628154000_growth_marketing_discounts_education.sql


create index if not exists discount_codes_tenant_status_idx on public.discount_codes(tenant_id, status);
-- source: supabase/migrations/20260628154000_growth_marketing_discounts_education.sql

create index if not exists discount_codes_tenant_code_idx on public.discount_codes(tenant_id, lower(code));
-- source: supabase/migrations/20260628154000_growth_marketing_discounts_education.sql

create index if not exists email_segments_tenant_status_idx on public.email_segments(tenant_id, status);
-- source: supabase/migrations/20260628154000_growth_marketing_discounts_education.sql

create index if not exists email_campaigns_tenant_status_idx on public.email_campaigns(tenant_id, status, created_at desc);
-- source: supabase/migrations/20260628193000_tenant_plan_entitlements.sql
alter table public.tenants
  add column if not exists plan_key text not null default 'operate',
  add column if not exists subscription_status text not null default 'trialing',
  add column if not exists setup_fee_cents integer not null default 120000 check (setup_fee_cents >= 0),
  add column if not exists plan_started_at timestamptz not null default now();
-- source: supabase/migrations/20260628193000_tenant_plan_entitlements.sql


create index if not exists tenants_plan_status_idx on public.tenants(plan_key, subscription_status);
-- source: supabase/migrations/20260630001000_platform_members.sql
create table if not exists public.platform_members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'support', 'viewer')),
  status text not null default 'active' check (status in ('active', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id)
);
-- source: supabase/migrations/20260630001000_platform_members.sql


create index if not exists platform_members_user_status_idx
  on public.platform_members(user_id, status);
-- source: supabase/migrations/20260630001000_platform_members.sql


alter table public.platform_members enable row level security;
-- source: supabase/migrations/20260630104500_remove_launch_plan_pricing.sql


alter table public.tenants
  alter column plan_key set default 'operate',
  alter column setup_fee_cents set default 120000;
-- source: supabase/migrations/20260630104500_remove_launch_plan_pricing.sql


alter table public.tenants
  drop constraint if exists tenants_plan_key_check;
-- source: supabase/migrations/20260630104500_remove_launch_plan_pricing.sql


alter table public.tenants
  add constraint tenants_plan_key_check check (plan_key in ('operate', 'scale'));
-- source: supabase/migrations/20260701170000_tenant_payment_processors.sql
alter table public.payment_providers
  drop constraint if exists payment_providers_provider_type_check;
-- source: supabase/migrations/20260701170000_tenant_payment_processors.sql


alter table public.payment_providers
  add constraint payment_providers_provider_type_check
  check (
    provider_type in (
      'manual_invoice',
      'external_checkout',
      'stripe_connect',
      'square',
      'payarc',
      'advent'
    )
  );
-- source: supabase/migrations/20260701170000_tenant_payment_processors.sql


alter table public.payment_providers
  add column if not exists is_default boolean not null default false,
  add column if not exists onboarding_status text not null default 'not_started'
    check (onboarding_status in ('not_started', 'pending', 'connected', 'action_required', 'disabled')),
  add column if not exists health_status text not null default 'unknown'
    check (health_status in ('unknown', 'healthy', 'warning', 'error')),
  add column if not exists environment text not null default 'test'
    check (environment in ('test', 'live')),
  add column if not exists external_account_id text,
  add column if not exists external_location_id text;
-- source: supabase/migrations/20260701170000_tenant_payment_processors.sql


create unique index if not exists payment_providers_one_default_idx
  on public.payment_providers(tenant_id)
  where is_default = true and deleted_at is null;
-- source: supabase/migrations/20260701170000_tenant_payment_processors.sql


create table if not exists public.payment_provider_secrets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  provider_id uuid not null references public.payment_providers(id) on delete cascade,
  secret_kind text not null default 'api_credentials',
  credentials_encrypted text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(provider_id, secret_kind)
);
-- source: supabase/migrations/20260701170000_tenant_payment_processors.sql


create index if not exists payment_provider_secrets_tenant_idx
  on public.payment_provider_secrets(tenant_id);
-- source: supabase/migrations/20260701170000_tenant_payment_processors.sql


alter table public.payment_provider_secrets enable row level security;
-- source: supabase/migrations/20260706160000_customer_accounts.sql
alter table public.customers
  add column if not exists organization text,
  add column if not exists profile_notes text,
  add column if not exists metadata jsonb not null default '{}'::jsonb,
  add column if not exists last_seen_at timestamptz;
-- source: supabase/migrations/20260706160000_customer_accounts.sql


create index if not exists customers_tenant_last_seen_idx
  on public.customers(tenant_id, last_seen_at desc nulls last)
  where deleted_at is null;
-- source: supabase/migrations/20260709183000_tenant_shippo_api_keys.sql

alter table public.orders
  add column if not exists shippo_order_id text;
-- source: supabase/migrations/20260709183000_tenant_shippo_api_keys.sql

create unique index if not exists orders_tenant_shippo_order_id_key
  on public.orders (tenant_id, shippo_order_id)
  where shippo_order_id is not null;
-- source: supabase/migrations/20260709222303_tenant_flat_rate_shipping.sql
alter table public.tenants
  add column if not exists flat_rate_shipping_cents integer
  check (flat_rate_shipping_cents is null or flat_rate_shipping_cents >= 0);
-- source: supabase/migrations/20260710013507_inventory_automation.sql
create table if not exists public.inventory_automation_settings (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  enabled boolean not null default false,
  low_stock_threshold integer not null default 10 check (low_stock_threshold >= 0),
  reorder_target integer not null default 25 check (reorder_target > 0),
  create_reorder_drafts boolean not null default true,
  auto_hide_out_of_stock boolean not null default false,
  notify_email text,
  last_run_at timestamptz,
  last_run_status text not null default 'never' check (last_run_status in ('never', 'running', 'succeeded', 'failed')),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (reorder_target >= low_stock_threshold)
);
-- source: supabase/migrations/20260710013507_inventory_automation.sql

alter table public.inventory_automation_settings enable row level security;
-- source: supabase/migrations/20260710105824_fulfillment_distribution_packages.sql
-- Add Shane's July 2026 package structure without repricing existing quoted deals.
-- `operate` remains a legacy key. Existing `scale` accounts move to `scale_legacy`
-- so their old $400/$1,200 entitlement remains distinct from the new Scale Suite.
alter table public.tenants
  drop constraint if exists tenants_plan_key_check;
-- source: supabase/migrations/20260710105824_fulfillment_distribution_packages.sql


alter table public.tenants
  alter column plan_key set default 'launch',
  alter column setup_fee_cents set default 250000;
-- source: supabase/migrations/20260710105824_fulfillment_distribution_packages.sql


alter table public.tenants
  add column if not exists billing_grace_ends_at timestamptz;
-- source: supabase/migrations/20260710105824_fulfillment_distribution_packages.sql


alter table public.tenants
  add constraint tenants_plan_key_check
  check (plan_key in ('launch', 'operator', 'scale', 'operate', 'scale_legacy'));
-- source: supabase/migrations/20260710105824_fulfillment_distribution_packages.sql


create table if not exists public.tenant_fulfillment_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null unique references public.tenants(id) on delete cascade,
  status text not null default 'interest_submitted'
    check (status in ('interest_submitted', 'in_review', 'needs_info', 'quoted', 'accepted', 'declined', 'withdrawn', 'paused', 'closed')),
  submitted_by_user_id uuid references auth.users(id) on delete set null,
  order_volume_tier text,
  active_product_count integer check (active_product_count is null or active_product_count >= 0),
  temperature_needs text check (temperature_needs is null or temperature_needs in ('no', 'yes', 'unsure')),
  tenant_notes text,
  estimates_acknowledged boolean not null default false,
  acknowledgement_version text,
  acknowledged_at timestamptz,
  quoted_initiation_cents integer check (quoted_initiation_cents is null or quoted_initiation_cents >= 0),
  quoted_monthly_cents integer check (quoted_monthly_cents is null or quoted_monthly_cents >= 0),
  quote_currency text not null default 'usd' check (quote_currency ~ '^[a-z]{3}$'),
  quote_line_items jsonb not null default '[]'::jsonb,
  quote_notes text,
  internal_notes text,
  quote_expires_at date,
  quote_version integer not null default 0 check (quote_version >= 0),
  quote_terms_hash text,
  assigned_to_user_id uuid references auth.users(id) on delete set null,
  quoted_by_user_id uuid references auth.users(id) on delete set null,
  quoted_at timestamptz,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenant_fulfillment_requests_acknowledgement_check check (
    status in ('withdrawn', 'declined', 'closed')
    or (
      estimates_acknowledged = true
      and acknowledgement_version is not null
      and acknowledged_at is not null
    )
  )
);
-- source: supabase/migrations/20260710105824_fulfillment_distribution_packages.sql


alter table public.tenant_fulfillment_requests
  add column if not exists submitted_by_user_id uuid references auth.users(id) on delete set null,
  add column if not exists acknowledgement_version text,
  add column if not exists acknowledged_at timestamptz,
  add column if not exists quote_currency text not null default 'usd',
  add column if not exists quote_line_items jsonb not null default '[]'::jsonb,
  add column if not exists internal_notes text,
  add column if not exists quote_expires_at date,
  add column if not exists quote_version integer not null default 0,
  add column if not exists quote_terms_hash text,
  add column if not exists assigned_to_user_id uuid references auth.users(id) on delete set null;
-- source: supabase/migrations/20260710105824_fulfillment_distribution_packages.sql


alter table public.tenant_fulfillment_requests
  drop constraint if exists tenant_fulfillment_requests_status_check,
  drop constraint if exists tenant_fulfillment_requests_acknowledgement_check,
  drop constraint if exists tenant_fulfillment_requests_quote_version_check;
-- source: supabase/migrations/20260710105824_fulfillment_distribution_packages.sql


alter table public.tenant_fulfillment_requests
  add constraint tenant_fulfillment_requests_status_check
  check (status in ('interest_submitted', 'in_review', 'needs_info', 'quoted', 'accepted', 'declined', 'withdrawn', 'paused', 'closed')),
  add constraint tenant_fulfillment_requests_quote_version_check
  check (quote_version >= 0),
  add constraint tenant_fulfillment_requests_acknowledgement_check check (
    status in ('withdrawn', 'declined', 'closed')
    or (
      estimates_acknowledged = true
      and acknowledgement_version is not null
      and acknowledged_at is not null
    )
  );
-- source: supabase/migrations/20260710105824_fulfillment_distribution_packages.sql


-- Invites may exist before the invited person creates a profile. Active members
-- must still be tied to a real profile, and every open invite must have an email.
alter table public.tenant_members
  alter column user_id drop not null;
-- source: supabase/migrations/20260710105824_fulfillment_distribution_packages.sql


alter table public.tenant_members
  drop constraint if exists tenant_members_identity_check;
-- source: supabase/migrations/20260710105824_fulfillment_distribution_packages.sql


alter table public.tenant_members
  add constraint tenant_members_identity_check check (
    (status = 'active' and user_id is not null)
    or (status = 'invited' and invited_email is not null)
    or (status = 'disabled' and (user_id is not null or invited_email is not null))
  );
-- source: supabase/migrations/20260710105824_fulfillment_distribution_packages.sql


create unique index if not exists tenant_members_open_invite_email_idx
  on public.tenant_members(tenant_id, lower(invited_email))
  where status = 'invited' and invited_email is not null;
-- source: supabase/migrations/20260710105824_fulfillment_distribution_packages.sql


create index if not exists tenant_members_tenant_status_idx
  on public.tenant_members(tenant_id, status);
-- source: supabase/migrations/20260710105824_fulfillment_distribution_packages.sql


create index if not exists tenant_fulfillment_requests_status_idx
  on public.tenant_fulfillment_requests(status, updated_at desc);
-- source: supabase/migrations/20260710105824_fulfillment_distribution_packages.sql

alter table public.tenant_fulfillment_requests enable row level security;
-- source: supabase/migrations/20260710190356_customer_account_owned_access.sql


create index if not exists orders_tenant_customer_created_idx
  on public.orders(tenant_id, customer_id, created_at desc)
  where deleted_at is null and customer_id is not null;
-- source: supabase/migrations/20260711011323_time_bound_platform_support_access.sql
alter table public.tenant_members
  add column if not exists access_origin text not null default 'tenant',
  add column if not exists support_access_expires_at timestamptz,
  add column if not exists support_previous_status text,
  add column if not exists support_previous_role text;
-- source: supabase/migrations/20260711011323_time_bound_platform_support_access.sql


alter table public.tenant_members
  drop constraint if exists tenant_members_access_origin_check,
  add constraint tenant_members_access_origin_check
    check (access_origin in ('tenant', 'platform_support')) not valid,
  drop constraint if exists tenant_members_support_previous_status_check,
  add constraint tenant_members_support_previous_status_check
    check (support_previous_status is null or support_previous_status in ('invited', 'disabled')) not valid,
  drop constraint if exists tenant_members_support_previous_role_check,
  add constraint tenant_members_support_previous_role_check
    check (support_previous_role is null or support_previous_role in ('owner', 'admin', 'operator', 'viewer')) not valid,
  drop constraint if exists tenant_members_support_access_shape_check,
  add constraint tenant_members_support_access_shape_check
    check (
      (
        access_origin = 'tenant'
        and support_access_expires_at is null
        and support_previous_status is null
        and support_previous_role is null
      )
      or (
        access_origin = 'platform_support'
        and support_access_expires_at is not null
        and ((support_previous_status is null) = (support_previous_role is null))
      )
    ) not valid;
-- source: supabase/migrations/20260711011323_time_bound_platform_support_access.sql


alter table public.tenant_members
  validate constraint tenant_members_access_origin_check,
  validate constraint tenant_members_support_previous_status_check,
  validate constraint tenant_members_support_previous_role_check,
  validate constraint tenant_members_support_access_shape_check;
-- source: supabase/migrations/20260711011323_time_bound_platform_support_access.sql


create index if not exists tenant_members_support_access_idx
  on public.tenant_members(user_id, tenant_id, support_access_expires_at)
  where access_origin = 'platform_support';
-- source: supabase/migrations/20260711170946_harden_payment_webhook_processing.sql


create unique index if not exists payment_transactions_provider_external_uidx
  on public.payment_transactions(provider_type, external_id)
  where external_id is not null;
-- source: supabase/migrations/20260711170946_harden_payment_webhook_processing.sql


create unique index if not exists webhook_events_provider_external_uidx
  on public.webhook_events(provider, external_id)
  where external_id is not null;
-- source: supabase/migrations/20260711174511_atomic_storefront_checkout_and_paid_fulfillment.sql
alter table public.orders
  add column if not exists shipping_address jsonb not null default '{}'::jsonb;
-- source: supabase/migrations/20260711174511_atomic_storefront_checkout_and_paid_fulfillment.sql


alter table public.tenants
  add column if not exists flat_rate_shipping_cents integer
  check (flat_rate_shipping_cents is null or flat_rate_shipping_cents >= 0);
-- source: supabase/migrations/20260711174511_atomic_storefront_checkout_and_paid_fulfillment.sql


create unique index if not exists email_events_order_confirmation_uidx
  on public.email_events(order_id, event_type, lower(to_email))
  where order_id is not null and event_type = 'order_confirmation' and to_email is not null;
-- source: supabase/migrations/20260711174511_atomic_storefront_checkout_and_paid_fulfillment.sql


create table public.order_inventory_reservations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  order_item_id uuid not null references public.order_items(id) on delete cascade,
  batch_id uuid not null references public.batches(id) on delete restrict,
  quantity integer not null check (quantity > 0),
  status text not null default 'reserved' check (status in ('reserved', 'allocated', 'released')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_item_id)
);
-- source: supabase/migrations/20260711174511_atomic_storefront_checkout_and_paid_fulfillment.sql


create index order_inventory_reservations_order_idx
  on public.order_inventory_reservations(tenant_id, order_id, status);
-- source: supabase/migrations/20260711174511_atomic_storefront_checkout_and_paid_fulfillment.sql


alter table public.order_inventory_reservations enable row level security;
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql
-- Tenant storefront payment methods and webhook reconciliation foundation.
-- Platform billing and tenant supply payments remain separate Stripe-owned lanes.

alter table public.payment_providers
  drop constraint if exists payment_providers_provider_type_check;
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql


alter table public.payment_providers
  add constraint payment_providers_provider_type_check
  check (
    provider_type in (
      'manual_invoice',
      'external_checkout',
      'stripe_connect',
      'square',
      'payarc',
      'advent',
      'paypal'
    )
  );
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql


-- Composite parent keys let child rows prove that their denormalized tenant_id
-- matches the tenant that owns the referenced record.
create unique index if not exists customers_id_tenant_uidx
  on public.customers(id, tenant_id);
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql

create unique index if not exists products_id_tenant_uidx
  on public.products(id, tenant_id);
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql

create unique index if not exists product_variants_id_tenant_uidx
  on public.product_variants(id, tenant_id);
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql

create unique index if not exists batches_id_tenant_uidx
  on public.batches(id, tenant_id);
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql

create unique index if not exists orders_id_tenant_uidx
  on public.orders(id, tenant_id);
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql

create unique index if not exists email_templates_id_tenant_uidx
  on public.email_templates(id, tenant_id);
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql

create unique index if not exists discount_codes_id_tenant_uidx
  on public.discount_codes(id, tenant_id);
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql

create unique index if not exists payment_providers_id_tenant_uidx
  on public.payment_providers(id, tenant_id);
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql

create unique index if not exists payment_transactions_id_tenant_uidx
  on public.payment_transactions(id, tenant_id);
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql


alter table public.customer_addresses
  drop constraint if exists customer_addresses_customer_id_fkey,
  add constraint customer_addresses_customer_tenant_fkey
    foreign key (customer_id, tenant_id)
    references public.customers(id, tenant_id)
    on delete cascade not valid;
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql


alter table public.orders
  drop constraint if exists orders_customer_id_fkey,
  drop constraint if exists orders_discount_code_id_fkey,
  add constraint orders_customer_tenant_fkey
    foreign key (customer_id, tenant_id)
    references public.customers(id, tenant_id)
    on delete set null (customer_id) not valid,
  add constraint orders_discount_code_tenant_fkey
    foreign key (discount_code_id, tenant_id)
    references public.discount_codes(id, tenant_id)
    on delete set null (discount_code_id) not valid;
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql


alter table public.order_items
  drop constraint if exists order_items_order_id_fkey,
  drop constraint if exists order_items_product_id_fkey,
  drop constraint if exists order_items_variant_id_fkey,
  drop constraint if exists order_items_batch_id_fkey,
  add constraint order_items_order_tenant_fkey
    foreign key (order_id, tenant_id)
    references public.orders(id, tenant_id)
    on delete cascade not valid,
  add constraint order_items_product_tenant_fkey
    foreign key (product_id, tenant_id)
    references public.products(id, tenant_id)
    on delete set null (product_id) not valid,
  add constraint order_items_variant_tenant_fkey
    foreign key (variant_id, tenant_id)
    references public.product_variants(id, tenant_id)
    on delete set null (variant_id) not valid,
  add constraint order_items_batch_tenant_fkey
    foreign key (batch_id, tenant_id)
    references public.batches(id, tenant_id)
    on delete set null (batch_id) not valid;
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql


alter table public.order_status_events
  drop constraint if exists order_status_events_order_id_fkey,
  add constraint order_status_events_order_tenant_fkey
    foreign key (order_id, tenant_id)
    references public.orders(id, tenant_id)
    on delete cascade not valid;
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql


alter table public.shipments
  drop constraint if exists shipments_order_id_fkey,
  add constraint shipments_order_tenant_fkey
    foreign key (order_id, tenant_id)
    references public.orders(id, tenant_id)
    on delete cascade not valid;
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql


alter table public.email_events
  drop constraint if exists email_events_customer_id_fkey,
  drop constraint if exists email_events_order_id_fkey,
  drop constraint if exists email_events_template_id_fkey,
  add constraint email_events_customer_tenant_fkey
    foreign key (customer_id, tenant_id)
    references public.customers(id, tenant_id)
    on delete set null (customer_id) not valid,
  add constraint email_events_order_tenant_fkey
    foreign key (order_id, tenant_id)
    references public.orders(id, tenant_id)
    on delete set null (order_id) not valid,
  add constraint email_events_template_tenant_fkey
    foreign key (template_id, tenant_id)
    references public.email_templates(id, tenant_id)
    on delete set null (template_id) not valid;
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql


alter table public.payment_provider_secrets
  drop constraint if exists payment_provider_secrets_provider_id_fkey,
  add constraint payment_provider_secrets_provider_tenant_fkey
    foreign key (provider_id, tenant_id)
    references public.payment_providers(id, tenant_id)
    on delete cascade not valid;
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql


alter table public.payment_transactions
  drop constraint if exists payment_transactions_order_id_fkey,
  drop constraint if exists payment_transactions_provider_id_fkey,
  add column if not exists payment_method text,
  add column if not exists external_payment_id text,
  add column if not exists external_checkout_id text,
  add column if not exists external_order_id text,
  add column if not exists provider_response_summary jsonb not null default '{}'::jsonb,
  add constraint payment_transactions_payment_method_check
    check (
      payment_method is null
      or payment_method in (
        'card',
        'cash_app_pay',
        'venmo',
        'bank_account',
        'apple_pay',
        'google_pay',
        'other'
      )
    ),
  add constraint payment_transactions_order_tenant_fkey
    foreign key (order_id, tenant_id)
    references public.orders(id, tenant_id)
    on delete cascade not valid,
  add constraint payment_transactions_provider_tenant_fkey
    foreign key (provider_id, tenant_id)
    references public.payment_providers(id, tenant_id)
    on delete set null (provider_id) not valid;
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql


create unique index if not exists payment_transactions_external_payment_uidx
  on public.payment_transactions(tenant_id, provider_type, external_payment_id)
  where external_payment_id is not null;
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql

create unique index if not exists payment_transactions_external_checkout_uidx
  on public.payment_transactions(tenant_id, provider_type, external_checkout_id)
  where external_checkout_id is not null;
-- source: supabase/migrations/20260711191156_harden_tenant_payment_methods_and_webhooks.sql

create index if not exists payment_transactions_external_order_idx
  on public.payment_transactions(tenant_id, provider_type, external_order_id)
  where external_order_id is not null;
-- source: supabase/migrations/20260711202026_harden_operations_integrity.sql


-- Campaign queueing and email delivery claims.
create unique index if not exists email_campaigns_id_tenant_uidx
  on public.email_campaigns(id, tenant_id);
-- source: supabase/migrations/20260711202026_harden_operations_integrity.sql

create unique index if not exists email_events_id_tenant_uidx
  on public.email_events(id, tenant_id);
-- source: supabase/migrations/20260711202026_harden_operations_integrity.sql


alter table public.email_events
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists processing_status text not null default 'pending'
    check (processing_status in ('pending', 'processing', 'succeeded', 'failed')),
  add column if not exists processing_attempts integer not null default 0
    check (processing_attempts >= 0),
  add column if not exists processing_claim_token uuid,
  add column if not exists processing_claimed_at timestamptz,
  add column if not exists processing_lease_expires_at timestamptz,
  add column if not exists processing_next_attempt_at timestamptz not null default now(),
  add column if not exists processing_last_error text,
  add column if not exists processed_at timestamptz,
  add column if not exists provider_idempotency_key text not null
    default ('email-event-' || gen_random_uuid()::text);
-- source: supabase/migrations/20260711202026_harden_operations_integrity.sql


create unique index if not exists email_events_provider_idempotency_uidx
  on public.email_events(provider, provider_idempotency_key);
-- source: supabase/migrations/20260711202026_harden_operations_integrity.sql


create index if not exists email_events_processing_claim_idx
  on public.email_events(provider, status, processing_status, processing_next_attempt_at, processing_lease_expires_at, created_at)
  where status = 'queued';
-- source: supabase/migrations/20260711202026_harden_operations_integrity.sql


-- Replay-safe Resend delivery reconciliation. The ledger stores identifiers,
-- a digest, and a small metadata allowlist rather than webhook payloads.
create unique index if not exists email_events_provider_external_uidx
  on public.email_events(provider, external_id)
  where external_id is not null;
-- source: supabase/migrations/20260711202026_harden_operations_integrity.sql


-- Paid-order Shippo handoff lease and retry lifecycle.
alter table public.orders
  add column if not exists shippo_sync_status text not null default 'pending'
    check (shippo_sync_status in ('pending', 'processing', 'synced', 'failed')),
  add column if not exists shippo_sync_attempts integer not null default 0
    check (shippo_sync_attempts >= 0),
  add column if not exists shippo_sync_claim_token uuid,
  add column if not exists shippo_sync_claimed_at timestamptz,
  add column if not exists shippo_sync_lease_expires_at timestamptz,
  add column if not exists shippo_sync_next_attempt_at timestamptz not null default now(),
  add column if not exists shippo_sync_last_error text,
  add column if not exists shippo_synced_at timestamptz;
-- source: supabase/migrations/20260711202026_harden_operations_integrity.sql


create index if not exists orders_shippo_sync_claim_idx
  on public.orders(payment_status, shippo_sync_status, shippo_sync_next_attempt_at, shippo_sync_lease_expires_at, created_at)
  where shippo_order_id is null and deleted_at is null;
-- source: supabase/migrations/20260711202026_harden_operations_integrity.sql


-- Square onboarding becomes visible/default only after the callback has
-- durably stored both the encrypted credentials and active card method.
create unique index if not exists payment_providers_external_account_owner_uidx
  on public.payment_providers(provider_type, external_account_id)
  where external_account_id is not null and deleted_at is null;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql
-- Make marketing campaign queueing atomic, tenant-bound, retry-safe, and
-- observable from campaign through recipient and provider event state.

create unique index if not exists customers_id_tenant_uidx
  on public.customers(id, tenant_id);
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

create unique index if not exists email_campaigns_id_tenant_uidx
  on public.email_campaigns(id, tenant_id);
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

create unique index if not exists email_events_id_tenant_uidx
  on public.email_events(id, tenant_id);
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

create unique index if not exists email_segments_id_tenant_uidx
  on public.email_segments(id, tenant_id);
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

create unique index if not exists email_templates_id_tenant_uidx
  on public.email_templates(id, tenant_id);
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

create unique index if not exists orders_id_tenant_uidx
  on public.orders(id, tenant_id);
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql


alter table public.email_campaigns
  drop constraint if exists email_campaigns_segment_id_fkey,
  drop constraint if exists email_campaigns_segment_tenant_fkey,
  add constraint email_campaigns_segment_tenant_fkey
    foreign key (segment_id, tenant_id)
    references public.email_segments(id, tenant_id)
    on delete set null (segment_id) not valid;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

alter table public.email_campaigns validate constraint email_campaigns_segment_tenant_fkey;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql


alter table public.email_events
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists campaign_id uuid,
  add column if not exists subject_snapshot text,
  add column if not exists preview_text_snapshot text,
  add column if not exists body_text_snapshot text,
  add column if not exists body_html_snapshot text,
  add column if not exists processing_status text not null default 'pending',
  add column if not exists processing_attempts integer not null default 0,
  add column if not exists processing_claim_token uuid,
  add column if not exists processing_claimed_at timestamptz,
  add column if not exists processing_lease_expires_at timestamptz,
  add column if not exists processing_next_attempt_at timestamptz not null default now(),
  add column if not exists processing_last_error text,
  add column if not exists processed_at timestamptz,
  add column if not exists provider_idempotency_key text not null
    default ('email-event-' || gen_random_uuid()::text);
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql


alter table public.email_events
  drop constraint if exists email_events_customer_id_fkey,
  drop constraint if exists email_events_customer_tenant_fkey,
  add constraint email_events_customer_tenant_fkey
    foreign key (customer_id, tenant_id)
    references public.customers(id, tenant_id)
    on delete set null (customer_id) not valid,
  drop constraint if exists email_events_order_id_fkey,
  drop constraint if exists email_events_order_tenant_fkey,
  add constraint email_events_order_tenant_fkey
    foreign key (order_id, tenant_id)
    references public.orders(id, tenant_id)
    on delete set null (order_id) not valid,
  drop constraint if exists email_events_template_id_fkey,
  drop constraint if exists email_events_template_tenant_fkey,
  add constraint email_events_template_tenant_fkey
    foreign key (template_id, tenant_id)
    references public.email_templates(id, tenant_id)
    on delete set null (template_id) not valid;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

alter table public.email_events validate constraint email_events_customer_tenant_fkey;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

alter table public.email_events validate constraint email_events_order_tenant_fkey;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

alter table public.email_events validate constraint email_events_template_tenant_fkey;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql


alter table public.email_events
  drop constraint if exists email_events_status_check,
  add constraint email_events_status_check
    check (status in ('queued', 'sent', 'delivered', 'opened', 'clicked', 'bounced', 'failed', 'skipped')) not valid;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

alter table public.email_events validate constraint email_events_status_check;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql


alter table public.email_campaigns
  add column if not exists sent_count integer not null default 0,
  add column if not exists failed_count integer not null default 0,
  add column if not exists skipped_count integer not null default 0,
  add column if not exists completed_at timestamptz,
  add column if not exists failure_reason text,
  add column if not exists compliance_checked_at timestamptz,
  add column if not exists compliance_scan_version text,
  add column if not exists compliance_flag_count integer not null default 0;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql


alter table public.email_campaigns
  drop constraint if exists email_campaigns_status_check,
  add constraint email_campaigns_status_check
    check (status in ('draft', 'scheduled', 'queued', 'sent', 'partial', 'failed', 'paused', 'archived')) not valid,
  drop constraint if exists email_campaigns_sent_count_check,
  add constraint email_campaigns_sent_count_check check (sent_count >= 0) not valid,
  drop constraint if exists email_campaigns_failed_count_check,
  add constraint email_campaigns_failed_count_check check (failed_count >= 0) not valid,
  drop constraint if exists email_campaigns_skipped_count_check,
  add constraint email_campaigns_skipped_count_check check (skipped_count >= 0) not valid,
  drop constraint if exists email_campaigns_compliance_flag_count_check,
  add constraint email_campaigns_compliance_flag_count_check check (compliance_flag_count >= 0) not valid,
  drop constraint if exists email_campaigns_schedule_check,
  add constraint email_campaigns_schedule_check
    check (status <> 'scheduled' or scheduled_at is not null) not valid;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql


alter table public.email_campaigns validate constraint email_campaigns_status_check;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

alter table public.email_campaigns validate constraint email_campaigns_sent_count_check;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

alter table public.email_campaigns validate constraint email_campaigns_failed_count_check;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

alter table public.email_campaigns validate constraint email_campaigns_skipped_count_check;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

alter table public.email_campaigns validate constraint email_campaigns_compliance_flag_count_check;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

alter table public.email_campaigns validate constraint email_campaigns_schedule_check;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql


alter table public.email_events
  drop constraint if exists email_events_campaign_snapshot_check,
  add constraint email_events_campaign_snapshot_check check (
    event_type <> 'marketing_campaign'
    or status in ('failed', 'skipped')
    or (
      nullif(btrim(subject_snapshot), '') is not null
      and nullif(btrim(body_text_snapshot), '') is not null
    )
  ) not valid;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

alter table public.email_events validate constraint email_events_campaign_snapshot_check;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql


alter table public.email_events
  drop constraint if exists email_events_campaign_tenant_fkey,
  add constraint email_events_campaign_tenant_fkey
    foreign key (campaign_id, tenant_id)
    references public.email_campaigns(id, tenant_id)
    on delete set null (campaign_id) not valid;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

alter table public.email_events validate constraint email_events_campaign_tenant_fkey;
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

create unique index if not exists email_events_provider_idempotency_uidx
  on public.email_events(provider, provider_idempotency_key);
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

create index if not exists email_events_processing_claim_idx
  on public.email_events(
    provider,
    status,
    processing_status,
    processing_next_attempt_at,
    processing_lease_expires_at,
    created_at
  )
  where status = 'queued';
-- source: supabase/migrations/20260711224155_harden_email_campaign_delivery_status.sql

create index if not exists email_campaigns_due_idx
  on public.email_campaigns(scheduled_at, created_at)
  where status = 'scheduled' and deleted_at is null;
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql
-- Make checkout discount redemption a single tenant-scoped transaction.

create unique index if not exists discount_codes_id_tenant_uidx
  on public.discount_codes(id, tenant_id);
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql

create unique index if not exists customers_id_tenant_uidx
  on public.customers(id, tenant_id);
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql

create unique index if not exists orders_id_tenant_uidx
  on public.orders(id, tenant_id);
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql

create unique index if not exists products_id_tenant_uidx
  on public.products(id, tenant_id);
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql

create unique index if not exists product_variants_id_tenant_uidx
  on public.product_variants(id, tenant_id);
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql

create unique index if not exists batches_id_tenant_uidx
  on public.batches(id, tenant_id);
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql


create unique index if not exists discount_codes_tenant_normalized_code_uidx
  on public.discount_codes(tenant_id, lower(btrim(code)));
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql


alter table public.orders
  drop constraint if exists orders_customer_id_fkey,
  drop constraint if exists orders_customer_tenant_fkey,
  add constraint orders_customer_tenant_fkey
    foreign key (customer_id, tenant_id)
    references public.customers(id, tenant_id)
    on delete set null (customer_id) not valid,
  drop constraint if exists orders_discount_code_id_fkey,
  drop constraint if exists orders_discount_code_tenant_fkey,
  add constraint orders_discount_code_tenant_fkey
    foreign key (discount_code_id, tenant_id)
    references public.discount_codes(id, tenant_id)
    on delete set null (discount_code_id) not valid;
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql

alter table public.orders validate constraint orders_customer_tenant_fkey;
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql

alter table public.orders validate constraint orders_discount_code_tenant_fkey;
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql


alter table public.customer_addresses
  drop constraint if exists customer_addresses_customer_id_fkey,
  drop constraint if exists customer_addresses_customer_tenant_fkey,
  add constraint customer_addresses_customer_tenant_fkey
    foreign key (customer_id, tenant_id) references public.customers(id, tenant_id)
    on delete cascade not valid;
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql

alter table public.customer_addresses validate constraint customer_addresses_customer_tenant_fkey;
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql


alter table public.order_items
  drop constraint if exists order_items_order_id_fkey,
  drop constraint if exists order_items_order_tenant_fkey,
  add constraint order_items_order_tenant_fkey
    foreign key (order_id, tenant_id) references public.orders(id, tenant_id)
    on delete cascade not valid,
  drop constraint if exists order_items_product_id_fkey,
  drop constraint if exists order_items_product_tenant_fkey,
  add constraint order_items_product_tenant_fkey
    foreign key (product_id, tenant_id) references public.products(id, tenant_id)
    on delete set null (product_id) not valid,
  drop constraint if exists order_items_variant_id_fkey,
  drop constraint if exists order_items_variant_tenant_fkey,
  add constraint order_items_variant_tenant_fkey
    foreign key (variant_id, tenant_id) references public.product_variants(id, tenant_id)
    on delete set null (variant_id) not valid,
  drop constraint if exists order_items_batch_id_fkey,
  drop constraint if exists order_items_batch_tenant_fkey,
  add constraint order_items_batch_tenant_fkey
    foreign key (batch_id, tenant_id) references public.batches(id, tenant_id)
    on delete set null (batch_id) not valid;
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql

alter table public.order_items validate constraint order_items_order_tenant_fkey;
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql

alter table public.order_items validate constraint order_items_product_tenant_fkey;
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql

alter table public.order_items validate constraint order_items_variant_tenant_fkey;
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql

alter table public.order_items validate constraint order_items_batch_tenant_fkey;
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql


alter table public.order_status_events
  drop constraint if exists order_status_events_order_id_fkey,
  drop constraint if exists order_status_events_order_tenant_fkey,
  add constraint order_status_events_order_tenant_fkey
    foreign key (order_id, tenant_id) references public.orders(id, tenant_id)
    on delete cascade not valid;
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql

alter table public.order_status_events validate constraint order_status_events_order_tenant_fkey;
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql


alter table public.shipments
  drop constraint if exists shipments_order_id_fkey,
  drop constraint if exists shipments_order_tenant_fkey,
  add constraint shipments_order_tenant_fkey
    foreign key (order_id, tenant_id) references public.orders(id, tenant_id)
    on delete cascade not valid;
-- source: supabase/migrations/20260711231817_atomic_checkout_discount_redemption.sql

alter table public.shipments validate constraint shipments_order_tenant_fkey;
-- source: supabase/migrations/20260712000735_harden_growth_rls_and_automation_claims.sql
-- Enforce tenant ownership, plan entitlement, and a leased single-runner model
-- for inventory automation.

create unique index if not exists products_id_tenant_uidx
  on public.products(id, tenant_id);
-- source: supabase/migrations/20260712000735_harden_growth_rls_and_automation_claims.sql


alter table public.inventory_automation_settings
  add column if not exists run_claim_token uuid,
  add column if not exists run_claimed_at timestamptz,
  add column if not exists run_lease_expires_at timestamptz,
  add column if not exists next_run_at timestamptz not null default now(),
  add column if not exists last_run_source text;
-- source: supabase/migrations/20260712000735_harden_growth_rls_and_automation_claims.sql


alter table public.inventory_automation_settings
  drop constraint if exists inventory_automation_settings_last_run_source_check,
  add constraint inventory_automation_settings_last_run_source_check
    check (last_run_source is null or last_run_source in ('manual', 'scheduled')) not valid;
-- source: supabase/migrations/20260712000735_harden_growth_rls_and_automation_claims.sql

alter table public.inventory_automation_settings
  validate constraint inventory_automation_settings_last_run_source_check;
-- source: supabase/migrations/20260712000735_harden_growth_rls_and_automation_claims.sql


create index if not exists inventory_automation_due_claim_idx
  on public.inventory_automation_settings(next_run_at, run_lease_expires_at, tenant_id)
  where enabled;
-- source: supabase/migrations/20260712000735_harden_growth_rls_and_automation_claims.sql

create unique index if not exists customers_id_tenant_uidx
  on public.customers(id, tenant_id);
-- source: supabase/migrations/20260712004543_awaiting_payment_reminder_automation.sql


create unique index if not exists payment_providers_id_tenant_uidx
  on public.payment_providers(id, tenant_id);
-- source: supabase/migrations/20260712004543_awaiting_payment_reminder_automation.sql

create unique index if not exists payment_transactions_id_tenant_uidx
  on public.payment_transactions(id, tenant_id);
-- source: supabase/migrations/20260712004543_awaiting_payment_reminder_automation.sql

create unique index if not exists payment_transactions_provider_external_uidx
  on public.payment_transactions(provider_type, external_id)
  where external_id is not null;
-- source: supabase/migrations/20260712004543_awaiting_payment_reminder_automation.sql


alter table public.payment_transactions
  drop constraint if exists payment_transactions_order_id_fkey,
  drop constraint if exists payment_transactions_order_tenant_fkey,
  add constraint payment_transactions_order_tenant_fkey
    foreign key (order_id, tenant_id) references public.orders(id, tenant_id)
    on delete cascade not valid,
  drop constraint if exists payment_transactions_provider_id_fkey,
  drop constraint if exists payment_transactions_provider_tenant_fkey,
  add constraint payment_transactions_provider_tenant_fkey
    foreign key (provider_id, tenant_id) references public.payment_providers(id, tenant_id)
    on delete set null (provider_id) not valid;
-- source: supabase/migrations/20260712004543_awaiting_payment_reminder_automation.sql

alter table public.payment_transactions validate constraint payment_transactions_order_tenant_fkey;
-- source: supabase/migrations/20260712004543_awaiting_payment_reminder_automation.sql

alter table public.payment_transactions validate constraint payment_transactions_provider_tenant_fkey;
-- source: supabase/migrations/20260712004543_awaiting_payment_reminder_automation.sql


create unique index if not exists email_events_order_event_uidx
  on public.email_events(tenant_id, order_id, event_type)
  where order_id is not null
    and event_type = 'awaiting_payment_internal_reminder';
-- source: supabase/migrations/20260712012129_order_operations_alerts.sql


create unique index if not exists order_status_events_id_tenant_uidx
  on public.order_status_events(id, tenant_id);
-- source: supabase/migrations/20260712012302_harden_account_settings_billing_access.sql


create unique index if not exists payment_transactions_provider_external_unique_idx
on public.payment_transactions(provider_id, external_id)
where provider_id is not null and external_id is not null;
-- source: supabase/migrations/20260713170000_restore_email_finalizer_compatibility.sql
-- Restore the delivery-outcome finalizer expected by the deployed Inngest
-- worker without replaying the broader campaign-delivery migration.
--
-- Production already has the leased email queue and the boolean finalizer
-- from 20260711202026. Newer databases have the text overload from
-- 20260711224155; leave that richer implementation untouched when present.

alter table public.email_events
  drop constraint if exists email_events_status_check,
  add constraint email_events_status_check
    check (
      status in (
        'queued', 'sent', 'delivered', 'opened', 'clicked', 'bounced',
        'failed', 'skipped'
      )
    ) not valid;
-- source: supabase/migrations/20260713170000_restore_email_finalizer_compatibility.sql

alter table public.email_events
  validate constraint email_events_status_check;
-- source: supabase/migrations/20260713175236_tenant_resend_domain_credentials.sql
create table public.tenant_email_provider_connections (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  provider text not null default 'resend' check (provider = 'resend'),
  domain text not null,
  provider_domain_id text not null,
  status text not null default 'configured' check (status in ('configured', 'disabled')),
  key_hint text,
  configured_by_user_id uuid references public.profiles(id) on delete set null,
  configured_at timestamptz not null default now(),
  scope_attested_at timestamptz not null default now(),
  last_used_at timestamptz,
  last_error_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenant_email_provider_connections_domain_normalized_check
    check (
      domain = lower(btrim(domain))
      and domain ~ '^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$'
    ),
  constraint tenant_email_provider_connections_key_hint_check
    check (key_hint is null or key_hint ~ '^re_[A-Za-z0-9_-]{4,12}$'),
  constraint tenant_email_provider_connections_tenant_provider_domain_key
    unique (tenant_id, provider, domain),
  constraint tenant_email_provider_connections_tenant_id_provider_domain_key
    unique (tenant_id, id, provider, domain)
);
-- source: supabase/migrations/20260713175236_tenant_resend_domain_credentials.sql

create index tenant_email_provider_connections_tenant_status_idx
  on public.tenant_email_provider_connections(tenant_id, status, domain);
-- source: supabase/migrations/20260713175236_tenant_resend_domain_credentials.sql

alter table public.tenant_email_provider_connections enable row level security;
-- source: supabase/migrations/20260713190000_restore_tenant_billing_grace_column.sql
-- The original fulfillment migration is marked applied remotely, but this
-- column is absent in production. Restore the additive schema contract used
-- by tenant dashboard reads without altering existing tenant data.
alter table public.tenants
  add column if not exists billing_grace_ends_at timestamptz;
-- source: supabase/migrations/20260714023339_repair_inventory_automation_claims.sql
-- Restore the inventory automation contract that Production recorded as applied
-- under 20260712000735 without receiving the corresponding schema objects.

create unique index if not exists products_id_tenant_uidx
  on public.products(id, tenant_id);
-- source: supabase/migrations/20260714023339_repair_inventory_automation_claims.sql


alter table public.inventory_automation_settings
  add column if not exists run_claim_token uuid,
  add column if not exists run_claimed_at timestamptz,
  add column if not exists run_lease_expires_at timestamptz,
  add column if not exists next_run_at timestamptz not null default now(),
  add column if not exists last_run_source text;
-- source: supabase/migrations/20260714023339_repair_inventory_automation_claims.sql


alter table public.inventory_automation_settings
  drop constraint if exists inventory_automation_settings_last_run_source_check,
  add constraint inventory_automation_settings_last_run_source_check
    check (last_run_source is null or last_run_source in ('manual', 'scheduled')) not valid;
-- source: supabase/migrations/20260714023339_repair_inventory_automation_claims.sql

alter table public.inventory_automation_settings
  validate constraint inventory_automation_settings_last_run_source_check;
-- source: supabase/migrations/20260714023339_repair_inventory_automation_claims.sql


create index if not exists inventory_automation_due_claim_idx
  on public.inventory_automation_settings(next_run_at, run_lease_expires_at, tenant_id)
  where enabled;
-- source: supabase/migrations/20260714203000_shippo_dashboard_labels.sql


alter table public.shipments
  add column if not exists shippo_shipment_id text,
  add column if not exists shippo_rate_id text,
  add column if not exists shippo_transaction_id text,
  add column if not exists shippo_environment text check (shippo_environment in ('live', 'test')),
  add column if not exists label_url text,
  add column if not exists tracking_url text,
  add column if not exists label_file_type text check (label_file_type in ('PDF', 'PDF_4x6', 'PDF_A4', 'PNG', 'ZPLII')),
  add column if not exists rate_amount numeric(12,2) check (rate_amount >= 0),
  add column if not exists rate_currency text check (rate_currency is null or char_length(rate_currency) = 3),
  add column if not exists label_purchase_status text not null default 'not_requested'
    check (label_purchase_status in ('not_requested', 'processing', 'succeeded', 'failed')),
  add column if not exists label_purchase_error text,
  add column if not exists label_purchased_at timestamptz;
-- source: supabase/migrations/20260714203000_shippo_dashboard_labels.sql


create unique index if not exists shipments_tenant_shippo_rate_uidx
  on public.shipments(tenant_id, shippo_rate_id)
  where shippo_rate_id is not null and deleted_at is null;
-- source: supabase/migrations/20260714203000_shippo_dashboard_labels.sql

create unique index if not exists shipments_tenant_shippo_transaction_uidx
  on public.shipments(tenant_id, shippo_transaction_id)
  where shippo_transaction_id is not null and deleted_at is null;
-- source: supabase/migrations/20260714210951_add_shipment_update_email_idempotency.sql
create unique index if not exists email_events_shipment_update_uidx
  on public.email_events (
    tenant_id,
    order_id,
    event_type,
    lower(to_email),
    (metadata ->> 'shipment_id')
  )
  where event_type = 'shipment_update'
    and order_id is not null
    and to_email is not null;
-- source: supabase/migrations/20260716200950_add_stripe_direct_staging_provider.sql
-- Direct Stripe credentials are available only for explicitly marked staging
-- providers. Production tenant checkout continues to use Stripe Connect.
alter table public.payment_providers
  drop constraint if exists payment_providers_provider_type_check;
-- source: supabase/migrations/20260716200950_add_stripe_direct_staging_provider.sql


alter table public.payment_providers
  add constraint payment_providers_provider_type_check
  check (
    provider_type in (
      'manual_invoice',
      'external_checkout',
      'stripe_direct',
      'stripe_connect',
      'square',
      'payarc',
      'advent',
      'paypal'
    )
  );
-- source: supabase/migrations/20260717023912_atomic_catalog_deletion.sql


create index if not exists order_inventory_reservations_active_batch_idx
  on public.order_inventory_reservations(tenant_id, batch_id)
  where status in ('reserved', 'allocated');
-- source: supabase/migrations/20260717040447_harden_stripe_direct_staging_scope.sql


alter table public.payment_providers
  drop constraint if exists payment_providers_stripe_direct_test_only_check;
-- source: supabase/migrations/20260717040447_harden_stripe_direct_staging_scope.sql


alter table public.payment_providers
  add constraint payment_providers_stripe_direct_test_only_check
  check (
    provider_type <> 'stripe_direct'
    or (
      environment = 'test'
      and config_public @> '{"testMode": true}'::jsonb
    )
  );
-- source: supabase/migrations/20260717041723_add_local_pickup_fulfillment.sql
alter table public.orders
  add column if not exists fulfillment_method text not null default 'shipping'
  check (fulfillment_method in ('shipping', 'local_pickup'));
-- source: supabase/migrations/20260717070000_allow_verified_stripe_direct_live_checkout.sql
-- Permit a tenant-owned Stripe account in production only when its live mode,
-- merchant account, webhook, and encrypted credential are all explicit.
alter table public.payment_providers
  drop constraint if exists payment_providers_stripe_direct_test_only_check;
-- source: supabase/migrations/20260717070000_allow_verified_stripe_direct_live_checkout.sql


alter table public.payment_providers
  drop constraint if exists payment_providers_stripe_direct_mode_check;
-- source: supabase/migrations/20260717070000_allow_verified_stripe_direct_live_checkout.sql


alter table public.payment_providers
  add constraint payment_providers_stripe_direct_mode_check
  check (
    provider_type <> 'stripe_direct'
    or (
      environment = 'test'
      and lower(coalesce(config_public->>'testMode', '')) = 'true'
      and lower(coalesce(config_public->>'liveDirectMode', '')) <> 'true'
    )
    or (
      environment = 'live'
      and lower(coalesce(config_public->>'liveDirectMode', '')) = 'true'
      and lower(coalesce(config_public->>'testMode', '')) <> 'true'
      and lower(coalesce(config_public->>'merchantAccountVerified', '')) = 'true'
      and lower(coalesce(config_public->>'webhookVerified', '')) = 'true'
      and coalesce(external_account_id, '') ~ '^acct_'
      and nullif(btrim(config_secret_ref), '') is not null
    )
  );


drop index if exists public.email_events_order_event_uidx;
-- source: supabase/migrations/20260718165852_repair_order_automation_contract.sql

create unique index email_events_order_event_uidx
  on public.email_events(tenant_id, order_id, event_type)
  where order_id is not null
    and event_type = 'awaiting_payment_internal_reminder';
-- source: supabase/migrations/20260718165852_repair_order_automation_contract.sql


create unique index if not exists order_status_events_id_tenant_uidx
  on public.order_status_events(id, tenant_id);
-- source: supabase/migrations/20260718165852_repair_order_automation_contract.sql

create index if not exists order_status_events_paid_order_lookup_idx
  on public.order_status_events(tenant_id, order_id, created_at desc, id desc)
  where status = 'paid';
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql
-- Reconcile environments whose migration ledger recorded the email campaign
-- hardening before the final migration contents were present. This intentionally
-- replays the idempotent hardening and restores any later entitlement patch at
-- the end when that contract is already installed.
--
-- Make marketing campaign queueing atomic, tenant-bound, retry-safe, and
-- observable from campaign through recipient and provider event state.

create unique index if not exists customers_id_tenant_uidx
  on public.customers(id, tenant_id);
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

create unique index if not exists email_campaigns_id_tenant_uidx
  on public.email_campaigns(id, tenant_id);
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

create unique index if not exists email_events_id_tenant_uidx
  on public.email_events(id, tenant_id);
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

create unique index if not exists email_segments_id_tenant_uidx
  on public.email_segments(id, tenant_id);
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

create unique index if not exists email_templates_id_tenant_uidx
  on public.email_templates(id, tenant_id);
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

create unique index if not exists orders_id_tenant_uidx
  on public.orders(id, tenant_id);
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql


alter table public.email_campaigns
  drop constraint if exists email_campaigns_segment_id_fkey,
  drop constraint if exists email_campaigns_segment_tenant_fkey,
  add constraint email_campaigns_segment_tenant_fkey
    foreign key (segment_id, tenant_id)
    references public.email_segments(id, tenant_id)
    on delete set null (segment_id) not valid;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

alter table public.email_campaigns validate constraint email_campaigns_segment_tenant_fkey;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql


alter table public.email_events
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists campaign_id uuid,
  add column if not exists subject_snapshot text,
  add column if not exists preview_text_snapshot text,
  add column if not exists body_text_snapshot text,
  add column if not exists body_html_snapshot text,
  add column if not exists processing_status text not null default 'pending',
  add column if not exists processing_attempts integer not null default 0,
  add column if not exists processing_claim_token uuid,
  add column if not exists processing_claimed_at timestamptz,
  add column if not exists processing_lease_expires_at timestamptz,
  add column if not exists processing_next_attempt_at timestamptz not null default now(),
  add column if not exists processing_last_error text,
  add column if not exists processed_at timestamptz,
  add column if not exists provider_idempotency_key text not null
    default ('email-event-' || gen_random_uuid()::text);
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql


alter table public.email_events
  drop constraint if exists email_events_customer_id_fkey,
  drop constraint if exists email_events_customer_tenant_fkey,
  add constraint email_events_customer_tenant_fkey
    foreign key (customer_id, tenant_id)
    references public.customers(id, tenant_id)
    on delete set null (customer_id) not valid,
  drop constraint if exists email_events_order_id_fkey,
  drop constraint if exists email_events_order_tenant_fkey,
  add constraint email_events_order_tenant_fkey
    foreign key (order_id, tenant_id)
    references public.orders(id, tenant_id)
    on delete set null (order_id) not valid,
  drop constraint if exists email_events_template_id_fkey,
  drop constraint if exists email_events_template_tenant_fkey,
  add constraint email_events_template_tenant_fkey
    foreign key (template_id, tenant_id)
    references public.email_templates(id, tenant_id)
    on delete set null (template_id) not valid;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

alter table public.email_events validate constraint email_events_customer_tenant_fkey;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

alter table public.email_events validate constraint email_events_order_tenant_fkey;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

alter table public.email_events validate constraint email_events_template_tenant_fkey;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql


alter table public.email_events
  drop constraint if exists email_events_status_check,
  add constraint email_events_status_check
    check (status in ('queued', 'sent', 'delivered', 'opened', 'clicked', 'bounced', 'failed', 'skipped')) not valid;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

alter table public.email_events validate constraint email_events_status_check;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql


alter table public.email_campaigns
  add column if not exists sent_count integer not null default 0,
  add column if not exists failed_count integer not null default 0,
  add column if not exists skipped_count integer not null default 0,
  add column if not exists completed_at timestamptz,
  add column if not exists failure_reason text,
  add column if not exists compliance_checked_at timestamptz,
  add column if not exists compliance_scan_version text,
  add column if not exists compliance_flag_count integer not null default 0;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql


alter table public.email_campaigns
  drop constraint if exists email_campaigns_status_check,
  add constraint email_campaigns_status_check
    check (status in ('draft', 'scheduled', 'queued', 'sent', 'partial', 'failed', 'paused', 'archived')) not valid,
  drop constraint if exists email_campaigns_sent_count_check,
  add constraint email_campaigns_sent_count_check check (sent_count >= 0) not valid,
  drop constraint if exists email_campaigns_failed_count_check,
  add constraint email_campaigns_failed_count_check check (failed_count >= 0) not valid,
  drop constraint if exists email_campaigns_skipped_count_check,
  add constraint email_campaigns_skipped_count_check check (skipped_count >= 0) not valid,
  drop constraint if exists email_campaigns_compliance_flag_count_check,
  add constraint email_campaigns_compliance_flag_count_check check (compliance_flag_count >= 0) not valid,
  drop constraint if exists email_campaigns_schedule_check,
  add constraint email_campaigns_schedule_check
    check (status <> 'scheduled' or scheduled_at is not null) not valid;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql


alter table public.email_campaigns validate constraint email_campaigns_status_check;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

alter table public.email_campaigns validate constraint email_campaigns_sent_count_check;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

alter table public.email_campaigns validate constraint email_campaigns_failed_count_check;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

alter table public.email_campaigns validate constraint email_campaigns_skipped_count_check;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

alter table public.email_campaigns validate constraint email_campaigns_compliance_flag_count_check;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

alter table public.email_campaigns validate constraint email_campaigns_schedule_check;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql


alter table public.email_events
  drop constraint if exists email_events_campaign_snapshot_check,
  add constraint email_events_campaign_snapshot_check check (
    event_type <> 'marketing_campaign'
    or status in ('failed', 'skipped')
    or (
      nullif(btrim(subject_snapshot), '') is not null
      and nullif(btrim(body_text_snapshot), '') is not null
    )
  ) not valid;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

alter table public.email_events validate constraint email_events_campaign_snapshot_check;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql


alter table public.email_events
  drop constraint if exists email_events_campaign_tenant_fkey,
  add constraint email_events_campaign_tenant_fkey
    foreign key (campaign_id, tenant_id)
    references public.email_campaigns(id, tenant_id)
    on delete set null (campaign_id) not valid;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

alter table public.email_events validate constraint email_events_campaign_tenant_fkey;
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

create unique index if not exists email_events_provider_idempotency_uidx
  on public.email_events(provider, provider_idempotency_key);
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

create index if not exists email_events_processing_claim_idx
  on public.email_events(
    provider,
    status,
    processing_status,
    processing_next_attempt_at,
    processing_lease_expires_at,
    created_at
  )
  where status = 'queued';
-- source: supabase/migrations/20260719155960_reconcile_email_campaign_delivery_schema.sql

create index if not exists email_campaigns_due_idx
  on public.email_campaigns(scheduled_at, created_at)
  where status = 'scheduled' and deleted_at is null;
-- source: supabase/migrations/20260719200000_reconcile_fulfillment_distribution_packages.sql
-- Reconcile environments whose migration ledger recorded the fulfillment and
-- distribution package migration before its final schema was present. The
-- source migration is replay-safe and preserves existing quoted deals.
--
-- Add Shane's July 2026 package structure without repricing existing quoted deals.
-- `operate` remains a legacy key. Existing `scale` accounts move to `scale_legacy`
-- so their old $400/$1,200 entitlement remains distinct from the new Scale Suite.
alter table public.tenants
  drop constraint if exists tenants_plan_key_check;
-- source: supabase/migrations/20260719200000_reconcile_fulfillment_distribution_packages.sql


alter table public.tenants
  alter column plan_key set default 'launch',
  alter column setup_fee_cents set default 250000;
-- source: supabase/migrations/20260719200000_reconcile_fulfillment_distribution_packages.sql


alter table public.tenants
  add column if not exists billing_grace_ends_at timestamptz;
-- source: supabase/migrations/20260719200000_reconcile_fulfillment_distribution_packages.sql


alter table public.tenants
  add constraint tenants_plan_key_check
  check (plan_key in ('launch', 'operator', 'scale', 'operate', 'scale_legacy'));
-- source: supabase/migrations/20260719200000_reconcile_fulfillment_distribution_packages.sql


create table if not exists public.tenant_fulfillment_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null unique references public.tenants(id) on delete cascade,
  status text not null default 'interest_submitted'
    check (status in ('interest_submitted', 'in_review', 'needs_info', 'quoted', 'accepted', 'declined', 'withdrawn', 'paused', 'closed')),
  submitted_by_user_id uuid references auth.users(id) on delete set null,
  order_volume_tier text,
  active_product_count integer check (active_product_count is null or active_product_count >= 0),
  temperature_needs text check (temperature_needs is null or temperature_needs in ('no', 'yes', 'unsure')),
  tenant_notes text,
  estimates_acknowledged boolean not null default false,
  acknowledgement_version text,
  acknowledged_at timestamptz,
  quoted_initiation_cents integer check (quoted_initiation_cents is null or quoted_initiation_cents >= 0),
  quoted_monthly_cents integer check (quoted_monthly_cents is null or quoted_monthly_cents >= 0),
  quote_currency text not null default 'usd' check (quote_currency ~ '^[a-z]{3}$'),
  quote_line_items jsonb not null default '[]'::jsonb,
  quote_notes text,
  internal_notes text,
  quote_expires_at date,
  quote_version integer not null default 0 check (quote_version >= 0),
  quote_terms_hash text,
  assigned_to_user_id uuid references auth.users(id) on delete set null,
  quoted_by_user_id uuid references auth.users(id) on delete set null,
  quoted_at timestamptz,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenant_fulfillment_requests_acknowledgement_check check (
    status in ('withdrawn', 'declined', 'closed')
    or (
      estimates_acknowledged = true
      and acknowledgement_version is not null
      and acknowledged_at is not null
    )
  )
);
-- source: supabase/migrations/20260719200000_reconcile_fulfillment_distribution_packages.sql


alter table public.tenant_fulfillment_requests
  add column if not exists submitted_by_user_id uuid references auth.users(id) on delete set null,
  add column if not exists acknowledgement_version text,
  add column if not exists acknowledged_at timestamptz,
  add column if not exists quote_currency text not null default 'usd',
  add column if not exists quote_line_items jsonb not null default '[]'::jsonb,
  add column if not exists internal_notes text,
  add column if not exists quote_expires_at date,
  add column if not exists quote_version integer not null default 0,
  add column if not exists quote_terms_hash text,
  add column if not exists assigned_to_user_id uuid references auth.users(id) on delete set null;
-- source: supabase/migrations/20260719200000_reconcile_fulfillment_distribution_packages.sql


alter table public.tenant_fulfillment_requests
  drop constraint if exists tenant_fulfillment_requests_status_check,
  drop constraint if exists tenant_fulfillment_requests_acknowledgement_check,
  drop constraint if exists tenant_fulfillment_requests_quote_version_check;
-- source: supabase/migrations/20260719200000_reconcile_fulfillment_distribution_packages.sql


alter table public.tenant_fulfillment_requests
  add constraint tenant_fulfillment_requests_status_check
  check (status in ('interest_submitted', 'in_review', 'needs_info', 'quoted', 'accepted', 'declined', 'withdrawn', 'paused', 'closed')),
  add constraint tenant_fulfillment_requests_quote_version_check
  check (quote_version >= 0),
  add constraint tenant_fulfillment_requests_acknowledgement_check check (
    status in ('withdrawn', 'declined', 'closed')
    or (
      estimates_acknowledged = true
      and acknowledgement_version is not null
      and acknowledged_at is not null
    )
  );
-- source: supabase/migrations/20260719200000_reconcile_fulfillment_distribution_packages.sql


-- Invites may exist before the invited person creates a profile. Active members
-- must still be tied to a real profile, and every open invite must have an email.
alter table public.tenant_members
  alter column user_id drop not null;
-- source: supabase/migrations/20260719200000_reconcile_fulfillment_distribution_packages.sql


alter table public.tenant_members
  drop constraint if exists tenant_members_identity_check;
-- source: supabase/migrations/20260719200000_reconcile_fulfillment_distribution_packages.sql


alter table public.tenant_members
  add constraint tenant_members_identity_check check (
    (status = 'active' and user_id is not null)
    or (status = 'invited' and invited_email is not null)
    or (status = 'disabled' and (user_id is not null or invited_email is not null))
  );
-- source: supabase/migrations/20260719200000_reconcile_fulfillment_distribution_packages.sql


create unique index if not exists tenant_members_open_invite_email_idx
  on public.tenant_members(tenant_id, lower(invited_email))
  where status = 'invited' and invited_email is not null;
-- source: supabase/migrations/20260719200000_reconcile_fulfillment_distribution_packages.sql


create index if not exists tenant_members_tenant_status_idx
  on public.tenant_members(tenant_id, status);
-- source: supabase/migrations/20260719200000_reconcile_fulfillment_distribution_packages.sql


create index if not exists tenant_fulfillment_requests_status_idx
  on public.tenant_fulfillment_requests(status, updated_at desc);
-- source: supabase/migrations/20260719200000_reconcile_fulfillment_distribution_packages.sql

alter table public.tenant_fulfillment_requests enable row level security;
-- source: supabase/migrations/20260719233958_payment_oauth_v2_atomic_commit.sql


create unique index payment_providers_one_live_oauth_provider_uidx
  on public.payment_providers(tenant_id, provider_type)
  where provider_type in ('stripe_connect', 'square')
    and deleted_at is null;
-- source: supabase/migrations/20260720180000_fulfillment_usage_ledger_foundation.sql
-- Phase 3 foundation: immutable fulfillment usage evidence and owner review.
-- This migration intentionally creates no invoice, Stripe usage, customer
-- charge, provider action, background job, or tenant-facing mutation path.

alter table public.tenant_fulfillment_requests
  add column if not exists phase3_usage_activated_at timestamptz;
-- source: supabase/migrations/20260720180000_fulfillment_usage_ledger_foundation.sql


create unique index if not exists tenant_fulfillment_requests_id_tenant_uidx
  on public.tenant_fulfillment_requests(id, tenant_id);
-- source: supabase/migrations/20260720180000_fulfillment_usage_ledger_foundation.sql

create unique index if not exists order_items_id_tenant_order_uidx
  on public.order_items(id, tenant_id, order_id);
-- source: supabase/migrations/20260720180000_fulfillment_usage_ledger_foundation.sql

create unique index if not exists shipments_id_tenant_order_uidx
  on public.shipments(id, tenant_id, order_id);
-- source: supabase/migrations/20260720180000_fulfillment_usage_ledger_foundation.sql

create unique index if not exists payment_transactions_id_tenant_order_uidx
  on public.payment_transactions(id, tenant_id, order_id);
-- source: supabase/migrations/20260720180000_fulfillment_usage_ledger_foundation.sql

create unique index if not exists webhook_events_id_tenant_uidx
  on public.webhook_events(id, tenant_id);
-- source: supabase/migrations/20260720180000_fulfillment_usage_ledger_foundation.sql


create table public.payment_transaction_reconciliation_proofs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  order_id uuid not null,
  payment_transaction_id uuid not null,
  payment_provider_id uuid not null,
  webhook_event_id uuid not null,
  provider_type text not null,
  provider_external_id text not null check (btrim(provider_external_id) <> ''),
  external_event_id text not null check (btrim(external_event_id) <> ''),
  event_type text,
  transaction_status text not null check (transaction_status = 'paid'),
  amount_cents bigint not null check (amount_cents >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  reconciled_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint payment_transaction_reconciliation_proofs_transaction_fkey
    foreign key (payment_transaction_id, tenant_id, order_id)
    references public.payment_transactions(id, tenant_id, order_id)
    on delete restrict,
  constraint payment_transaction_reconciliation_proofs_provider_fkey
    foreign key (payment_provider_id, tenant_id)
    references public.payment_providers(id, tenant_id)
    on delete restrict,
  constraint payment_transaction_reconciliation_proofs_event_fkey
    foreign key (webhook_event_id, tenant_id)
    references public.webhook_events(id, tenant_id)
    on delete restrict,
  unique (webhook_event_id),
  unique (id, tenant_id, payment_transaction_id)
);
-- source: supabase/migrations/20260720180000_fulfillment_usage_ledger_foundation.sql


create index payment_transaction_reconciliation_proofs_transaction_idx
  on public.payment_transaction_reconciliation_proofs(payment_transaction_id, reconciled_at desc);
-- source: supabase/migrations/20260720180000_fulfillment_usage_ledger_foundation.sql


alter table public.payment_transaction_reconciliation_proofs enable row level security;
-- source: supabase/migrations/20260720210000_fulfillment_billing_control_plane.sql


create table public.tenant_fulfillment_rate_cards (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  fulfillment_request_id uuid not null,
  version integer not null check (version > 0),
  status text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  accepted_quote_version integer not null check (accepted_quote_version > 0),
  accepted_quote_terms_hash text not null check (accepted_quote_terms_hash ~ '^[0-9a-f]{64}$'),
  currency text not null check (currency ~ '^[a-z]{3}$'),
  billing_timezone text not null check (char_length(btrim(billing_timezone)) between 1 and 100),
  tier_calculation text not null check (tier_calculation in ('volume', 'graduated')),
  invoice_method text not null check (invoice_method in ('manual_invoice', 'stripe_invoice', 'stripe_meter')),
  tax_behavior text not null check (tax_behavior in ('taxable', 'non_taxable', 'review_required')),
  payment_terms_days integer not null check (payment_terms_days between 0 and 90),
  failure_grace_days integer not null check (failure_grace_days between 0 and 60),
  overage_notice_at_orders integer check (overage_notice_at_orders is null or overage_notice_at_orders between 1 and 300),
  effective_from timestamptz not null,
  effective_through timestamptz,
  terms_version text not null check (char_length(btrim(terms_version)) between 1 and 100),
  approved_terms_sha256 text check (approved_terms_sha256 is null or approved_terms_sha256 ~ '^[0-9a-f]{64}$'),
  created_by_user_id uuid not null references public.profiles(id) on delete restrict,
  approved_by_user_id uuid references public.profiles(id) on delete restrict,
  approved_at timestamptz,
  creation_idempotency_key uuid not null,
  creation_request_sha256 text not null check (creation_request_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  constraint tenant_fulfillment_rate_cards_id_tenant_key unique (id, tenant_id),
  constraint tenant_fulfillment_rate_cards_request_tenant_fkey
    foreign key (fulfillment_request_id, tenant_id)
    references public.tenant_fulfillment_requests(id, tenant_id)
    on delete restrict,
  constraint tenant_fulfillment_rate_cards_version_key unique (fulfillment_request_id, version),
  constraint tenant_fulfillment_rate_cards_creation_key unique (tenant_id, creation_idempotency_key),
  constraint tenant_fulfillment_rate_cards_effective_range_check check (
    effective_through is null or effective_through > effective_from
  ),
  constraint tenant_fulfillment_rate_cards_approval_check check (
    (status = 'draft' and approved_by_user_id is null and approved_at is null and approved_terms_sha256 is null)
    or (status in ('approved', 'retired') and approved_by_user_id is not null and approved_at is not null and approved_terms_sha256 is not null)
  )
);
-- source: supabase/migrations/20260720210000_fulfillment_billing_control_plane.sql


create index tenant_fulfillment_rate_cards_request_status_idx
  on public.tenant_fulfillment_rate_cards(fulfillment_request_id, status, effective_from desc);
-- source: supabase/migrations/20260720210000_fulfillment_billing_control_plane.sql

alter table public.tenant_fulfillment_rate_cards enable row level security;
-- source: supabase/migrations/20260720223000_enforce_manual_fulfillment_invoice_policy.sql
-- Enforce the owner-approved initial billing policy: reviewed manual invoices
-- only. Provider and customer dispatch remain structurally disabled.

alter table public.tenant_fulfillment_rate_cards
  drop constraint if exists tenant_fulfillment_rate_cards_invoice_method_check;
-- source: supabase/migrations/20260720223000_enforce_manual_fulfillment_invoice_policy.sql


alter table public.tenant_fulfillment_rate_cards
  add constraint tenant_fulfillment_rate_cards_invoice_method_check
  check (invoice_method = 'manual_invoice');
-- source: supabase/migrations/20260720235000_preserve_stripe_payment_intents_until_provider_reconciliation.sql
-- Raw Stripe PaymentIntents do not expire automatically. A provider-first
-- watchdog retrieves or cancels them before local inventory is released.
-- Generic database expiry must never cancel an order while Stripe could still
-- settle the connected-account payment.

alter table public.payment_transactions
  add column if not exists checkout_expires_at timestamptz,
  add column if not exists reconciliation_next_attempt_at timestamptz,
  add column if not exists stripe_return_path text,
  add column if not exists stripe_cancel_path text;
-- source: supabase/migrations/20260720235000_preserve_stripe_payment_intents_until_provider_reconciliation.sql


create index if not exists payment_transactions_stripe_expiry_idx
  on public.payment_transactions(reconciliation_next_attempt_at, checkout_expires_at, id)
  where provider_type = 'stripe_connect'
    and status = 'pending'
    and external_id ~ '^pi_';
-- source: supabase/migrations/20260721200000_tenant_service_agreements.sql
create table public.tenant_service_agreements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  document_version text not null check (btrim(document_version) <> ''),
  document_sha256 text not null check (document_sha256 ~ '^[0-9a-f]{64}$'),
  source_pdf_sha256 text not null check (
    source_pdf_sha256 = '70bc36f83248c4a0b4a533bd23a021ebf0e8d5d427a4e1e91d1023ac513f9fc1'
  ),
  source_pdf_page_count integer not null check (source_pdf_page_count = 4),
  document_url text not null check (btrim(document_url) <> ''),
  status text not null default 'executed' check (status in ('executed', 'superseded')),
  client_legal_name text not null check (char_length(btrim(client_legal_name)) between 2 and 160),
  client_trade_name text check (
    client_trade_name is null or char_length(btrim(client_trade_name)) between 2 and 160
  ),
  client_business_address text not null check (
    char_length(btrim(client_business_address)) between 5 and 500
  ),
  implementation_contact_name text check (
    implementation_contact_name is null
    or char_length(btrim(implementation_contact_name)) between 2 and 120
  ),
  implementation_contact_email text check (
    implementation_contact_email is null
    or (
      char_length(btrim(implementation_contact_email)) between 3 and 254
      and implementation_contact_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    )
  ),
  plan_key text not null check (plan_key in ('launch', 'operator', 'scale')),
  plan_name text not null check (btrim(plan_name) <> ''),
  billing_interval text not null check (billing_interval in ('month', 'year')),
  monthly_fee_cents integer not null check (monthly_fee_cents > 0),
  committed_plan_fee_cents integer not null check (committed_plan_fee_cents = monthly_fee_cents * 12),
  implementation_fee_cents integer not null check (implementation_fee_cents = 250000),
  implementation_payment_option text not null check (
    implementation_payment_option in ('upfront', 'two_installments')
  ),
  term_months integer not null check (term_months = 12),
  effective_at timestamptz not null,
  initial_term_ends_at timestamptz not null check (initial_term_ends_at > effective_at),
  signer_name text not null check (char_length(btrim(signer_name)) between 2 and 120),
  signer_title text not null check (char_length(btrim(signer_title)) between 2 and 120),
  signer_email text not null check (
    char_length(btrim(signer_email)) between 3 and 254
    and signer_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  signed_by_user_id uuid not null references public.profiles(id) on delete restrict,
  acceptance_text text not null check (btrim(acceptance_text) <> ''),
  authority_text text not null check (btrim(authority_text) <> ''),
  signature_origin text not null check (signature_origin = 'tenant'),
  signed_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint tenant_service_agreements_tenant_version_key unique (tenant_id, document_version),
  constraint tenant_service_agreements_contact_pair_check check (
    (implementation_contact_name is null) = (implementation_contact_email is null)
  ),
  constraint tenant_service_agreements_signing_time_check check (
    signed_at = effective_at and created_at >= signed_at
  )
);
-- source: supabase/migrations/20260721200000_tenant_service_agreements.sql


create unique index tenant_service_agreements_one_executed_per_tenant_idx
  on public.tenant_service_agreements(tenant_id)
  where status = 'executed';
-- source: supabase/migrations/20260721200000_tenant_service_agreements.sql


create index tenant_service_agreements_signed_at_idx
  on public.tenant_service_agreements(signed_at desc);
-- source: supabase/migrations/20260721200000_tenant_service_agreements.sql


create unique index tenant_service_agreements_id_tenant_uidx
  on public.tenant_service_agreements(id, tenant_id);
-- source: supabase/migrations/20260721200000_tenant_service_agreements.sql


alter table public.tenant_service_agreements enable row level security;
-- source: supabase/migrations/20260722235900_tenant_agreement_legal_identity.sql
alter table public.tenant_service_agreements
  drop constraint tenant_service_agreements_source_pdf_sha256_check;
-- source: supabase/migrations/20260722235900_tenant_agreement_legal_identity.sql


alter table public.tenant_service_agreements
  add constraint tenant_service_agreements_source_pdf_sha256_check check (
    source_pdf_sha256 in (
      '70bc36f83248c4a0b4a533bd23a021ebf0e8d5d427a4e1e91d1023ac513f9fc1',
      '7646485977751441c12990fe193a4d5759d3e989d09cb3cfd995b33d17d2c4cd'
    )
  );
-- source: supabase/migrations/20260724023100_atomic_product_primary_image.sql


create unique index product_images_one_active_primary_per_product_uidx
  on public.product_images(tenant_id, product_id)
  where is_primary = true
    and status = 'active'
    and deleted_at is null;
-- source: supabase/migrations/20260801103000_buy_x_get_y_promotions.sql
-- Add the first tenant-configurable storefront promotion: buy two eligible
-- items and make one (the lowest-priced eligible item) free.  The promotion
-- remains on the existing discount-code ledger so usage, order linkage, and
-- checkout compensation stay atomic with the established checkout path.

alter table public.discount_codes
  add column if not exists buy_quantity integer,
  add column if not exists get_quantity integer,
  add column if not exists free_item_rule text;
-- source: supabase/migrations/20260801103000_buy_x_get_y_promotions.sql


-- The original check only allowed percent and fixed amount discounts.  Keep
-- those contracts unchanged while adding the one deliberately narrow
-- promotion rule supported by this migration.
alter table public.discount_codes
  drop constraint if exists discount_codes_discount_type_check,
  add constraint discount_codes_discount_type_check
    check (discount_type in ('percent', 'fixed_amount', 'buy_x_get_y'));
-- source: supabase/migrations/20260801103000_buy_x_get_y_promotions.sql


alter table public.discount_codes
  drop constraint if exists discount_codes_check,
  drop constraint if exists discount_codes_discount_value_check,
  add constraint discount_codes_discount_value_check
    check (
      (discount_type = 'percent'
        and percent_off is not null
        and amount_off_cents is null
        and buy_quantity is null
        and get_quantity is null
        and free_item_rule is null)
      or
      (discount_type = 'fixed_amount'
        and amount_off_cents is not null
        and percent_off is null
        and buy_quantity is null
        and get_quantity is null
        and free_item_rule is null)
      or
      (discount_type = 'buy_x_get_y'
        and percent_off is null
        and amount_off_cents is null
        and buy_quantity = 2
        and get_quantity = 1
        and free_item_rule = 'lowest_priced_eligible')
    );
-- source: supabase/migrations/20260801103000_buy_x_get_y_promotions.sql


alter table public.discount_codes
  drop constraint if exists discount_codes_free_item_rule_check,
  add constraint discount_codes_free_item_rule_check
    check (
      free_item_rule is null
      or free_item_rule = 'lowest_priced_eligible'
    );
-- source: supabase/migrations/20260801103000_buy_x_get_y_promotions.sql


-- Existing tenant-composite unique keys are installed by the checkout
-- hardening migrations.  Keep these defensive indexes idempotent so this
-- forward migration can be replayed on an older local database.
create unique index if not exists discount_codes_id_tenant_uidx
  on public.discount_codes(id, tenant_id);
-- source: supabase/migrations/20260801103000_buy_x_get_y_promotions.sql

create unique index if not exists products_id_tenant_uidx
  on public.products(id, tenant_id);
-- source: supabase/migrations/20260801103000_buy_x_get_y_promotions.sql

create unique index if not exists product_variants_id_tenant_uidx
  on public.product_variants(id, tenant_id);
-- source: supabase/migrations/20260801103000_buy_x_get_y_promotions.sql


-- Persist the selected free item independently of client totals.  The object
-- is intentionally small and contains only non-sensitive catalog identifiers
-- and the authoritative discount calculation.
alter table public.orders
  add column if not exists promotion_details jsonb not null default '{}'::jsonb;
-- source: supabase/migrations/20260801103000_buy_x_get_y_promotions.sql


alter table public.orders
  drop constraint if exists orders_promotion_details_object_check,
  add constraint orders_promotion_details_object_check
    check (jsonb_typeof(promotion_details) = 'object');
-- source: supabase/migrations/20260802090000_free_shipping_promotions.sql
-- Add the tenant-configurable free-shipping promotion.  This remains on the
-- existing discount-code ledger so eligibility, usage limits, replay identity,
-- and order linkage stay in the same checkout transaction as other offers.

alter table public.discount_codes
  drop constraint if exists discount_codes_discount_type_check,
  add constraint discount_codes_discount_type_check
    check (discount_type in ('percent', 'fixed_amount', 'buy_x_get_y', 'free_shipping'));
-- source: supabase/migrations/20260802090000_free_shipping_promotions.sql


-- Keep percent/fixed and Buy 2/Get 1 invariants, while making free shipping a
-- value-less promotion.  The existing minimum_order_cents and applies_to
-- columns provide its threshold and product scope.
alter table public.discount_codes
  drop constraint if exists discount_codes_check,
  drop constraint if exists discount_codes_discount_value_check,
  add constraint discount_codes_discount_value_check
    check (
      (discount_type = 'percent'
        and percent_off is not null
        and amount_off_cents is null
        and buy_quantity is null
        and get_quantity is null
        and free_item_rule is null)
      or
      (discount_type = 'fixed_amount'
        and amount_off_cents is not null
        and percent_off is null
        and buy_quantity is null
        and get_quantity is null
        and free_item_rule is null)
      or
      (discount_type = 'buy_x_get_y'
        and percent_off is null
        and amount_off_cents is null
        and buy_quantity = 2
        and get_quantity = 1
        and free_item_rule = 'lowest_priced_eligible')
      or
      (discount_type = 'free_shipping'
        and percent_off is null
        and amount_off_cents is null
        and buy_quantity is null
        and get_quantity is null
        and free_item_rule is null)
    );
-- source: supabase/migrations/20260802120000_product_scoped_discounts_and_storefront_popups.sql
-- Extend the existing tenant discount ledger with product-scoped percent and
-- fixed-amount offers plus optional storefront popup content. Checkout remains
-- server-authoritative: product eligibility and prices are reloaded inside the
-- private checkout transaction, and popup visibility follows promotion state.

alter table public.discount_codes
  add column if not exists storefront_popup_enabled boolean not null default false,
  add column if not exists storefront_popup_title text,
  add column if not exists storefront_popup_body text,
  add column if not exists storefront_popup_cta_label text;
-- source: supabase/migrations/20260802120000_product_scoped_discounts_and_storefront_popups.sql


alter table public.discount_codes
  drop constraint if exists discount_codes_storefront_popup_copy_check,
  add constraint discount_codes_storefront_popup_copy_check
    check (
      storefront_popup_enabled is false
      or (
        nullif(pg_catalog.btrim(storefront_popup_title), '') is not null
        and pg_catalog.length(storefront_popup_title) between 2 and 120
        and nullif(pg_catalog.btrim(storefront_popup_body), '') is not null
        and pg_catalog.length(storefront_popup_body) between 2 and 320
        and nullif(pg_catalog.btrim(storefront_popup_cta_label), '') is not null
        and pg_catalog.length(storefront_popup_cta_label) between 2 and 60
      )
    );
-- source: supabase/migrations/20260802120000_product_scoped_discounts_and_storefront_popups.sql


alter table public.discount_codes
  drop constraint if exists discount_codes_storefront_popup_product_scope_check,
  add constraint discount_codes_storefront_popup_product_scope_check
    check (
      storefront_popup_enabled is false
      or applies_to = 'selected_products'
    );
-- source: supabase/migrations/20260802120000_product_scoped_discounts_and_storefront_popups.sql


create index if not exists discount_codes_active_popup_idx
  on public.discount_codes(tenant_id, created_at desc)
  where storefront_popup_enabled is true
    and status = 'active'
    and deleted_at is null;
-- source: supabase/migrations/20260803180137_storefront_bulk_coa_pricing.sql
-- Keep the two Strada Vitality case choices on the existing catalog variant.
-- Inventory continues to be measured and reserved in individual physical vials.

alter table public.order_items
  add column if not exists coa_included boolean not null default false;
-- source: supabase/migrations/20260803220000_marketing_template_library.sql
-- Strada-owned marketing templates are separate from transactional email
-- templates. Campaigns may reference a template for authoring convenience,
-- while the campaign itself remains the immutable content snapshot used for
-- delivery.

create table if not exists public.marketing_templates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  template_key text not null,
  name text not null,
  subject text not null,
  preview_text text,
  body_text text not null,
  body_html text,
  status text not null default 'draft'
    check (status in ('draft', 'published', 'archived')),
  source text not null default 'local'
    check (source in ('local', 'ai_assisted', 'resend_imported')),
  provider_template_id text,
  provider_template_alias text,
  variables jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (tenant_id, template_key)
);
-- source: supabase/migrations/20260803220000_marketing_template_library.sql


create unique index if not exists marketing_templates_id_tenant_uidx
  on public.marketing_templates(id, tenant_id);
-- source: supabase/migrations/20260803220000_marketing_template_library.sql

create index if not exists marketing_templates_tenant_status_idx
  on public.marketing_templates(tenant_id, status, updated_at desc)
  where deleted_at is null;
-- source: supabase/migrations/20260803220000_marketing_template_library.sql


alter table public.email_campaigns
  add column if not exists marketing_template_id uuid;
-- source: supabase/migrations/20260803220000_marketing_template_library.sql


alter table public.email_campaigns
  drop constraint if exists email_campaigns_marketing_template_tenant_fkey,
  add constraint email_campaigns_marketing_template_tenant_fkey
    foreign key (marketing_template_id, tenant_id)
    references public.marketing_templates(id, tenant_id)
    on delete set null not valid;
-- source: supabase/migrations/20260803220000_marketing_template_library.sql

alter table public.email_campaigns
  validate constraint email_campaigns_marketing_template_tenant_fkey;
-- source: supabase/migrations/20260803220000_marketing_template_library.sql


alter table public.marketing_templates enable row level security;
-- source: supabase/migrations/20260803223000_marketing_template_html_delivery.sql
-- Preserve Strada-owned HTML templates through the existing immutable campaign
-- and email-event snapshot pipeline. The campaign still owns the content at
-- queue time; changing a template later cannot change an already queued send.

alter table public.email_campaigns
  add column if not exists body_html text;
-- source: supabase/migrations/20260804022204_strada_vitality_communication_preference_review.sql
-- Record an explicit, versioned communication-preference review without
-- changing any existing customer's email or SMS consent.

alter table public.customers
  add column if not exists communication_preferences_reviewed_version text,
  add column if not exists communication_preferences_reviewed_at timestamptz;
-- source: supabase/migrations/20260806144815_add_order_items_coa_compatibility.sql
-- Compatibility bridge for dashboard deployments that already read the
-- per-line COA flag before the broader bulk-pricing rollout is activated.
-- Existing and ordinary order items remain explicitly false.
alter table public.order_items
  add column if not exists coa_included boolean not null default false;
-- source: supabase/migrations/20260806181514_tenant_customer_email_contract.sql

create unique index if not exists email_templates_id_tenant_uidx
  on public.email_templates(id, tenant_id);
-- source: supabase/migrations/20260806181514_tenant_customer_email_contract.sql

create unique index if not exists tenant_email_provider_connections_id_tenant_uidx
  on public.tenant_email_provider_connections(id, tenant_id);
-- source: supabase/migrations/20260806181514_tenant_customer_email_contract.sql


create table public.tenant_email_brand_profiles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  version_number integer not null check (version_number > 0),
  status text not null default 'draft'
    check (status in ('draft', 'approved', 'retired')),
  locale text not null default 'en-US'
    check (locale ~ '^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$'),
  direction text not null default 'ltr' check (direction in ('ltr', 'rtl')),
  brand_name text not null,
  logo_url text,
  logo_alt text,
  logo_width integer check (logo_width is null or logo_width between 1 and 1200),
  logo_height integer check (logo_height is null or logo_height between 1 and 1200),
  semantic_colors jsonb not null default '{}'::jsonb
    check (jsonb_typeof(semantic_colors) = 'object'),
  support_email text,
  reply_to_email text,
  legal_name text,
  legal_postal_address text,
  privacy_url text,
  account_origin text,
  footer_text text,
  research_use_notice text,
  created_by uuid,
  approval_source text check (approval_source is null or approval_source in ('operator', 'system_bootstrap')),
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  retired_at timestamptz,
  constraint tenant_email_brand_profiles_approval_check check (
    (status = 'draft' and approval_source is null and approved_by is null and approved_at is null and retired_at is null)
    or (status = 'approved' and approval_source = 'operator' and approved_by is not null and approved_at is not null and retired_at is null)
    or (status = 'approved' and approval_source = 'system_bootstrap' and approved_by is null and approved_at is not null and retired_at is null)
    or (status = 'retired' and approval_source is not null and approved_at is not null and retired_at is not null)
  ),
  constraint tenant_email_brand_profiles_account_origin_check check (
    account_origin is null
    or account_origin ~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?$'
  ),
  constraint tenant_email_brand_profiles_logo_check check (
    logo_url is null
    or (
      logo_url ~ '^https://'
      and logo_url ~* '\\.(png|jpe?g)(\\?.*)?$'
      and nullif(btrim(logo_alt), '') is not null
      and logo_width is not null
      and logo_height is not null
    )
  ),
  unique (tenant_id, version_number),
  unique (id, tenant_id)
);
-- source: supabase/migrations/20260806181514_tenant_customer_email_contract.sql


create table public.email_template_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  template_id uuid not null,
  version_number integer not null check (version_number > 0),
  status text not null default 'draft'
    check (status in ('draft', 'approved', 'retired')),
  editor_json jsonb not null default '{}'::jsonb
    check (jsonb_typeof(editor_json) = 'object'),
  subject text not null,
  preview_text text,
  body_html text not null,
  body_text text not null,
  brand_profile_id uuid not null,
  created_by uuid,
  approval_source text check (approval_source in ('operator', 'system_bootstrap')),
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  retired_at timestamptz,
  constraint email_template_versions_template_tenant_fkey
    foreign key (template_id, tenant_id)
    references public.email_templates(id, tenant_id)
    on delete cascade,
  constraint email_template_versions_brand_tenant_fkey
    foreign key (brand_profile_id, tenant_id)
    references public.tenant_email_brand_profiles(id, tenant_id)
    on delete restrict,
  constraint email_template_versions_content_check check (
    nullif(btrim(subject), '') is not null
    and nullif(btrim(body_html), '') is not null
    and nullif(btrim(body_text), '') is not null
    and char_length(subject) <= 300
    and (preview_text is null or char_length(preview_text) <= 500)
    and octet_length(body_html) <= 90000
    and octet_length(body_text) <= 200000
    and octet_length(editor_json::text) <= 1000000
  ),
  constraint email_template_versions_approval_check check (
    (status = 'draft' and approval_source is null and approved_by is null and approved_at is null and retired_at is null)
    or (status = 'approved' and approval_source = 'operator' and approved_by is not null and approved_at is not null and retired_at is null)
    or (status = 'approved' and approval_source = 'system_bootstrap' and approved_by is null and approved_at is not null and retired_at is null)
    or (status = 'retired' and approval_source is not null and approved_at is not null and retired_at is not null)
  ),
  unique (template_id, version_number),
  unique (id, tenant_id)
);
-- source: supabase/migrations/20260806181514_tenant_customer_email_contract.sql


alter table public.email_templates
  add column if not exists active_version_id uuid;
-- source: supabase/migrations/20260806181514_tenant_customer_email_contract.sql


alter table public.email_templates
  drop constraint if exists email_templates_active_version_tenant_fkey,
  add constraint email_templates_active_version_tenant_fkey
    foreign key (active_version_id, tenant_id)
    references public.email_template_versions(id, tenant_id)
    on delete restrict;
-- source: supabase/migrations/20260806181514_tenant_customer_email_contract.sql


alter table public.email_events
  add column if not exists template_key_snapshot text,
  add column if not exists template_version_id uuid,
  add column if not exists brand_profile_version_id uuid,
  add column if not exists sender_from_snapshot text,
  add column if not exists reply_to_snapshot text,
  add column if not exists provider_connection_id_snapshot uuid,
  add column if not exists link_intent_snapshot jsonb not null default '{}'::jsonb,
  add column if not exists delivery_mode text not null default 'production',
  add column if not exists provider_outcome text,
  add column if not exists provider_outcome_at timestamptz,
  add column if not exists customer_email_contract_version smallint not null default 0;
-- source: supabase/migrations/20260806181514_tenant_customer_email_contract.sql


alter table public.email_events
  drop constraint if exists email_events_template_version_tenant_fkey,
  add constraint email_events_template_version_tenant_fkey
    foreign key (template_version_id, tenant_id)
    references public.email_template_versions(id, tenant_id)
    on delete restrict,
  drop constraint if exists email_events_brand_profile_version_tenant_fkey,
  add constraint email_events_brand_profile_version_tenant_fkey
    foreign key (brand_profile_version_id, tenant_id)
    references public.tenant_email_brand_profiles(id, tenant_id)
    on delete restrict,
  drop constraint if exists email_events_provider_connection_snapshot_tenant_fkey,
  add constraint email_events_provider_connection_snapshot_tenant_fkey
    foreign key (provider_connection_id_snapshot, tenant_id)
    references public.tenant_email_provider_connections(id, tenant_id)
    on delete restrict,
  drop constraint if exists email_events_delivery_mode_check,
  add constraint email_events_delivery_mode_check
    check (delivery_mode in ('self_test', 'production')),
  drop constraint if exists email_events_provider_outcome_check,
  add constraint email_events_provider_outcome_check
    check (
      provider_outcome is null
      or provider_outcome in (
        'accepted', 'delivered', 'delayed', 'bounced', 'complained',
        'suppressed', 'failed'
      )
    ),
  drop constraint if exists email_events_customer_email_contract_version_check,
  add constraint email_events_customer_email_contract_version_check
    check (customer_email_contract_version in (0, 1)),
  drop constraint if exists email_events_provider_outcome_time_check,
  add constraint email_events_provider_outcome_time_check check (
    (provider_outcome is null and provider_outcome_at is null)
    or (provider_outcome is not null and provider_outcome_at is not null)
  ),
  drop constraint if exists email_events_customer_snapshot_v1_check,
  add constraint email_events_customer_snapshot_v1_check check (
    customer_email_contract_version = 0
    or (
      event_type in (
        'auth_email_verification', 'auth_magic_sign_in', 'auth_password_reset',
        'order_received', 'payment_receipt', 'invoice_ready', 'shipment_update'
      )
      and template_id is not null
      and template_version_id is not null
      and brand_profile_version_id is not null
      and nullif(btrim(template_key_snapshot), '') is not null
      and nullif(btrim(to_email), '') is not null
      and nullif(btrim(sender_from_snapshot), '') is not null
      and provider_connection_id_snapshot is not null
      and nullif(btrim(subject_snapshot), '') is not null
      and nullif(btrim(body_text_snapshot), '') is not null
      and nullif(btrim(body_html_snapshot), '') is not null
      and char_length(subject_snapshot) <= 300
      and (preview_text_snapshot is null or char_length(preview_text_snapshot) <= 500)
      and octet_length(body_html_snapshot) <= 90000
      and octet_length(body_text_snapshot) <= 200000
      and jsonb_typeof(link_intent_snapshot) = 'object'
    )
  );
-- source: supabase/migrations/20260806181514_tenant_customer_email_contract.sql


alter table public.email_events
  drop constraint if exists email_events_processing_status_check,
  add constraint email_events_processing_status_check check (
    processing_status in (
      'pending', 'processing', 'succeeded', 'failed',
      'customer_pending', 'customer_processing',
      'customer_succeeded', 'customer_failed'
    )
  ) not valid;
-- source: supabase/migrations/20260806181514_tenant_customer_email_contract.sql

alter table public.email_events validate constraint email_events_processing_status_check;
-- source: supabase/migrations/20260806181514_tenant_customer_email_contract.sql


create index if not exists email_events_template_version_idx
  on public.email_events(tenant_id, template_version_id, created_at desc)
  where template_version_id is not null;
-- source: supabase/migrations/20260806181514_tenant_customer_email_contract.sql

create index if not exists email_events_provider_outcome_idx
  on public.email_events(tenant_id, provider_outcome, provider_outcome_at desc)
  where provider_outcome is not null;
-- source: supabase/migrations/20260806181514_tenant_customer_email_contract.sql


alter table public.tenant_email_brand_profiles enable row level security;
-- source: supabase/migrations/20260806181514_tenant_customer_email_contract.sql

alter table public.email_template_versions enable row level security;
-- source: supabase/migrations/20260806210614_customer_email_graph_extensions.sql
-- Additive graph-engineering extension for tenant customer email. This file
-- deliberately leaves the contract-v1 migration immutable while extending its
-- taxonomy and introducing separately versioned security/delivery contracts.

-- ---------------------------------------------------------------------------
-- Canonical P1 taxonomy: seven P0 templates plus three approved additions.
-- ---------------------------------------------------------------------------

alter table public.email_events
  drop constraint if exists email_events_customer_snapshot_v1_check,
  add constraint email_events_customer_snapshot_v1_check check (
    customer_email_contract_version = 0
    or (
      event_type in (
        'auth_email_verification', 'auth_magic_sign_in', 'auth_password_reset',
        'auth_password_changed', 'order_received', 'order_cancelled',
        'payment_receipt', 'refund_confirmed', 'invoice_ready', 'shipment_update'
      )
      and template_id is not null
      and template_version_id is not null
      and brand_profile_version_id is not null
      and nullif(pg_catalog.btrim(template_key_snapshot), '') is not null
      and nullif(pg_catalog.btrim(to_email), '') is not null
      and nullif(pg_catalog.btrim(sender_from_snapshot), '') is not null
      and provider_connection_id_snapshot is not null
      and nullif(pg_catalog.btrim(subject_snapshot), '') is not null
      and nullif(pg_catalog.btrim(body_text_snapshot), '') is not null
      and nullif(pg_catalog.btrim(body_html_snapshot), '') is not null
      and pg_catalog.char_length(subject_snapshot) <= 300
      and (preview_text_snapshot is null or pg_catalog.char_length(preview_text_snapshot) <= 500)
      and pg_catalog.octet_length(body_html_snapshot) <= 90000
      and pg_catalog.octet_length(body_text_snapshot) <= 200000
      and pg_catalog.jsonb_typeof(link_intent_snapshot) = 'object'
    )
  );
-- source: supabase/migrations/20260806210614_customer_email_graph_extensions.sql


alter table public.tenant_email_provider_connections
  add column if not exists webhook_status text not null default 'unconfigured'
    check (webhook_status in ('unconfigured','configured','disabled')),
  add column if not exists webhook_endpoint_key uuid not null default gen_random_uuid(),
  add column if not exists webhook_key_hint text,
  add column if not exists webhook_configured_at timestamptz,
  add constraint tenant_email_provider_connections_webhook_endpoint_key_key
    unique (webhook_endpoint_key),
  add constraint tenant_email_provider_connections_webhook_evidence_check check (
    (webhook_status='unconfigured' and webhook_configured_at is null)
    or (webhook_status in ('configured','disabled') and webhook_configured_at is not null)
  );
-- source: supabase/migrations/20260806210614_customer_email_graph_extensions.sql


-- ---------------------------------------------------------------------------
-- Durable source records and customer-email intent outbox.
-- ---------------------------------------------------------------------------

create unique index if not exists order_status_events_id_tenant_uidx
  on public.order_status_events(id,tenant_id);
-- source: supabase/migrations/20260807160511_enforce_fulfillment_billing_timezone_names_forward.sql


-- NOT VALID makes the constraint effective for new writes before scanning the
-- existing table. The explicit preflight below provides a stable failure name
-- and row count instead of changing historical commercial terms in place.
alter table public.tenant_fulfillment_rate_cards
  add constraint tenant_fulfillment_rate_cards_billing_timezone_name_check
  check (app_private.is_valid_timezone_name(billing_timezone)) not valid;
-- source: supabase/migrations/20260807160511_enforce_fulfillment_billing_timezone_names_forward.sql


alter table public.tenant_fulfillment_rate_cards
  validate constraint tenant_fulfillment_rate_cards_billing_timezone_name_check;
-- source: supabase/migrations/20260807161001_managed_fulfillment_program_foundation.sql
-- Manual managed-fulfillment program foundation. Operational activation stays
-- exclusively in tenant_fulfillment_service_controls/events. Nothing here can
-- activate service, dispatch work, bill a tenant, notify a customer, or call a
-- provider.

create table public.platform_managed_fulfillment_documents (
  id uuid primary key default gen_random_uuid(),
  document_kind text not null check (
    document_kind in ('addendum', 'rate_schedule', 'sop', 'insurance', 'provider_terms')
  ),
  document_version text not null check (char_length(btrim(document_version)) between 1 and 100),
  document_sha256 text not null check (document_sha256 ~ '^[0-9a-f]{64}$'),
  source_uri text not null check (char_length(btrim(source_uri)) between 1 and 2048),
  status text not null default 'approved' check (status in ('approved', 'retired')),
  approved_by_user_id uuid not null references public.profiles(id) on delete restrict,
  approved_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (document_kind, document_version),
  unique (id, document_kind)
);
-- source: supabase/migrations/20260807161001_managed_fulfillment_program_foundation.sql


create table public.tenant_managed_fulfillment_addenda (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  fulfillment_request_id uuid not null,
  base_service_agreement_id uuid not null,
  approved_document_id uuid not null,
  document_kind text not null default 'addendum',
  document_sha256 text not null check (document_sha256 ~ '^[0-9a-f]{64}$'),
  status text not null default 'executed' check (status in ('executed', 'superseded')),
  signer_name text not null check (char_length(btrim(signer_name)) between 2 and 120),
  signer_title text not null check (char_length(btrim(signer_title)) between 2 and 120),
  signer_email text not null check (
    char_length(btrim(signer_email)) between 3 and 254
    and signer_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  signed_at timestamptz not null,
  countersigned_by_user_id uuid not null references public.profiles(id) on delete restrict,
  countersigned_at timestamptz not null check (countersigned_at >= signed_at),
  execution_evidence_sha256 text not null check (execution_evidence_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  constraint tenant_managed_fulfillment_addenda_request_tenant_fkey
    foreign key (fulfillment_request_id, tenant_id)
    references public.tenant_fulfillment_requests(id, tenant_id)
    on delete restrict,
  constraint tenant_managed_fulfillment_addenda_base_agreement_fkey
    foreign key (base_service_agreement_id, tenant_id)
    references public.tenant_service_agreements(id, tenant_id)
    on delete restrict,
  constraint tenant_managed_fulfillment_addenda_document_fkey
    foreign key (approved_document_id, document_kind)
    references public.platform_managed_fulfillment_documents(id, document_kind)
    on delete restrict,
  constraint tenant_managed_fulfillment_addenda_document_kind_check
    check (document_kind = 'addendum'),
  constraint tenant_managed_fulfillment_addenda_id_tenant_key unique (id, tenant_id)
);
-- source: supabase/migrations/20260807161001_managed_fulfillment_program_foundation.sql


create unique index tenant_managed_fulfillment_addenda_executed_request_uidx
  on public.tenant_managed_fulfillment_addenda(fulfillment_request_id)
  where status = 'executed';
-- source: supabase/migrations/20260807161001_managed_fulfillment_program_foundation.sql


create table public.tenant_managed_fulfillment_programs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  fulfillment_request_id uuid not null,
  addendum_id uuid not null,
  rate_card_id uuid not null,
  setup_status text not null default 'draft' check (setup_status in ('draft', 'ready', 'retired')),
  state_version integer not null default 0 check (state_version >= 0),
  pilot_inventory_mode text not null default 'single_batch_per_item'
    check (pilot_inventory_mode = 'single_batch_per_item'),
  service_region text not null default 'domestic_us'
    check (service_region = 'domestic_us'),
  dispatch_mode text not null default 'manual' check (dispatch_mode = 'manual'),
  automatic_label_purchase_enabled boolean not null default false
    check (not automatic_label_purchase_enabled),
  automatic_notice_enabled boolean not null default false
    check (not automatic_notice_enabled),
  automatic_billing_enabled boolean not null default false
    check (not automatic_billing_enabled),
  readiness_expires_at timestamptz,
  creation_idempotency_key uuid not null,
  creation_request_sha256 text not null check (creation_request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by_user_id uuid not null references public.profiles(id) on delete restrict,
  updated_by_user_id uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenant_managed_fulfillment_programs_request_tenant_fkey
    foreign key (fulfillment_request_id, tenant_id)
    references public.tenant_fulfillment_requests(id, tenant_id)
    on delete restrict,
  constraint tenant_managed_fulfillment_programs_addendum_tenant_fkey
    foreign key (addendum_id, tenant_id)
    references public.tenant_managed_fulfillment_addenda(id, tenant_id)
    on delete restrict,
  constraint tenant_managed_fulfillment_programs_rate_tenant_fkey
    foreign key (rate_card_id, tenant_id)
    references public.tenant_fulfillment_rate_cards(id, tenant_id)
    on delete restrict,
  constraint tenant_managed_fulfillment_programs_id_tenant_key unique (id, tenant_id),
  unique (fulfillment_request_id),
  unique (tenant_id, creation_idempotency_key)
);
-- source: supabase/migrations/20260807161001_managed_fulfillment_program_foundation.sql


create index tenant_managed_fulfillment_programs_setup_idx
  on public.tenant_managed_fulfillment_programs(setup_status, updated_at desc);
-- source: supabase/migrations/20260807161001_managed_fulfillment_program_foundation.sql


alter table public.platform_managed_fulfillment_documents enable row level security;
-- source: supabase/migrations/20260807161001_managed_fulfillment_program_foundation.sql

alter table public.tenant_managed_fulfillment_addenda enable row level security;
-- source: supabase/migrations/20260807161001_managed_fulfillment_program_foundation.sql

alter table public.tenant_managed_fulfillment_programs enable row level security;
-- source: supabase/migrations/20260807161002_managed_fulfillment_inventory_and_work_orders.sql
-- Manual warehouse custody and work-order evidence. Existing batches and
-- order_inventory_reservations remain the quantity and allocation authority.

create unique index if not exists order_inventory_reservations_managed_binding_uidx
  on public.order_inventory_reservations(id, tenant_id, order_id, order_item_id, batch_id);
-- source: supabase/migrations/20260807161002_managed_fulfillment_inventory_and_work_orders.sql


create table public.tenant_managed_fulfillment_work_orders (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null,
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  fulfillment_request_id uuid not null,
  order_id uuid not null,
  status text not null default 'queued' check (
    status in ('queued', 'picking', 'packed', 'shipment_ready', 'shipped', 'delivered', 'exception', 'cancelled')
  ),
  state_version integer not null default 0 check (state_version >= 0),
  payment_proof_kind text not null check (payment_proof_kind in ('signed_webhook', 'provider_api')),
  payment_proof_id uuid not null,
  creation_idempotency_key uuid not null,
  creation_request_sha256 text not null check (creation_request_sha256 ~ '^[0-9a-f]{64}$'),
  created_by_user_id uuid not null references public.profiles(id) on delete restrict,
  updated_by_user_id uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenant_managed_fulfillment_work_orders_program_tenant_fkey
    foreign key (program_id, tenant_id)
    references public.tenant_managed_fulfillment_programs(id, tenant_id)
    on delete restrict,
  constraint tenant_managed_fulfillment_work_orders_request_tenant_fkey
    foreign key (fulfillment_request_id, tenant_id)
    references public.tenant_fulfillment_requests(id, tenant_id)
    on delete restrict,
  constraint tenant_managed_fulfillment_work_orders_order_tenant_fkey
    foreign key (order_id, tenant_id)
    references public.orders(id, tenant_id)
    on delete restrict,
  constraint tenant_managed_fulfillment_work_orders_id_tenant_order_key
    unique (id, tenant_id, order_id),
  constraint tenant_managed_fulfillment_work_orders_id_tenant_key
    unique (id, tenant_id),
  unique (program_id, order_id),
  unique (tenant_id, creation_idempotency_key)
);
-- source: supabase/migrations/20260807161002_managed_fulfillment_inventory_and_work_orders.sql


create index tenant_managed_fulfillment_work_orders_queue_idx
  on public.tenant_managed_fulfillment_work_orders(status, created_at);
-- source: supabase/migrations/20260807161002_managed_fulfillment_inventory_and_work_orders.sql

alter table public.tenant_managed_fulfillment_work_orders enable row level security;
-- source: supabase/migrations/20260807161003_managed_fulfillment_shipment_and_postage_truth.sql
-- Manual shipment and postage evidence for the managed-fulfillment pilot.
-- public.shipments remains shipment truth. These tables bind it to an approved
-- Shippo account and an append-only evidence trail; no function calls Shippo,
-- buys a label, moves money, sends a notice, or dispatches background work.

create unique index if not exists shipments_id_tenant_managed_uidx
  on public.shipments(id, tenant_id);
-- source: supabase/migrations/20260807193000_add_fulfillment_pricing_path_approval.sql
alter table public.tenant_fulfillment_requests
  add column requested_pricing_path text not null default 'custom_review'
    check (requested_pricing_path in ('standard', 'custom_review')),
  add column standard_eligibility_status text not null default 'not_requested'
    check (standard_eligibility_status in ('not_requested', 'pending', 'approved', 'not_eligible')),
  add column standard_eligibility_reviewed_by_user_id uuid
    references public.profiles(id) on delete restrict,
  add column standard_eligibility_reviewed_at timestamptz,
  add column standard_eligibility_reason text
    check (
      standard_eligibility_reason is null
      or char_length(btrim(standard_eligibility_reason)) between 4 and 1000
    ),
  add constraint fulfillment_standard_eligibility_review_check check (
    (standard_eligibility_status in ('not_requested', 'pending')
      and standard_eligibility_reviewed_by_user_id is null
      and standard_eligibility_reviewed_at is null
      and standard_eligibility_reason is null)
    or (standard_eligibility_status in ('approved', 'not_eligible')
      and requested_pricing_path = 'standard'
      and standard_eligibility_reviewed_by_user_id is not null
      and standard_eligibility_reviewed_at is not null
      and standard_eligibility_reason is not null)
  );
-- source: supabase/migrations/20260807222000_add_managed_fulfillment_usage_meter_dispatch.sql


alter table public.tenant_managed_fulfillment_programs
  drop constraint tenant_managed_fulfillment_prog_automatic_billing_enabled_check;
-- source: supabase/migrations/20260807222000_add_managed_fulfillment_usage_meter_dispatch.sql

alter table public.tenant_managed_fulfillment_programs
  add constraint tenant_managed_fulfillment_programs_automatic_billing_enabled_check check (
    not automatic_billing_enabled or setup_status = 'ready'
  );
-- source: supabase/migrations/20260808003120_battleborn_resend_template_bindings.sql
-- Provider-template bindings are tenant scoped and optional. The application
-- still records immutable rendered snapshots before delivery; Resend remains
-- the authoring source for a bound template rather than the system of record
-- for an already-queued message.

alter table public.email_templates
  add column if not exists provider_template_id text,
  add column if not exists provider_template_alias text,
  add column if not exists provider_template_published_at timestamptz;
-- source: supabase/migrations/20260808003120_battleborn_resend_template_bindings.sql


alter table public.email_templates
  drop constraint if exists email_templates_provider_binding_check,
  add constraint email_templates_provider_binding_check check (
    (
      provider_template_id is null
      and provider_template_alias is null
      and provider_template_published_at is null
    )
    or (
      nullif(btrim(provider_template_id), '') is not null
      and provider_template_alias ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
      and provider_template_published_at is not null
    )
  );
-- source: supabase/migrations/20260808003120_battleborn_resend_template_bindings.sql


create index if not exists email_templates_provider_binding_idx
  on public.email_templates(tenant_id, provider_template_alias)
  where provider_template_alias is not null and deleted_at is null;
-- source: supabase/migrations/20260812170000_storefront_inventory_demand_alerts.sql
-- Keep shopper-observed inventory conflicts separate from the existing
-- low-stock automation alert and notification pipeline.

create unique index if not exists product_variants_id_product_tenant_uidx
  on public.product_variants(id, product_id, tenant_id);
-- source: supabase/migrations/20260813022657_expand_local_pickup_fee_schema.sql
-- Phase 1 of the local-pickup fee rollout: expand the tenant schema without
-- changing any checkout total. The existing Production application continues
-- to omit this column, while the next application release can safely read its
-- zero default before a later activation migration sets a tenant fee.
alter table public.tenants
  add column if not exists local_pickup_fee_cents integer not null default 0
  check (local_pickup_fee_cents >= 0);
-- source: supabase/migrations/20260813121308_persist_product_description_format.sql
-- Product descriptions use a versioned, constrained Markdown-like contract. Keep the
-- content in the existing text column and persist its interpretation beside it
-- so storefronts cannot silently reinterpret or flatten formatted copy.
alter table public.products
  add column if not exists description_format text;
-- source: supabase/migrations/20260813121308_persist_product_description_format.sql


alter table public.products
  alter column description_format set default 'constrained_markdown_v1',
  alter column description_format set not null;
-- source: supabase/migrations/20260813121308_persist_product_description_format.sql


alter table public.products
  drop constraint if exists products_description_format_check;
-- source: supabase/migrations/20260813121308_persist_product_description_format.sql


alter table public.products
  add constraint products_description_format_check
  check (description_format = 'constrained_markdown_v1')
  not valid;
-- source: supabase/migrations/20260813121308_persist_product_description_format.sql


alter table public.products
  validate constraint products_description_format_check;
-- source: supabase/migrations/20260813135445_prepare_expired_checkout_status_constraints.sql
-- Stage the expanded status checks without scanning the payment tables while
-- holding the stronger lock needed to install each constraint. The following
-- migration validates and swaps these constraints before it writes `expired`.
alter table public.orders
  add constraint orders_payment_status_with_expired_check
  check (payment_status in ('not_required', 'pending', 'authorized', 'paid', 'expired', 'failed', 'refunded'))
  not valid;
-- source: supabase/migrations/20260813135445_prepare_expired_checkout_status_constraints.sql


alter table public.payment_transactions
  add constraint payment_transactions_status_with_expired_check
  check (status in ('pending', 'authorized', 'paid', 'expired', 'failed', 'refunded', 'voided'))
  not valid;
-- source: supabase/migrations/20260813135446_activate_expired_checkout_status_constraints.sql
-- Validate each staged check under a write-compatible lock before acquiring
-- the stronger metadata locks needed for the final constraint-name swaps.
alter table public.orders
  validate constraint orders_payment_status_with_expired_check;
-- source: supabase/migrations/20260813135446_activate_expired_checkout_status_constraints.sql

alter table public.payment_transactions
  validate constraint payment_transactions_status_with_expired_check;
-- source: supabase/migrations/20260813135446_activate_expired_checkout_status_constraints.sql


alter table public.orders
  drop constraint orders_payment_status_check;
-- source: supabase/migrations/20260813135446_activate_expired_checkout_status_constraints.sql

alter table public.orders
  rename constraint orders_payment_status_with_expired_check
  to orders_payment_status_check;
-- source: supabase/migrations/20260813135446_activate_expired_checkout_status_constraints.sql


alter table public.payment_transactions
  drop constraint payment_transactions_status_check;
-- source: supabase/migrations/20260813135446_activate_expired_checkout_status_constraints.sql

alter table public.payment_transactions
  rename constraint payment_transactions_status_with_expired_check
  to payment_transactions_status_check;
-- source: supabase/migrations/20260814140000_add_tenant_flat_sales_tax.sql
-- Strada owns the sales-tax calculation and durable order breakdown. Payment
-- providers continue to receive only the final tax-inclusive amount.
alter table public.tenants
  add column if not exists sales_tax_enabled boolean not null default false,
  add column if not exists sales_tax_rate_millionths integer not null default 0,
  add column if not exists sales_tax_fulfillment_taxable boolean not null default false;
-- source: supabase/migrations/20260814140000_add_tenant_flat_sales_tax.sql


alter table public.tenants
  drop constraint if exists tenants_sales_tax_rate_millionths_check,
  add constraint tenants_sales_tax_rate_millionths_check
    check (
      sales_tax_rate_millionths between 0 and 1000000
      and (not sales_tax_enabled or sales_tax_rate_millionths > 0)
    ) not valid;
-- source: supabase/migrations/20260814140000_add_tenant_flat_sales_tax.sql


alter table public.orders
  add column if not exists taxable_amount_cents integer not null default 0,
  add column if not exists sales_tax_rate_millionths integer,
  add column if not exists sales_tax_fulfillment_taxable boolean not null default false;
-- source: supabase/migrations/20260814140000_add_tenant_flat_sales_tax.sql


-- Add the order checks without holding an access-exclusive lock for a full
-- table scan. Existing rows satisfy these constraints through the new defaults.
alter table public.orders
  drop constraint if exists orders_taxable_amount_cents_check,
  add constraint orders_taxable_amount_cents_check
    check (taxable_amount_cents >= 0) not valid,
  drop constraint if exists orders_sales_tax_rate_millionths_check,
  add constraint orders_sales_tax_rate_millionths_check
    check (sales_tax_rate_millionths between 0 and 1000000) not valid;
-- source: supabase/migrations/20260814140001_validate_tenant_flat_sales_tax.sql
-- Validate the staged tax checks without retaining the stronger schema-change
-- lock from the preceding migration.
alter table public.tenants
  validate constraint tenants_sales_tax_rate_millionths_check;
-- source: supabase/migrations/20260814140001_validate_tenant_flat_sales_tax.sql


alter table public.orders
  validate constraint orders_taxable_amount_cents_check,
  validate constraint orders_sales_tax_rate_millionths_check;
-- source: supabase/migrations/20260814231545_staff_payable_orders.sql
-- Staff-created payable orders use the same private checkout core as the
-- storefront, while keeping staff authorization, replay evidence, and the
-- eventual customer payment-link email source tenant-bound and immutable.

create unique index if not exists customer_addresses_id_tenant_customer_uidx
  on public.customer_addresses(id, tenant_id, customer_id);
-- source: supabase/migrations/20260814231545_staff_payable_orders.sql


-- The phase-2 baseline installs the shared updated-at trigger on this event
-- table but omitted the column. Staff attribution updates exercise that
-- existing trigger, so complete its additive schema contract first.
alter table public.order_status_events
  add column if not exists updated_at timestamptz not null default pg_catalog.now();
-- source: supabase/migrations/20260814231545_staff_payable_orders.sql


-- payment_link_ready is a first-class contract-v1 customer event. The
-- existing snapshot checks remain unchanged apart from this additive key.
alter table public.email_events
  drop constraint if exists email_events_customer_snapshot_v1_check,
  add constraint email_events_customer_snapshot_v1_check check (
    customer_email_contract_version = 0
    or (
      event_type in (
        'auth_email_verification', 'auth_magic_sign_in', 'auth_password_reset',
        'auth_password_changed', 'order_received', 'order_cancelled',
        'payment_link_ready', 'payment_receipt', 'refund_confirmed',
        'invoice_ready', 'shipment_update'
      )
      and template_id is not null
      and template_version_id is not null
      and brand_profile_version_id is not null
      and nullif(pg_catalog.btrim(template_key_snapshot), '') is not null
      and nullif(pg_catalog.btrim(to_email), '') is not null
      and nullif(pg_catalog.btrim(sender_from_snapshot), '') is not null
      and provider_connection_id_snapshot is not null
      and nullif(pg_catalog.btrim(subject_snapshot), '') is not null
      and nullif(pg_catalog.btrim(body_text_snapshot), '') is not null
      and nullif(pg_catalog.btrim(body_html_snapshot), '') is not null
      and pg_catalog.char_length(subject_snapshot) <= 300
      and (preview_text_snapshot is null or pg_catalog.char_length(preview_text_snapshot) <= 500)
      and pg_catalog.octet_length(body_html_snapshot) <= 90000
      and pg_catalog.octet_length(body_text_snapshot) <= 200000
      and pg_catalog.jsonb_typeof(link_intent_snapshot) = 'object'
    )
  );
-- source: supabase/migrations/20260815172956_durable_account_linked_carts.sql


alter table public.product_variants
  add constraint product_variants_tenant_product_id_id_key
    unique using index product_variants_id_product_tenant_uidx;
-- source: supabase/migrations/20260816145427_order_payment_ledger.sql
-- Append-only, tenant-scoped evidence for payments accepted outside a hosted
-- processor. Legacy manual settlements are explicitly classified as unknown;
-- they are never inferred to have been cash payments.

create table public.order_payment_records (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  order_id uuid not null,
  record_type text not null check (record_type in ('payment', 'reversal')),
  payment_method text not null check (
    payment_method in (
      'cash',
      'check',
      'bank_transfer',
      'external_terminal',
      'other',
      'legacy_unknown'
    )
  ),
  amount_cents integer not null check (amount_cents > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  received_at timestamptz not null,
  reference text check (
    reference is null
    or (
      pg_catalog.length(reference) between 1 and 160
      and reference = pg_catalog.btrim(reference)
    )
  ),
  note text check (
    note is null
    or (
      pg_catalog.length(note) between 1 and 1000
      and note = pg_catalog.btrim(note)
    )
  ),
  actor_user_id uuid,
  actor_label text not null check (
    pg_catalog.length(actor_label) between 1 and 160
    and actor_label = pg_catalog.btrim(actor_label)
  ),
  receipt_identifier text not null check (
    pg_catalog.length(receipt_identifier) between 8 and 80
    and receipt_identifier = pg_catalog.btrim(receipt_identifier)
  ),
  idempotency_key text not null check (
    pg_catalog.length(idempotency_key) between 8 and 200
    and idempotency_key = pg_catalog.btrim(idempotency_key)
  ),
  reverses_payment_record_id uuid,
  created_at timestamptz not null default pg_catalog.now(),
  constraint order_payment_records_order_tenant_fkey
    foreign key (order_id, tenant_id)
    references public.orders(id, tenant_id)
    on delete restrict,
  constraint order_payment_records_id_tenant_key unique (id, tenant_id),
  constraint order_payment_records_receipt_tenant_key
    unique (tenant_id, receipt_identifier),
  constraint order_payment_records_idempotency_tenant_key
    unique (tenant_id, idempotency_key),
  constraint order_payment_records_reversal_tenant_fkey
    foreign key (reverses_payment_record_id, tenant_id)
    references public.order_payment_records(id, tenant_id)
    on delete restrict,
  constraint order_payment_records_shape_check check (
    (
      record_type = 'payment'
      and reverses_payment_record_id is null
    )
    or (
      record_type = 'reversal'
      and reverses_payment_record_id is not null
    )
  ),
  constraint order_payment_records_actor_check check (
    actor_user_id is not null
    or payment_method = 'legacy_unknown'
  ),
  constraint order_payment_records_other_note_check check (
    payment_method <> 'other'
    or pg_catalog.length(coalesce(note, '')) >= 3
  )
);
-- source: supabase/migrations/20260816145427_order_payment_ledger.sql


create unique index order_payment_records_one_reversal_idx
  on public.order_payment_records(reverses_payment_record_id)
  where reverses_payment_record_id is not null;
-- source: supabase/migrations/20260816145427_order_payment_ledger.sql


create index order_payment_records_tenant_order_received_idx
  on public.order_payment_records(tenant_id, order_id, received_at desc, created_at desc);
-- source: supabase/migrations/20260816145427_order_payment_ledger.sql


create index order_payment_records_actor_received_idx
  on public.order_payment_records(tenant_id, actor_user_id, received_at desc)
  where actor_user_id is not null;
-- source: supabase/migrations/20260816145427_order_payment_ledger.sql


alter table public.order_payment_records enable row level security;
-- source: supabase/migrations/20260816145427_order_payment_ledger.sql


create table public.order_payment_review_holds (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  order_id uuid not null,
  hold_reason text not null check (
    hold_reason in ('payment_reversal', 'late_provider_payment')
  ),
  status text not null default 'open' check (status in ('open', 'resolved')),
  source_payment_record_id uuid,
  source_payment_transaction_id uuid,
  source_webhook_event_id uuid,
  owns_order_hold boolean not null,
  opened_by_user_id uuid,
  opened_by_label text not null check (
    pg_catalog.length(opened_by_label) between 1 and 160
    and opened_by_label = pg_catalog.btrim(opened_by_label)
  ),
  opened_at timestamptz not null default pg_catalog.now(),
  resolved_by_user_id uuid,
  resolved_by_label text,
  resolution_note text,
  resolved_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint order_payment_review_holds_order_tenant_fkey
    foreign key (order_id, tenant_id)
    references public.orders(id, tenant_id)
    on delete restrict,
  constraint order_payment_review_holds_source_tenant_fkey
    foreign key (source_payment_record_id, tenant_id)
    references public.order_payment_records(id, tenant_id)
    on delete restrict,
  constraint order_payment_review_holds_transaction_tenant_order_fkey
    foreign key (source_payment_transaction_id, tenant_id, order_id)
    references public.payment_transactions(id, tenant_id, order_id)
    on delete restrict,
  constraint order_payment_review_holds_webhook_tenant_fkey
    foreign key (source_webhook_event_id, tenant_id)
    references public.webhook_events(id, tenant_id)
    on delete restrict,
  constraint order_payment_review_holds_source_shape_check check (
    (
      hold_reason = 'payment_reversal'
      and source_payment_record_id is not null
      and source_payment_transaction_id is null
      and source_webhook_event_id is null
    )
    or (
      hold_reason = 'late_provider_payment'
      and source_payment_record_id is null
      and source_payment_transaction_id is not null
      and source_webhook_event_id is not null
    )
  ),
  constraint order_payment_review_holds_resolution_shape_check check (
    (
      status = 'open'
      and resolved_by_user_id is null
      and resolved_by_label is null
      and resolution_note is null
      and resolved_at is null
    )
    or (
      status = 'resolved'
      and resolved_by_label is not null
      and pg_catalog.length(resolved_by_label) between 1 and 160
      and resolved_by_label = pg_catalog.btrim(resolved_by_label)
      and pg_catalog.length(resolution_note) between 10 and 1000
      and resolution_note = pg_catalog.btrim(resolution_note)
      and resolved_at is not null
    )
  )
);
-- source: supabase/migrations/20260816145427_order_payment_ledger.sql


create unique index order_payment_review_holds_one_open_reversal_idx
  on public.order_payment_review_holds(tenant_id, order_id)
  where status = 'open'
    and resolved_at is null
    and hold_reason = 'payment_reversal';
-- source: supabase/migrations/20260816145427_order_payment_ledger.sql


create index order_payment_review_holds_order_history_idx
  on public.order_payment_review_holds(tenant_id, order_id, opened_at desc);
-- source: supabase/migrations/20260816145427_order_payment_ledger.sql


create unique index order_payment_review_holds_late_transaction_uidx
  on public.order_payment_review_holds(tenant_id, source_payment_transaction_id)
  where hold_reason = 'late_provider_payment';
-- source: supabase/migrations/20260816145427_order_payment_ledger.sql


alter table public.order_payment_review_holds enable row level security;
-- source: supabase/migrations/20260816145427_order_payment_ledger.sql


create index if not exists email_events_shipment_tracking_queue_idx
  on public.email_events(tenant_id, order_id, created_at)
  where status = 'queued'
    and event_type in (
      'shipment_update',
      'battleborn_shipment_tracking_internal'
    );
-- Native PaymentSheet uses raw PaymentIntents for both tenant-owned direct
-- Stripe accounts and Connect accounts. Keep the same durable reservation,
-- idempotency, and provider-first reconciliation protections for both modes.

drop index if exists public.payment_transactions_stripe_expiry_idx;
-- source: supabase/migrations/20260827010031_support_direct_stripe_native_payment_intents.sql

create index payment_transactions_stripe_expiry_idx
  on public.payment_transactions(reconciliation_next_attempt_at, checkout_expires_at, id)
  where provider_type in ('stripe_connect', 'stripe_direct')
    and status = 'pending'
    and external_id ~ '^pi_';
-- source: supabase/migrations/20260827170000_harden_customer_profile_first.sql


create index customers_active_tenant_email_normalized_idx
  on public.customers(tenant_id, pg_catalog.lower(pg_catalog.btrim(email)))
  where deleted_at is null
    and status = 'active'
    and nullif(pg_catalog.btrim(email), '') is not null;
-- source: supabase/migrations/20260827170000_harden_customer_profile_first.sql


create index customers_active_tenant_phone_normalized_idx
  on public.customers(tenant_id, app_private.normalize_customer_profile_phone(phone))
  where deleted_at is null
    and status = 'active'
    and app_private.normalize_customer_profile_phone(phone) is not null;
-- source: supabase/migrations/20260827180000_verified_military_benefit_backend_foundation.sql


alter table public.discount_codes
  add column if not exists redemption_mode text not null default 'public_code';
-- source: supabase/migrations/20260827180000_verified_military_benefit_backend_foundation.sql


alter table public.discount_codes
  drop constraint if exists discount_codes_redemption_mode_check,
  add constraint discount_codes_redemption_mode_check
    check (redemption_mode in ('public_code', 'verified_eligibility'));
-- source: supabase/migrations/20260827190000_strada_vitality_abandoned_cart_sms.sql


alter table public.customers
  add column marketing_sms_opt_in boolean not null default false,
  add column marketing_sms_consent_version text,
  add column sms_time_zone text,
  add constraint customers_marketing_sms_consent_shape_check check (
    marketing_sms_opt_in is false
    or (
      sms_opt_in is true
      and phone is not null
      and btrim(phone) <> ''
      and btrim(coalesce(marketing_sms_consent_version, '')) <> ''
      and sms_time_zone in (
        'America/New_York',
        'America/Chicago',
        'America/Denver',
        'America/Phoenix',
        'America/Los_Angeles',
        'America/Anchorage',
        'Pacific/Honolulu'
      )
    )
  );
-- source: supabase/migrations/20260828002747_govx_verified_discounts.sql
-- GOVX verified benefits are a service-owned, opaque-state redemption mode.
-- The customer-facing code field remains exclusively for public promotions.
alter table public.discount_codes
  add column if not exists redemption_mode text not null default 'public_code',
  add column if not exists verified_provider text,
  add column if not exists verified_groups text[] not null default '{}',
  add column if not exists verified_configuration_digest text,
  add column if not exists verified_campaign_id text,
  add column if not exists verified_sync_status text not null default 'not_requested',
  add column if not exists verified_sync_error text;
-- source: supabase/migrations/20260828002747_govx_verified_discounts.sql


alter table public.discount_codes
  drop constraint if exists discount_codes_redemption_mode_check,
  add constraint discount_codes_redemption_mode_check
    check (redemption_mode in ('public_code', 'govx_verified')),
  drop constraint if exists discount_codes_verified_offer_check,
  add constraint discount_codes_verified_offer_check check (
    (redemption_mode = 'public_code'
      and verified_provider is null
      and cardinality(verified_groups) = 0
      and verified_configuration_digest is null
      and verified_campaign_id is null
      and verified_sync_status = 'not_requested'
      and verified_sync_error is null)
    or
    (redemption_mode = 'govx_verified'
      and verified_provider = 'govx'
      and cardinality(verified_groups) > 0
      and verified_groups <@ array['military','military-family','other-govt','teacher','law-enforcement','medical','fire','first-responders']::text[]
      and nullif(btrim(verified_configuration_digest), '') is not null
      and (verified_campaign_id is null or verified_campaign_id ~ '^[1-9][0-9]*$')
      and (verified_sync_status <> 'ready' or (
        verified_campaign_id is not null
        and verified_campaign_id ~ '^[1-9][0-9]*$'
      ))
      and (status <> 'active' or (
        verified_sync_status = 'ready'
        and verified_campaign_id is not null
        and verified_campaign_id ~ '^[1-9][0-9]*$'
      ))
      and (verified_sync_status = 'error') = (nullif(btrim(verified_sync_error), '') is not null))
  ),
  drop constraint if exists discount_codes_verified_sync_status_check,
  add constraint discount_codes_verified_sync_status_check
    check (verified_sync_status in ('not_requested', 'pending', 'ready', 'error'));
-- source: supabase/migrations/20260828002747_govx_verified_discounts.sql


create unique index if not exists discount_codes_one_govx_offer_per_tenant
  on public.discount_codes (tenant_id)
  where redemption_mode = 'govx_verified' and deleted_at is null;
-- source: supabase/migrations/20260828002747_govx_verified_discounts.sql

create index if not exists discount_codes_public_code_lookup_idx
  on public.discount_codes (tenant_id, upper(btrim(code)))
  where redemption_mode = 'public_code' and deleted_at is null;
-- source: supabase/migrations/20260828010000_harden_govx_attempts_and_campaign_sync.sql


-- An ID-less provider create can become indeterminate after dispatch.  This
-- marker is written before a job may POST and is only cleared by a confirmed
-- create/finalizer result.  Lease expiry must never turn uncertainty into a
-- second automatic POST.
alter table public.discount_codes
  add column if not exists govx_create_attempted_at timestamptz;
-- source: supabase/migrations/20260828010000_harden_govx_attempts_and_campaign_sync.sql


alter table public.discount_codes
  add column if not exists govx_sync_claim_token uuid,
  add column if not exists govx_sync_lease_expires_at timestamptz,
  add column if not exists govx_sync_requested_at timestamptz,
  add column if not exists govx_sync_requested_digest text;
-- source: supabase/migrations/20260831155216_tenant_package_presets.sql
-- Tenant-owned reusable package definitions. Existing complete parcel settings
-- become one default preset so the shipping workflow remains usable after the
-- application switches from the legacy singleton parcel fields.
create table public.tenant_package_presets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 100),
  length numeric(8,2) not null check (length > 0),
  width numeric(8,2) not null check (width > 0),
  height numeric(8,2) not null check (height > 0),
  distance_unit text not null default 'in' check (distance_unit in ('in', 'cm')),
  weight numeric(8,2) not null check (weight > 0),
  mass_unit text not null default 'lb' check (mass_unit in ('lb', 'oz', 'g', 'kg')),
  is_default boolean not null default false,
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenant_package_presets_default_active_check
    check (not is_default or status = 'active'),
  unique (id, tenant_id)
);
-- source: supabase/migrations/20260831155216_tenant_package_presets.sql


create unique index tenant_package_presets_tenant_name_uidx
  on public.tenant_package_presets(tenant_id, lower(name));
-- source: supabase/migrations/20260831155216_tenant_package_presets.sql


create unique index tenant_package_presets_one_default_uidx
  on public.tenant_package_presets(tenant_id)
  where is_default;
-- source: supabase/migrations/20260831155216_tenant_package_presets.sql


create index tenant_package_presets_active_idx
  on public.tenant_package_presets(tenant_id, created_at, id)
  where status = 'active';
-- source: supabase/migrations/20260831155216_tenant_package_presets.sql


alter table public.tenant_package_presets enable row level security;
-- source: supabase/migrations/20260831155216_tenant_package_presets.sql


alter table public.shipments
  add column package_preset_id uuid,
  add column package_name text,
  add column parcel_length numeric(8,2),
  add column parcel_width numeric(8,2),
  add column parcel_height numeric(8,2),
  add column parcel_distance_unit text,
  add column parcel_weight numeric(8,2),
  add column parcel_mass_unit text,
  add constraint shipments_package_name_check
    check (package_name is null or (package_name = btrim(package_name) and char_length(package_name) between 1 and 100)) not valid,
  add constraint shipments_parcel_length_check check (parcel_length is null or parcel_length > 0) not valid,
  add constraint shipments_parcel_width_check check (parcel_width is null or parcel_width > 0) not valid,
  add constraint shipments_parcel_height_check check (parcel_height is null or parcel_height > 0) not valid,
  add constraint shipments_parcel_distance_unit_check
    check (parcel_distance_unit is null or parcel_distance_unit in ('in', 'cm')) not valid,
  add constraint shipments_parcel_weight_check check (parcel_weight is null or parcel_weight > 0) not valid,
  add constraint shipments_parcel_mass_unit_check
    check (parcel_mass_unit is null or parcel_mass_unit in ('lb', 'oz', 'g', 'kg')) not valid,
  add constraint shipments_parcel_snapshot_complete_check
    check (
      (package_preset_id is null and package_name is null
        and parcel_length is null and parcel_width is null and parcel_height is null
        and parcel_distance_unit is null and parcel_weight is null and parcel_mass_unit is null)
      or
      (package_preset_id is not null and package_name is not null
        and parcel_length is not null and parcel_width is not null and parcel_height is not null
        and parcel_distance_unit is not null and parcel_weight is not null and parcel_mass_unit is not null)
    ) not valid,
  add constraint shipments_package_preset_tenant_fkey
    foreign key (package_preset_id, tenant_id)
    references public.tenant_package_presets(id, tenant_id)
    on delete restrict
    not valid;
-- source: supabase/migrations/20260831155216_tenant_package_presets.sql


create index shipments_package_preset_idx
  on public.shipments(tenant_id, package_preset_id)
  where package_preset_id is not null;
-- source: supabase/migrations/20260831155216_tenant_package_presets.sql


alter table public.shipments
  validate constraint shipments_package_name_check,
  validate constraint shipments_parcel_length_check,
  validate constraint shipments_parcel_width_check,
  validate constraint shipments_parcel_height_check,
  validate constraint shipments_parcel_distance_unit_check,
  validate constraint shipments_parcel_weight_check,
  validate constraint shipments_parcel_mass_unit_check,
  validate constraint shipments_parcel_snapshot_complete_check,
  validate constraint shipments_package_preset_tenant_fkey;
-- source: supabase/migrations/20260831170000_customer_experience_reviews.sql


create unique index if not exists orders_review_owner_uidx
  on public.orders(tenant_id, id, customer_id);
-- source: supabase/migrations/20260831200000_correct_operator_plan_pricing.sql


alter table public.tenant_service_agreements
  drop constraint tenant_service_agreements_source_pdf_sha256_check;
-- source: supabase/migrations/20260831200000_correct_operator_plan_pricing.sql


alter table public.tenant_service_agreements
  add constraint tenant_service_agreements_source_pdf_sha256_check check (
    source_pdf_sha256 in (
      '70bc36f83248c4a0b4a533bd23a021ebf0e8d5d427a4e1e91d1023ac513f9fc1',
      '7646485977751441c12990fe193a4d5759d3e989d09cb3cfd995b33d17d2c4cd',
      '92673ef42dadf18580a351fb16dcdd934e50411572154fac523a7f1daad1ab91'
    )
  );
-- source: supabase/migrations/20260903200000_correct_launch_plan_pricing.sql


-- Existing executed agreements remain immutable. New signatures use the
-- versioned agreement below and its matching source PDF.
alter table public.tenant_service_agreements
  drop constraint tenant_service_agreements_source_pdf_sha256_check;
-- source: supabase/migrations/20260903200000_correct_launch_plan_pricing.sql


alter table public.tenant_service_agreements
  add constraint tenant_service_agreements_source_pdf_sha256_check check (
    source_pdf_sha256 in (
      '70bc36f83248c4a0b4a533bd23a021ebf0e8d5d427a4e1e91d1023ac513f9fc1',
      '7646485977751441c12990fe193a4d5759d3e989d09cb3cfd995b33d17d2c4cd',
      '92673ef42dadf18580a351fb16dcdd934e50411572154fac523a7f1daad1ab91',
      '2514dbc4f7c03da4780f8dc952e58eae4334cddfe4686c4878ac73b2e2e99e88'
    )
  );
-- source: supabase/migrations/20260905100000_financial_reconciliation.sql


alter table public.payment_transactions
  add column refunded_amount_cents integer not null default 0 check (refunded_amount_cents >= 0 and refunded_amount_cents <= amount_cents),
  add column stripe_charge_id text,
  add column stripe_payment_intent_id text,
  add column stripe_dispute_id text,
  add column stripe_dispute_status text,
  add column stripe_dispute_event_at timestamptz;
-- source: supabase/migrations/20260905100000_financial_reconciliation.sql


create table public.stripe_financial_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  order_id uuid not null,
  payment_transaction_id uuid not null,
  provider_id uuid not null,
  provider_account_id text not null,
  event_id text not null,
  event_type text not null,
  event_created_at timestamptz not null,
  verified_payload_sha256 text not null check (verified_payload_sha256 ~ '^[a-f0-9]{64}$'),
  refunded_amount_cents integer not null check (refunded_amount_cents >= 0),
  dispute_id text,
  dispute_status text,
  created_at timestamptz not null default now(),
  foreign key (payment_transaction_id, tenant_id, order_id)
    references public.payment_transactions(id, tenant_id, order_id) on delete restrict,
  unique(provider_account_id,event_id)
);
-- source: supabase/migrations/20260905100000_financial_reconciliation.sql

alter table public.stripe_financial_events enable row level security;
-- source: supabase/migrations/20260905100000_financial_reconciliation.sql


alter table public.order_payment_review_holds drop constraint order_payment_review_holds_hold_reason_check;
-- source: supabase/migrations/20260905100000_financial_reconciliation.sql

alter table public.order_payment_review_holds add constraint order_payment_review_holds_hold_reason_check
  check (hold_reason in ('payment_reversal','late_provider_payment','stripe_partial_refund','stripe_full_refund','stripe_dispute'));
-- source: supabase/migrations/20260905100000_financial_reconciliation.sql

alter table public.order_payment_review_holds drop constraint order_payment_review_holds_source_shape_check;
-- source: supabase/migrations/20260905100000_financial_reconciliation.sql

alter table public.order_payment_review_holds add constraint order_payment_review_holds_source_shape_check check (
  (hold_reason = 'payment_reversal' and source_payment_record_id is not null and source_payment_transaction_id is null and source_webhook_event_id is null)
  or (hold_reason = 'late_provider_payment' and source_payment_record_id is null and source_payment_transaction_id is not null and source_webhook_event_id is not null)
  or (hold_reason in ('stripe_partial_refund','stripe_full_refund','stripe_dispute') and source_payment_record_id is null and source_payment_transaction_id is not null and source_webhook_event_id is null)
);
-- source: supabase/migrations/20260905100000_financial_reconciliation.sql

create unique index order_payment_review_holds_stripe_open_idx
 on public.order_payment_review_holds(tenant_id,source_payment_transaction_id,hold_reason)
 where status='open' and hold_reason in ('stripe_partial_refund','stripe_full_refund','stripe_dispute');
-- source: supabase/migrations/20260905100000_financial_reconciliation.sql



alter table public.shipments add column tracking_notification_pending boolean not null default false;
-- source: supabase/migrations/20260905100000_financial_reconciliation.sql

alter table public.shipments drop constraint shipments_label_purchase_status_check;
-- source: supabase/migrations/20260905100000_financial_reconciliation.sql

alter table public.shipments add constraint shipments_label_purchase_status_check
 check(label_purchase_status in ('not_requested','processing','reconciliation_required','succeeded','failed'));
-- source: supabase/migrations/20260905100000_financial_reconciliation.sql

create index shipments_order_label_claim_idx on public.shipments(tenant_id,order_id)
 where label_purchase_status in ('processing','reconciliation_required','succeeded');
-- source: supabase/migrations/20260907194432_cover_financial_reconciliation_foreign_keys.sql


create index if not exists stripe_financial_events_transaction_fk_idx
  on public.stripe_financial_events(payment_transaction_id, tenant_id, order_id);
-- source: supabase/migrations/20260914150000_bulk_buyer_accounts.sql
-- Bulk buyers are customer organizations, never tenant or platform members.
-- Existing seller-owned products, batches, orders and reservations remain canonical.
create table public.bulk_buyer_portals (
  tenant_id uuid primary key references public.tenants(id),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,62}$'),
  name text not null check (char_length(name) between 2 and 120),
  enabled boolean not null default false
);
-- source: supabase/migrations/20260914150000_bulk_buyer_accounts.sql

create table public.bulk_buyer_accounts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.bulk_buyer_portals(tenant_id),
  customer_id uuid not null,
  address_id uuid not null,
  name text not null check (char_length(name) between 2 and 120),
  active boolean not null default false,
  commercial_version integer not null default 1,
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  shipping_cents integer not null default 0 check (shipping_cents between 0 and 1000000),
  tax_basis_points integer not null default 0 check (tax_basis_points between 0 and 10000),
  unique(id, tenant_id),
  foreign key (customer_id, tenant_id) references public.customers(id, tenant_id),
  foreign key (address_id, tenant_id, customer_id) references public.customer_addresses(id, tenant_id, customer_id)
);
-- source: supabase/migrations/20260914150000_bulk_buyer_accounts.sql

create table public.bulk_buyer_members (
  account_id uuid not null references public.bulk_buyer_accounts(id),
  user_id uuid not null references auth.users(id),
  active boolean not null default true,
  primary key(account_id, user_id)
);
-- source: supabase/migrations/20260914150000_bulk_buyer_accounts.sql


create table public.bulk_buyer_catalog (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  tenant_id uuid not null,
  variant_id uuid not null,
  batch_id uuid not null,
  unit_price_cents integer not null check (unit_price_cents between 1 and 100000000),
  minimum_quantity integer not null default 1 check (minimum_quantity > 0),
  quantity_increment integer not null default 1 check (quantity_increment > 0),
  maximum_quantity integer not null default 100000 check (maximum_quantity between minimum_quantity and 100000),
  price_tiers jsonb not null default '[]'::jsonb check (app_private.valid_bulk_price_tiers(price_tiers)),
  active boolean not null default true,
  version integer not null default 1,
  unique(account_id, variant_id, batch_id),
  foreign key(account_id, tenant_id) references public.bulk_buyer_accounts(id, tenant_id),
  foreign key(variant_id, tenant_id) references public.product_variants(id, tenant_id),
  foreign key(batch_id, tenant_id) references public.batches(id, tenant_id)
);
-- source: supabase/migrations/20260914150000_bulk_buyer_accounts.sql

create table public.bulk_buyer_orders (
  order_id uuid primary key,
  tenant_id uuid not null,
  account_id uuid not null,
  requested_by uuid not null references auth.users(id),
  request_id uuid not null,
  request_payload jsonb not null,
  created_at timestamptz not null default now(),
  unique(account_id, request_id),
  foreign key(order_id, tenant_id) references public.orders(id, tenant_id),
  foreign key(account_id, tenant_id) references public.bulk_buyer_accounts(id, tenant_id)
);
-- source: supabase/migrations/20260914150000_bulk_buyer_accounts.sql

create table public.bulk_warehouse_members (
  tenant_id uuid not null references public.bulk_buyer_portals(tenant_id),
  user_id uuid not null references auth.users(id),
  active boolean not null default true,
  primary key(tenant_id,user_id)
);
-- source: supabase/migrations/20260914150000_bulk_buyer_accounts.sql

create table public.bulk_buyer_audit (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references public.tenants(id),
  actor_id uuid not null references auth.users(id), action text not null,
  subject_id uuid, created_at timestamptz not null default now()
);
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql
-- Product-scoped fulfillment authority. This migration deliberately does not
-- alter tenant_members, Suite plan entitlements, or platform billing rows.

create table public.fulfillment_provider_accounts (
  id uuid primary key default gen_random_uuid(),
  operator_tenant_id uuid not null unique references public.tenants(id) on delete restrict,
  account_kind text not null check (account_kind in ('internal', 'external')),
  status text not null default 'onboarding' check (status in ('onboarding', 'active', 'suspended', 'archived')),
  version integer not null default 1 check (version > 0),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, operator_tenant_id)
);
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create table public.fulfillment_provider_services (
  provider_id uuid not null references public.fulfillment_provider_accounts(id) on delete restrict,
  service_key text not null check (service_key in ('wholesale', 'fulfillment')),
  status text not null default 'disabled' check (status in ('enabled', 'disabled')),
  version integer not null default 1 check (version > 0),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (provider_id, service_key)
);
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create table public.fulfillment_client_relationships (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.fulfillment_provider_accounts(id) on delete restrict,
  client_tenant_id uuid not null references public.tenants(id) on delete restrict,
  status text not null default 'pending_client_acceptance'
    check (status in ('pending_client_acceptance', 'active', 'revoked')),
  version integer not null default 1 check (version > 0),
  requested_by uuid not null references auth.users(id) on delete restrict,
  requested_at timestamptz not null default now(),
  accepted_by uuid references auth.users(id) on delete restrict,
  accepted_at timestamptz,
  revoked_by uuid references auth.users(id) on delete restrict,
  revoked_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint fulfillment_relationship_provider_client_unique unique (provider_id, client_tenant_id),
  unique (id, provider_id, client_tenant_id)
);
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create table public.fulfillment_client_services (
  relationship_id uuid not null references public.fulfillment_client_relationships(id) on delete restrict,
  service_key text not null check (service_key in ('wholesale', 'fulfillment')),
  status text not null default 'requested' check (status in ('requested', 'enabled', 'disabled')),
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default now(),
  primary key (relationship_id, service_key)
);
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create table public.fulfillment_client_purchasing_links (
  relationship_id uuid primary key,
  provider_id uuid not null,
  provider_tenant_id uuid not null,
  client_tenant_id uuid not null,
  purchasing_account_id uuid not null,
  linked_by uuid not null references auth.users(id) on delete restrict,
  linked_at timestamptz not null default now(),
  constraint fulfillment_purchasing_provider_account_unique unique (provider_tenant_id, purchasing_account_id),
  foreign key (relationship_id, provider_id, client_tenant_id)
    references public.fulfillment_client_relationships(id, provider_id, client_tenant_id) on delete restrict,
  foreign key (provider_id, provider_tenant_id)
    references public.fulfillment_provider_accounts(id, operator_tenant_id) on delete restrict,
  foreign key (purchasing_account_id, provider_tenant_id)
    references public.bulk_buyer_accounts(id, tenant_id) on delete restrict
);
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create table public.fulfillment_client_entitlements (
  client_tenant_id uuid primary key references public.tenants(id) on delete restrict,
  plan_key text not null default 'pilot_25' check (plan_key = 'pilot_25'),
  status text not null default 'active' check (status in ('active', 'suspended', 'disabled')),
  included_active_staff smallint not null default 25 check (included_active_staff = 25),
  version integer not null default 1 check (version > 0),
  activated_by uuid not null references auth.users(id) on delete restrict,
  activated_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create table public.fulfillment_provider_members (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.fulfillment_provider_accounts(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  role text not null check (role in ('provider_manager', 'warehouse_staff', 'viewer')),
  status text not null default 'active' check (status in ('active', 'disabled')),
  version integer not null default 1 check (version > 0),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider_id, user_id)
);
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create table public.fulfillment_client_members (
  id uuid primary key default gen_random_uuid(),
  client_tenant_id uuid not null references public.tenants(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  role text not null check (role in ('client_owner', 'client_manager', 'salesperson', 'pos_employee', 'viewer')),
  status text not null default 'active' check (status in ('active', 'disabled')),
  version integer not null default 1 check (version > 0),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_tenant_id, user_id)
);
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create table public.fulfillment_staff_invitations (
  id uuid primary key default gen_random_uuid(),
  scope_kind text not null check (scope_kind in ('provider', 'client')),
  provider_id uuid references public.fulfillment_provider_accounts(id) on delete restrict,
  client_tenant_id uuid references public.tenants(id) on delete restrict,
  invited_email text not null check (
    char_length(btrim(invited_email)) between 3 and 254
    and invited_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  role text not null check (role in ('provider_manager', 'warehouse_staff', 'client_owner', 'client_manager', 'salesperson', 'pos_employee', 'viewer')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  version integer not null default 1 check (version > 0),
  invited_by uuid not null references auth.users(id) on delete restrict,
  expires_at timestamptz not null,
  accepted_by uuid references auth.users(id) on delete restrict,
  accepted_at timestamptz,
  revoked_by uuid references auth.users(id) on delete restrict,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (scope_kind = 'provider' and provider_id is not null and client_tenant_id is null and role in ('provider_manager', 'warehouse_staff', 'viewer'))
    or
    (scope_kind = 'client' and provider_id is null and client_tenant_id is not null and role in ('client_owner', 'client_manager', 'salesperson', 'pos_employee', 'viewer'))
  )
);
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create unique index fulfillment_staff_invitations_provider_pending_idx
  on public.fulfillment_staff_invitations(provider_id, lower(invited_email))
  where scope_kind = 'provider' and status = 'pending';
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql

create unique index fulfillment_staff_invitations_client_pending_idx
  on public.fulfillment_staff_invitations(client_tenant_id, lower(invited_email))
  where scope_kind = 'client' and status = 'pending';
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql

create index fulfillment_provider_members_user_idx
  on public.fulfillment_provider_members(user_id, provider_id) where status = 'active';
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql

create index fulfillment_client_members_user_idx
  on public.fulfillment_client_members(user_id, client_tenant_id) where status = 'active';
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql

create index fulfillment_relationships_client_idx
  on public.fulfillment_client_relationships(client_tenant_id, provider_id) where status = 'active';
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create table public.fulfillment_access_request_receipts (
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  request_id uuid not null,
  action text not null,
  payload jsonb not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (actor_user_id, request_id)
);
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create table public.fulfillment_access_audit (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid references public.fulfillment_provider_accounts(id) on delete restrict,
  client_tenant_id uuid references public.tenants(id) on delete restrict,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null,
  subject_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
-- source: supabase/migrations/20260915115828_fulfillment_access_management.sql
-- Phase 1B management and invitation delivery. Fulfillment authority remains
-- separate from Suite membership, plan, add-on, and billing state.

alter table public.fulfillment_client_relationships
  drop constraint fulfillment_relationship_provider_client_unique;
-- source: supabase/migrations/20260915115828_fulfillment_access_management.sql

create unique index fulfillment_client_relationships_open_pair_idx
  on public.fulfillment_client_relationships(provider_id, client_tenant_id)
  where status <> 'revoked';
-- source: supabase/migrations/20260915115828_fulfillment_access_management.sql


alter table public.fulfillment_client_purchasing_links
  drop constraint fulfillment_purchasing_provider_account_unique;
-- source: supabase/migrations/20260915115828_fulfillment_access_management.sql

alter table public.fulfillment_client_purchasing_links
  add column status text not null default 'active' check (status in ('active', 'disabled')),
  add column version integer not null default 1 check (version > 0),
  add column disabled_by uuid references auth.users(id) on delete restrict,
  add column disabled_at timestamptz;
-- source: supabase/migrations/20260915115828_fulfillment_access_management.sql

create unique index fulfillment_client_purchasing_links_active_account_idx
  on public.fulfillment_client_purchasing_links(provider_tenant_id, purchasing_account_id)
  where status = 'active';
-- source: supabase/migrations/20260915115828_fulfillment_access_management.sql


alter table public.fulfillment_staff_invitations
  add column email_event_id uuid references public.email_events(id) on delete restrict;
-- source: supabase/migrations/20260915122853_fulfillment_locations_and_sku_mappings.sql
-- Fulfillment Phase 2A: flat scope-owned locations, scoped assignments, and
-- provider-proposed/client-confirmed SKU mappings. No stock quantity, order,
-- payment, Suite membership, or billing state is changed by this migration.

create table public.fulfillment_location_addresses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  line1 text not null check (char_length(btrim(line1)) between 2 and 160),
  line2 text check (line2 is null or char_length(btrim(line2)) between 1 and 160),
  city text not null check (char_length(btrim(city)) between 2 and 100),
  region text not null check (char_length(btrim(region)) between 2 and 100),
  postal_code text not null check (char_length(btrim(postal_code)) between 3 and 20),
  country_code text not null default 'US' check (country_code = 'US'),
  created_at timestamptz not null default now()
);
-- source: supabase/migrations/20260915122853_fulfillment_locations_and_sku_mappings.sql


create table public.fulfillment_locations (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid references public.fulfillment_provider_accounts(id) on delete restrict,
  client_tenant_id uuid references public.tenants(id) on delete restrict,
  kind text not null check (kind in ('warehouse', 'store', 'rep')),
  code text not null check (code ~ '^[A-Z0-9][A-Z0-9._-]{0,31}$'),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  status text not null default 'active' check (status in ('active', 'held', 'retired')),
  timezone text not null,
  address_id uuid not null references public.fulfillment_location_addresses(id) on delete restrict,
  version integer not null default 1 check (version > 0),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (provider_id is not null and client_tenant_id is null and kind = 'warehouse')
    or (provider_id is null and client_tenant_id is not null and kind in ('store', 'rep'))
  ),
  unique (id, provider_id),
  unique (id, client_tenant_id)
);
-- source: supabase/migrations/20260915122853_fulfillment_locations_and_sku_mappings.sql

create unique index fulfillment_locations_provider_code_idx
  on public.fulfillment_locations(provider_id, code) where provider_id is not null;
-- source: supabase/migrations/20260915122853_fulfillment_locations_and_sku_mappings.sql

create unique index fulfillment_locations_client_code_idx
  on public.fulfillment_locations(client_tenant_id, code) where client_tenant_id is not null;
-- source: supabase/migrations/20260915122853_fulfillment_locations_and_sku_mappings.sql


create table public.fulfillment_location_assignments (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references public.fulfillment_locations(id) on delete restrict,
  membership_scope text not null check (membership_scope in ('provider', 'client')),
  provider_membership_id uuid references public.fulfillment_provider_members(id) on delete restrict,
  client_membership_id uuid references public.fulfillment_client_members(id) on delete restrict,
  role text not null check (role in ('manager', 'operator', 'receiver', 'viewer')),
  status text not null default 'active' check (status in ('active', 'disabled')),
  version integer not null default 1 check (version > 0),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (membership_scope = 'provider' and provider_membership_id is not null and client_membership_id is null)
    or (membership_scope = 'client' and provider_membership_id is null and client_membership_id is not null)
  )
);
-- source: supabase/migrations/20260915122853_fulfillment_locations_and_sku_mappings.sql

create unique index fulfillment_location_provider_assignment_idx
  on public.fulfillment_location_assignments(location_id, provider_membership_id)
  where provider_membership_id is not null;
-- source: supabase/migrations/20260915122853_fulfillment_locations_and_sku_mappings.sql

create unique index fulfillment_location_client_assignment_idx
  on public.fulfillment_location_assignments(location_id, client_membership_id)
  where client_membership_id is not null;
-- source: supabase/migrations/20260915122853_fulfillment_locations_and_sku_mappings.sql


create table public.fulfillment_sku_mappings (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null,
  provider_id uuid not null,
  client_tenant_id uuid not null,
  provider_variant_id uuid not null references public.product_variants(id) on delete restrict,
  client_variant_id uuid not null references public.product_variants(id) on delete restrict,
  status text not null default 'requested' check (status in ('requested', 'active', 'rejected', 'disabled')),
  version integer not null default 1 check (version > 0),
  proposed_by uuid not null references auth.users(id) on delete restrict,
  proposed_at timestamptz not null default now(),
  decided_by uuid references auth.users(id) on delete restrict,
  decided_at timestamptz,
  updated_at timestamptz not null default now(),
  foreign key (relationship_id, provider_id, client_tenant_id)
    references public.fulfillment_client_relationships(id, provider_id, client_tenant_id) on delete restrict,
  unique (relationship_id, provider_variant_id),
  unique (relationship_id, client_variant_id)
);
-- source: supabase/migrations/20260915122853_fulfillment_locations_and_sku_mappings.sql


alter table public.fulfillment_location_addresses enable row level security;
-- source: supabase/migrations/20260915122853_fulfillment_locations_and_sku_mappings.sql

alter table public.fulfillment_locations enable row level security;
-- source: supabase/migrations/20260915122853_fulfillment_locations_and_sku_mappings.sql

alter table public.fulfillment_location_assignments enable row level security;
-- source: supabase/migrations/20260915122853_fulfillment_locations_and_sku_mappings.sql

alter table public.fulfillment_sku_mappings enable row level security;
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql
-- Fulfillment Phase 2B: immutable lot-level custody/title ledger and two-sided
-- transfers. Existing batches and order_inventory_reservations remain the
-- sellable/reserved quantity authority and are reconciled, never replaced.

create table public.fulfillment_stock_balances (
  id uuid primary key default gen_random_uuid(),
  stock_owner_tenant_id uuid not null references public.tenants(id) on delete restrict,
  custodian_provider_id uuid references public.fulfillment_provider_accounts(id) on delete restrict,
  location_id uuid not null references public.fulfillment_locations(id) on delete restrict,
  batch_id uuid not null references public.batches(id) on delete restrict,
  quantity_on_hand integer not null default 0 check (quantity_on_hand >= 0),
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (stock_owner_tenant_id,custodian_provider_id,location_id,batch_id)
);
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql


create table public.fulfillment_transfers (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid references public.fulfillment_client_relationships(id) on delete restrict,
  source_location_id uuid not null references public.fulfillment_locations(id) on delete restrict,
  destination_location_id uuid not null references public.fulfillment_locations(id) on delete restrict,
  stock_owner_tenant_id uuid not null references public.tenants(id) on delete restrict,
  destination_owner_tenant_id uuid not null references public.tenants(id) on delete restrict,
  title_transfer boolean not null default false,
  status text not null default 'requested' check (status in ('requested','dispatched','received','exception','cancelled')),
  version integer not null default 1 check (version > 0),
  requested_by uuid not null references auth.users(id) on delete restrict,
  requested_at timestamptz not null default now(),
  dispatched_by uuid references auth.users(id) on delete restrict,
  dispatched_at timestamptz,
  received_by uuid references auth.users(id) on delete restrict,
  received_at timestamptz,
  updated_at timestamptz not null default now(),
  check (source_location_id <> destination_location_id),
  check ((title_transfer and stock_owner_tenant_id <> destination_owner_tenant_id)
    or (not title_transfer and stock_owner_tenant_id = destination_owner_tenant_id))
);
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql


create table public.fulfillment_transfer_lines (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references public.fulfillment_transfers(id) on delete restrict,
  batch_id uuid not null references public.batches(id) on delete restrict,
  destination_batch_id uuid references public.batches(id) on delete restrict,
  quantity_sent integer not null check (quantity_sent > 0),
  quantity_received integer check (quantity_received between 0 and quantity_sent),
  discrepancy_quantity integer check (discrepancy_quantity between 0 and quantity_sent),
  version integer not null default 1 check (version > 0),
  unique (transfer_id,batch_id)
);
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql


create table public.fulfillment_transfer_events (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references public.fulfillment_transfers(id) on delete restrict,
  event_type text not null check (event_type in ('requested','dispatched','received','exception','cancelled')),
  from_status text,
  to_status text not null,
  from_version integer,
  to_version integer not null check (to_version > 0),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  request_id uuid not null,
  evidence jsonb not null default '{}'::jsonb check (jsonb_typeof(evidence)='object'),
  created_at timestamptz not null default now(),
  unique (transfer_id,request_id),
  unique (transfer_id,to_version)
);
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql


create table public.fulfillment_stock_ledger (
  id uuid primary key default gen_random_uuid(),
  stock_owner_tenant_id uuid not null references public.tenants(id) on delete restrict,
  custodian_provider_id uuid references public.fulfillment_provider_accounts(id) on delete restrict,
  location_id uuid not null references public.fulfillment_locations(id) on delete restrict,
  batch_id uuid not null references public.batches(id) on delete restrict,
  quantity_delta integer not null check (quantity_delta <> 0),
  event_type text not null check (event_type in ('opening_balance','transfer_dispatch','transfer_receive','title_receive','return_receive','quarantine','discrepancy_adjustment')),
  source_type text not null check (source_type in ('batch','transfer','return','reconciliation')),
  source_id uuid not null,
  request_id uuid not null,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (event_type,source_type,source_id,location_id,batch_id,request_id)
);
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql

create unique index fulfillment_stock_opening_batch_idx on public.fulfillment_stock_ledger(batch_id)
  where event_type='opening_balance';
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql


alter table public.fulfillment_stock_balances enable row level security;
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql

alter table public.fulfillment_transfers enable row level security;
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql

alter table public.fulfillment_transfer_lines enable row level security;
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql

alter table public.fulfillment_transfer_events enable row level security;
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql

alter table public.fulfillment_stock_ledger enable row level security;
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql
-- Fulfillment Phase 2C: independently payable split-order disclosure, linked
-- workflow records, separate obligations, cancellation evidence, and
-- non-financial quarantined returns.

create table public.fulfillment_order_split_groups(
 id uuid primary key default gen_random_uuid(),
 client_tenant_id uuid not null references public.tenants(id) on delete restrict,
 status text not null default 'confirmed' check(status in('confirmed','cancelled')),
 currency text not null default 'USD' check(currency='USD'),
 version integer not null default 1 check(version>0),
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql

create table public.fulfillment_order_split_members(
 split_group_id uuid not null references public.fulfillment_order_split_groups(id) on delete restrict,
 order_id uuid not null references public.orders(id) on delete restrict,
 stock_source_location_id uuid not null references public.fulfillment_locations(id) on delete restrict,
 fulfillment_method text not null check(fulfillment_method in('local_handover','shipment')),
 created_at timestamptz not null default now(),primary key(split_group_id,order_id),unique(order_id)
);
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql

create table public.fulfillment_linked_orders(
 id uuid primary key default gen_random_uuid(),
 client_tenant_id uuid not null references public.tenants(id) on delete restrict,
 provider_id uuid references public.fulfillment_provider_accounts(id) on delete restrict,
 relationship_id uuid references public.fulfillment_client_relationships(id) on delete restrict,
 retail_order_id uuid not null references public.orders(id) on delete restrict,
 wholesale_order_id uuid references public.orders(id) on delete restrict,
 fulfillment_operation_id uuid references public.tenant_managed_fulfillment_work_orders(id) on delete restrict,
 split_group_id uuid references public.fulfillment_order_split_groups(id) on delete restrict,
 stock_source_location_id uuid not null references public.fulfillment_locations(id) on delete restrict,
 fulfillment_method text not null check(fulfillment_method in('local_handover','shipment')),
 workflow text not null check(workflow in('local','client_warehouse','supplier_owned')),
 status text not null default 'active' check(status in('active','cancelled','completed','review_required')),
 hold_code text check(hold_code is null or hold_code in('stock_mismatch','payment_review','procurement_review','return_review')),
 version integer not null default 1 check(version>0),
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(retail_order_id),
 check((workflow='local' and provider_id is null and relationship_id is null and wholesale_order_id is null and fulfillment_operation_id is null)
   or (workflow='client_warehouse' and provider_id is not null and relationship_id is not null and wholesale_order_id is null)
   or (workflow='supplier_owned' and provider_id is not null and relationship_id is not null and wholesale_order_id is not null and fulfillment_operation_id is null))
);
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql

create table public.fulfillment_order_obligations(
 id uuid primary key default gen_random_uuid(),linked_order_id uuid not null references public.fulfillment_linked_orders(id) on delete restrict,
 obligation_kind text not null check(obligation_kind in('retail_revenue','procurement','fulfillment_fee')),
 source_order_id uuid references public.orders(id) on delete restrict,amount_cents integer check(amount_cents is null or amount_cents>=0),
 currency text not null default 'USD' check(currency='USD'),
 status text not null check(status in('pending','provider_observed','cancelled','review_required','unpriced')),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(linked_order_id,obligation_kind),
 check((obligation_kind='fulfillment_fee' and amount_cents is null and status='unpriced')
   or (obligation_kind<>'fulfillment_fee' and amount_cents is not null and source_order_id is not null))
);
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql

create table public.fulfillment_linked_order_events(
 id uuid primary key default gen_random_uuid(),linked_order_id uuid not null references public.fulfillment_linked_orders(id) on delete restrict,
 event_type text not null check(event_type in('linked','cancelled','completed','review_required')),
 from_status text,to_status text not null,from_version integer,to_version integer not null check(to_version>0),
 actor_user_id uuid not null references auth.users(id) on delete restrict,request_id uuid not null,
 evidence jsonb not null default '{}'::jsonb check(jsonb_typeof(evidence)='object'),created_at timestamptz not null default now(),
 unique(linked_order_id,request_id),unique(linked_order_id,to_version)
);
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql

create table public.fulfillment_returns(
 id uuid primary key default gen_random_uuid(),linked_order_id uuid not null references public.fulfillment_linked_orders(id) on delete restrict,
 client_tenant_id uuid not null references public.tenants(id) on delete restrict,location_id uuid not null references public.fulfillment_locations(id) on delete restrict,
 status text not null default 'received_quarantine' check(status in('received_quarantine','reviewed','closed')),
 received_by uuid not null references auth.users(id) on delete restrict,received_at timestamptz not null default now(),
 request_id uuid not null,unique(linked_order_id,request_id)
);
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql

create table public.fulfillment_return_lines(
 id uuid primary key default gen_random_uuid(),return_id uuid not null references public.fulfillment_returns(id) on delete restrict,
 order_item_id uuid not null references public.order_items(id) on delete restrict,destination_batch_id uuid not null references public.batches(id) on delete restrict,
 quantity integer not null check(quantity>0),created_at timestamptz not null default now(),unique(return_id,order_item_id)
);
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql


alter table public.fulfillment_order_split_groups enable row level security;
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql

alter table public.fulfillment_order_split_members enable row level security;
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql

alter table public.fulfillment_linked_orders enable row level security;
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql

alter table public.fulfillment_order_obligations enable row level security;
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql

alter table public.fulfillment_linked_order_events enable row level security;
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql

alter table public.fulfillment_returns enable row level security;
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql

alter table public.fulfillment_return_lines enable row level security;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql
-- Fulfillment Phase 3: server-authoritative online POS and cash register records.
-- Client retail funds remain in the client's own eligible payment-provider account.

alter table public.fulfillment_stock_ledger drop constraint fulfillment_stock_ledger_event_type_check,
 add constraint fulfillment_stock_ledger_event_type_check check(event_type in('opening_balance','transfer_dispatch','transfer_receive','title_receive','return_receive','quarantine','discrepancy_adjustment','pos_reserve','pos_release'));
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

alter table public.fulfillment_stock_ledger drop constraint fulfillment_stock_ledger_source_type_check,
 add constraint fulfillment_stock_ledger_source_type_check check(source_type in('batch','transfer','return','reconciliation','pos_sale'));
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql


create table public.pos_tax_coverages(
 id uuid primary key default gen_random_uuid(),client_tenant_id uuid not null references public.tenants(id) on delete restrict,
 country_code text not null check(country_code='US'),region text not null check(region~'^[A-Z]{2}$'),status text not null default 'active' check(status in('active','disabled')),
 version integer not null default 1 check(version>0),created_by uuid not null references auth.users(id) on delete restrict,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(client_tenant_id,country_code,region)
);
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

create table public.pos_registers(
 id uuid primary key default gen_random_uuid(),client_tenant_id uuid not null references public.tenants(id) on delete restrict,
 location_id uuid not null references public.fulfillment_locations(id) on delete restrict,code text not null,name text not null,
 status text not null default 'active' check(status in('active','disabled')),accepts_cash boolean not null default true,
 version integer not null default 1 check(version>0),created_by uuid not null references auth.users(id) on delete restrict,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(client_tenant_id,code),unique(id,client_tenant_id)
);
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

create table public.pos_register_assignments(
 id uuid primary key default gen_random_uuid(),register_id uuid not null references public.pos_registers(id) on delete restrict,
 client_membership_id uuid not null references public.fulfillment_client_members(id) on delete restrict,
 role text not null check(role in('operator','manager')),status text not null default 'active' check(status in('active','disabled')),
 version integer not null default 1 check(version>0),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(register_id,client_membership_id)
);
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

create table public.pos_register_sessions(
 id uuid primary key default gen_random_uuid(),register_id uuid not null references public.pos_registers(id) on delete restrict,
 client_tenant_id uuid not null references public.tenants(id) on delete restrict,actor_user_id uuid not null references auth.users(id) on delete restrict,
 status text not null default 'open' check(status in('open','closed')),opening_cash_cents integer not null check(opening_cash_cents>=0),
 expected_closing_cash_cents integer,actual_closing_cash_cents integer,discrepancy_cents integer,opened_at timestamptz not null default now(),closed_at timestamptz,
 version integer not null default 1 check(version>0),unique(id,client_tenant_id)
);
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

create unique index pos_register_one_open_session_idx on public.pos_register_sessions(register_id) where status='open';
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

create table public.pos_cash_events(
 id uuid primary key default gen_random_uuid(),session_id uuid not null references public.pos_register_sessions(id) on delete restrict,
 event_type text not null check(event_type in('opening','sale','change','correction','refund','closing')),
 amount_cents integer not null,actor_user_id uuid not null references auth.users(id) on delete restrict,request_id uuid not null,
 evidence jsonb not null default '{}'::jsonb check(jsonb_typeof(evidence)='object'),created_at timestamptz not null default now(),unique(session_id,request_id,event_type)
);
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

create table public.pos_quotes(
 id uuid primary key default gen_random_uuid(),client_tenant_id uuid not null references public.tenants(id) on delete restrict,
 location_id uuid not null references public.fulfillment_locations(id) on delete restrict,register_id uuid not null references public.pos_registers(id) on delete restrict,
 actor_user_id uuid not null references auth.users(id) on delete restrict,fulfillment_method text not null check(fulfillment_method in('local_handover','shipment')),
 country_code text not null check(country_code='US'),region text not null check(region~'^[A-Z]{2}$'),currency text not null default 'USD' check(currency='USD'),
 subtotal_cents integer not null check(subtotal_cents>=0),discount_cents integer not null default 0 check(discount_cents>=0),
 taxable_amount_cents integer not null check(taxable_amount_cents>=0),tax_rate_millionths integer not null check(tax_rate_millionths between 1 and 1000000),
 tax_cents integer not null check(tax_cents>=0),total_cents integer not null check(total_cents>=0),
 status text not null default 'open' check(status in('open','consumed','expired','cancelled')),expires_at timestamptz not null,
 version integer not null default 1 check(version>0),request_id uuid not null,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(actor_user_id,request_id),unique(id,client_tenant_id)
);
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

create table public.pos_quote_lines(
 id uuid primary key default gen_random_uuid(),quote_id uuid not null references public.pos_quotes(id) on delete restrict,
 variant_id uuid not null references public.product_variants(id) on delete restrict,batch_id uuid not null references public.batches(id) on delete restrict,
 product_name text not null,sku text,quantity integer not null check(quantity>0),unit_price_cents integer not null check(unit_price_cents>=0),line_total_cents integer not null check(line_total_cents>=0),unique(quote_id,variant_id,batch_id)
);
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

create table public.pos_sales(
 id uuid primary key default gen_random_uuid(),client_tenant_id uuid not null references public.tenants(id) on delete restrict,
 quote_id uuid not null unique references public.pos_quotes(id) on delete restrict,order_id uuid not null unique references public.orders(id) on delete restrict,
 register_id uuid not null references public.pos_registers(id) on delete restrict,session_id uuid references public.pos_register_sessions(id) on delete restrict,
 actor_user_id uuid not null references auth.users(id) on delete restrict,payment_method text not null check(payment_method in('cash','online')),
 status text not null check(status in('awaiting_payment','paid','cancelled','refunded','review_required')),net_sales_cents integer not null check(net_sales_cents>=0),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(id,client_tenant_id)
);
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

create table public.pos_sale_lines(
 id uuid primary key default gen_random_uuid(),sale_id uuid not null references public.pos_sales(id) on delete restrict,
 order_item_id uuid not null unique references public.order_items(id) on delete restrict,variant_id uuid not null references public.product_variants(id) on delete restrict,
 batch_id uuid not null references public.batches(id) on delete restrict,quantity integer not null check(quantity>0),unit_price_cents integer not null check(unit_price_cents>=0),line_total_cents integer not null check(line_total_cents>=0)
);
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

create table public.pos_payment_attempts(
 id uuid primary key default gen_random_uuid(),sale_id uuid not null references public.pos_sales(id) on delete restrict,
 client_tenant_id uuid not null references public.tenants(id) on delete restrict,payment_provider_id uuid not null references public.payment_providers(id) on delete restrict,
 provider_type text not null check(provider_type in('square','stripe_connect','stripe_direct')),payment_transaction_id uuid not null unique references public.payment_transactions(id) on delete restrict,
 status text not null default 'creating' check(status in('creating','pending','uncertain','paid','failed','expired')),
 amount_cents integer not null check(amount_cents>0),currency text not null default 'USD' check(currency='USD'),provider_external_id text,
 expires_at timestamptz not null,version integer not null default 1 check(version>0),request_id uuid not null,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(client_tenant_id,request_id)
);
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

create unique index pos_sale_one_unresolved_payment_idx on public.pos_payment_attempts(sale_id) where status in('creating','pending','uncertain');
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

create table public.pos_payment_links(
 id uuid primary key default gen_random_uuid(),attempt_id uuid not null unique references public.pos_payment_attempts(id) on delete restrict,
 token_sha256 text not null unique check(token_sha256~'^[0-9a-f]{64}$'),checkout_url text not null check(checkout_url~'^https://'),expires_at timestamptz not null,created_at timestamptz not null default now()
);
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

create table public.pos_payment_events(
 id uuid primary key default gen_random_uuid(),attempt_id uuid not null references public.pos_payment_attempts(id) on delete restrict,
 provider_event_id text not null,provider_event_at timestamptz not null,event_type text not null,target_status text not null,
 evidence jsonb not null default '{}'::jsonb check(jsonb_typeof(evidence)='object'),created_at timestamptz not null default now(),unique(attempt_id,provider_event_id)
);
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

create table public.pos_returns(
 id uuid primary key default gen_random_uuid(),sale_id uuid not null references public.pos_sales(id) on delete restrict,client_tenant_id uuid not null references public.tenants(id) on delete restrict,
 status text not null default 'requested' check(status in('requested','received','closed')),reason text not null,requested_by uuid not null references auth.users(id) on delete restrict,
 request_id uuid not null,created_at timestamptz not null default now(),unique(client_tenant_id,request_id)
);
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

create table public.pos_refund_attempts(
 id uuid primary key default gen_random_uuid(),return_id uuid not null references public.pos_returns(id) on delete restrict,sale_id uuid not null references public.pos_sales(id) on delete restrict,
 payment_attempt_id uuid references public.pos_payment_attempts(id) on delete restrict,amount_cents integer not null check(amount_cents>0),
 status text not null default 'requested' check(status in('requested','uncertain','succeeded','failed')),provider_refund_id text,version integer not null default 1 check(version>0),created_at timestamptz not null default now()
);
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql


alter table public.pos_tax_coverages enable row level security;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql
alter table public.pos_registers enable row level security;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

alter table public.pos_register_assignments enable row level security;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql
alter table public.pos_register_sessions enable row level security;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

alter table public.pos_cash_events enable row level security;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql
alter table public.pos_quotes enable row level security;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql
alter table public.pos_quote_lines enable row level security;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

alter table public.pos_sales enable row level security;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql
alter table public.pos_sale_lines enable row level security;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql
alter table public.pos_payment_attempts enable row level security;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

alter table public.pos_payment_links enable row level security;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql
alter table public.pos_payment_events enable row level security;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql
alter table public.pos_returns enable row level security;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql
alter table public.pos_refund_attempts enable row level security;
-- source: supabase/migrations/20260915153000_fulfillment_payment_hardware.sql
-- Fulfillment Phase 5: US server-driven smart readers. Native Tap to Pay stays
-- explicitly disabled until device eligibility, app entitlements, and builds are approved.

alter table public.pos_sales drop constraint pos_sales_payment_method_check;
-- source: supabase/migrations/20260915153000_fulfillment_payment_hardware.sql

alter table public.pos_sales add constraint pos_sales_payment_method_check check(payment_method in('cash','online','hardware'));
-- source: supabase/migrations/20260915153000_fulfillment_payment_hardware.sql


create table public.pos_hardware_capabilities(
 id uuid primary key default gen_random_uuid(),client_tenant_id uuid not null references public.tenants(id) on delete restrict,
 payment_provider_id uuid not null references public.payment_providers(id) on delete restrict,
 capability text not null check(capability in('square_terminal','stripe_internet_reader','square_tap_to_pay','stripe_tap_to_pay')),
 country_code text not null default 'US' check(country_code='US'),model text not null,
 status text not null default 'disabled' check(status in('enabled','disabled')),version integer not null default 1 check(version>0),
 configured_by uuid not null references auth.users(id) on delete restrict,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(client_tenant_id,payment_provider_id,capability)
);
-- source: supabase/migrations/20260915153000_fulfillment_payment_hardware.sql

create table public.pos_reader_registrations(
 id uuid primary key default gen_random_uuid(),client_tenant_id uuid not null references public.tenants(id) on delete restrict,
 payment_provider_id uuid not null references public.payment_providers(id) on delete restrict,capability_id uuid not null references public.pos_hardware_capabilities(id) on delete restrict,
 location_id uuid not null references public.fulfillment_locations(id) on delete restrict,register_id uuid references public.pos_registers(id) on delete restrict,
 provider_device_id text not null,model text not null,status text not null default 'active' check(status in('active','disabled')),
 version integer not null default 1 check(version>0),registered_by uuid not null references auth.users(id) on delete restrict,
 provider_evidence jsonb not null check(jsonb_typeof(provider_evidence)='object'),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 unique(payment_provider_id,provider_device_id)
);
-- source: supabase/migrations/20260915153000_fulfillment_payment_hardware.sql

create table public.pos_hardware_payment_attempts(
 id uuid primary key default gen_random_uuid(),sale_id uuid not null unique references public.pos_sales(id) on delete restrict,
 client_tenant_id uuid not null references public.tenants(id) on delete restrict,payment_provider_id uuid not null references public.payment_providers(id) on delete restrict,
 reader_registration_id uuid not null references public.pos_reader_registrations(id) on delete restrict,payment_transaction_id uuid not null unique references public.payment_transactions(id) on delete restrict,
 provider_type text not null check(provider_type in('square','stripe_connect','stripe_direct')),provider_checkout_id text,
 status text not null default 'creating' check(status in('creating','pending','uncertain','succeeded','failed','cancelled')),
 amount_cents integer not null check(amount_cents>0),currency text not null default 'USD' check(currency='USD'),version integer not null default 1 check(version>0),
 request_id uuid not null,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(client_tenant_id,request_id)
);
-- source: supabase/migrations/20260915153000_fulfillment_payment_hardware.sql

create unique index pos_hardware_one_unresolved_reader_idx on public.pos_hardware_payment_attempts(reader_registration_id) where status in('creating','pending','uncertain');
-- source: supabase/migrations/20260915153000_fulfillment_payment_hardware.sql

create table public.pos_hardware_payment_events(
 id uuid primary key default gen_random_uuid(),attempt_id uuid not null references public.pos_hardware_payment_attempts(id) on delete restrict,
 provider_event_id text not null,provider_event_at timestamptz not null,target_status text not null,evidence jsonb not null check(jsonb_typeof(evidence)='object'),created_at timestamptz not null default now(),unique(attempt_id,provider_event_id)
);
-- source: supabase/migrations/20260915153000_fulfillment_payment_hardware.sql


alter table public.pos_hardware_capabilities enable row level security;
-- source: supabase/migrations/20260915153000_fulfillment_payment_hardware.sql
alter table public.pos_reader_registrations enable row level security;
-- source: supabase/migrations/20260915153000_fulfillment_payment_hardware.sql
alter table public.pos_hardware_payment_attempts enable row level security;
-- source: supabase/migrations/20260915153000_fulfillment_payment_hardware.sql
alter table public.pos_hardware_payment_events enable row level security;
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql
-- Fulfillment Phase 6: outside-provider operating controls. Commercial billing is
-- deliberately manual-only until prices and billing authorization are approved.

create table public.fulfillment_provider_profiles(
 provider_id uuid primary key references public.fulfillment_provider_accounts(id) on delete restrict,
 display_name text not null check(length(btrim(display_name)) between 1 and 120),
 support_email text, logo_url text, accent_color text,
 status text not null default 'draft' check(status in('draft','approved')),
 version integer not null default 1 check(version>0),updated_by uuid references auth.users(id),updated_at timestamptz not null default now(),
 check(support_email is null or support_email=lower(support_email)),
 check(logo_url is null or logo_url ~ '^https://'),check(accent_color is null or accent_color ~ '^#[0-9A-Fa-f]{6}$')
);
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql

create table public.fulfillment_provider_onboarding(
 provider_id uuid primary key references public.fulfillment_provider_accounts(id) on delete restrict,
 stage text not null default 'profile' check(stage in('profile','identity_review','operations_review','pilot_ready','offboarded')),
 verification_status text not null default 'not_started' check(verification_status in('not_started','pending','verified','rejected')),
 operation_status text not null default 'not_started' check(operation_status in('not_started','pending','passed','failed')),
 checklist jsonb not null default '{}'::jsonb check(jsonb_typeof(checklist)='object'),
 version integer not null default 1 check(version>0),reviewed_by uuid references auth.users(id),reviewed_at timestamptz,updated_at timestamptz not null default now()
);
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql

create table public.fulfillment_provider_software_entitlements(
 provider_id uuid primary key references public.fulfillment_provider_accounts(id) on delete restrict,
 plan_key text not null default 'pilot_manual' check(plan_key in('pilot_manual')),
 status text not null default 'inactive' check(status in('inactive','active','suspended','ended')),
 billing_mode text not null default 'manual' check(billing_mode='manual'),automatic_billing_enabled boolean not null default false check(automatic_billing_enabled=false),
 version integer not null default 1 check(version>0),effective_at timestamptz,ended_at timestamptz,updated_by uuid references auth.users(id),updated_at timestamptz not null default now()
);
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql

create table public.fulfillment_provider_support_cases(
 id uuid primary key default gen_random_uuid(),provider_id uuid not null references public.fulfillment_provider_accounts(id) on delete restrict,
 client_tenant_id uuid references public.tenants(id) on delete restrict,
 opened_by uuid not null references auth.users(id),category text not null check(category in('access','inventory','orders','payments','devices','export','other')),
 subject text not null check(length(btrim(subject)) between 1 and 160),description text not null check(length(btrim(description)) between 1 and 4000),
 status text not null default 'open' check(status in('open','in_progress','waiting','resolved','closed')),version integer not null default 1 check(version>0),created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql

create table public.fulfillment_provider_export_requests(
 id uuid primary key default gen_random_uuid(),provider_id uuid not null references public.fulfillment_provider_accounts(id) on delete restrict,
 requested_by uuid not null references auth.users(id),scope text not null check(scope in('provider_configuration','clients','operations','complete_portable')),
 status text not null default 'queued' check(status in('queued','processing','ready','failed','expired')),format text not null default 'jsonl' check(format in('jsonl','csv_bundle')),
 artifact_key text,manifest jsonb not null default '{}'::jsonb check(jsonb_typeof(manifest)='object'),expires_at timestamptz,
 created_at timestamptz not null default now(),completed_at timestamptz,
 check((status='ready' and artifact_key is not null and expires_at is not null) or status<>'ready')
);
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql

create table public.fulfillment_provider_recovery_events(
 id uuid primary key default gen_random_uuid(),provider_id uuid not null references public.fulfillment_provider_accounts(id) on delete restrict,
 event_type text not null check(event_type in('snapshot_verified','restore_rehearsal','suspension','reactivation','offboarding_started','offboarding_completed')),
 status text not null check(status in('recorded','passed','failed')),evidence jsonb not null check(jsonb_typeof(evidence)='object'),recorded_by uuid not null references auth.users(id),recorded_at timestamptz not null default now()
);
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql


alter table public.fulfillment_provider_profiles enable row level security;
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql
alter table public.fulfillment_provider_onboarding enable row level security;
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql
alter table public.fulfillment_provider_software_entitlements enable row level security;
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql
alter table public.fulfillment_provider_support_cases enable row level security;
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql
alter table public.fulfillment_provider_export_requests enable row level security;
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql
alter table public.fulfillment_provider_recovery_events enable row level security;
-- source: supabase/migrations/20260915170000_fulfillment_pos_seller_ordering.sql
-- Make the fulfillment POS usable as a seller order desk while preserving
-- client-owned catalog, payment, tax, and inventory boundaries.

alter table public.pos_quotes
  add column if not exists customer_snapshot jsonb not null default '{}'::jsonb
  check (jsonb_typeof(customer_snapshot) = 'object');
-- source: supabase/migrations/20260915170000_fulfillment_pos_seller_ordering.sql


-- Qualified buyer organizations receive one commercial tier when the account
-- is created. Sellers can select the organization, but never the tier, while
-- building an order. Existing organizations remain unassigned until a manager
-- explicitly reviews them, so rollout cannot silently guess commercial terms.
alter table public.bulk_buyer_accounts
  add column if not exists pricing_tier text
  check (pricing_tier in ('tier_2', 'tier_3'));
-- source: supabase/migrations/20260915170000_fulfillment_pos_seller_ordering.sql


alter table public.pos_quotes
  add column if not exists organization_account_id uuid
    references public.bulk_buyer_accounts(id) on delete restrict,
  add column if not exists organization_pricing_tier text
    check (organization_pricing_tier in ('tier_2', 'tier_3')),
  add column if not exists organization_commercial_version integer
    check (organization_commercial_version > 0);
-- source: supabase/migrations/20260915170000_fulfillment_pos_seller_ordering.sql


create table public.pos_organization_tier_prices (
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  sku text not null check (char_length(sku) between 2 and 160),
  source_code text not null check (char_length(source_code) between 1 and 40),
  tier_2_individual_cents integer not null check (tier_2_individual_cents > 0),
  tier_2_kit_cents integer not null check (tier_2_kit_cents > 0),
  tier_3_individual_cents integer not null check (tier_3_individual_cents > 0),
  tier_3_kit_cents integer not null check (tier_3_kit_cents > 0),
  kit_quantity integer not null default 10 check (kit_quantity = 10),
  created_at timestamptz not null default now(),
  primary key (tenant_id, sku)
);
-- source: supabase/migrations/20260915170000_fulfillment_pos_seller_ordering.sql

alter table public.pos_organization_tier_prices enable row level security;
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql
-- Permanent individual attribution. Codes never confer authorization.
create table public.fulfillment_user_codes (
  user_id uuid primary key references auth.users(id) on delete restrict,
  code_number bigint generated always as identity unique,
  code text generated always as ('SV-' || lpad(code_number::text,greatest(6,length(code_number::text)),'0')) stored unique,
  issued_at timestamptz not null default now()
);
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql

alter table public.fulfillment_user_codes enable row level security;

-- SECTION: routines
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql


create or replace function app_private.apply_fulfillment_stock_delta(
 p_owner uuid,p_custodian uuid,p_location uuid,p_batch uuid,p_delta integer,p_event text,
 p_source_type text,p_source_id uuid,p_request uuid,p_actor uuid
) returns integer language plpgsql security definer set search_path=''
as $$
declare balance public.fulfillment_stock_balances; next_quantity integer;
begin
 select * into balance from public.fulfillment_stock_balances
 where stock_owner_tenant_id=p_owner and custodian_provider_id is not distinct from p_custodian
   and location_id=p_location and batch_id=p_batch for update;
 if not found then
   if p_delta<0 then raise exception 'fulfillment_stock_unavailable' using errcode='23514'; end if;
   insert into public.fulfillment_stock_balances(stock_owner_tenant_id,custodian_provider_id,location_id,batch_id,quantity_on_hand)
   values(p_owner,p_custodian,p_location,p_batch,p_delta) returning * into balance;
 else
   next_quantity:=balance.quantity_on_hand+p_delta;
   if next_quantity<0 then raise exception 'fulfillment_stock_unavailable' using errcode='23514'; end if;
   update public.fulfillment_stock_balances set quantity_on_hand=next_quantity,version=version+1,updated_at=now()
   where id=balance.id returning * into balance;
 end if;
 insert into public.fulfillment_stock_ledger(stock_owner_tenant_id,custodian_provider_id,location_id,batch_id,
   quantity_delta,event_type,source_type,source_id,request_id,actor_user_id)
 values(p_owner,p_custodian,p_location,p_batch,p_delta,p_event,p_source_type,p_source_id,p_request,p_actor);
 return balance.quantity_on_hand;
end $$;
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create or replace function app_private.begin_fulfillment_access_request(
  p_actor uuid, p_request uuid, p_action text, p_payload jsonb
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare receipt public.fulfillment_access_request_receipts;
begin
  if p_request is null then raise exception 'fulfillment_request_invalid' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text || ':' || p_request::text, 0));
  select * into receipt from public.fulfillment_access_request_receipts
    where actor_user_id = p_actor and request_id = p_request;
  if found and (receipt.action <> p_action or receipt.payload <> p_payload) then
    raise exception 'fulfillment_request_conflict' using errcode = '23505';
  end if;
  return case when found then receipt.result else null end;
end
$$;
-- source: supabase/migrations/20260915115828_fulfillment_access_management.sql


create or replace function app_private.disable_revoked_fulfillment_purchasing_link()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.status <> 'revoked' and new.status = 'revoked' then
    update public.fulfillment_client_purchasing_links
    set status = 'disabled', version = version + 1, disabled_by = new.revoked_by,
      disabled_at = coalesce(new.revoked_at, now())
    where relationship_id = new.id and status = 'active';
  end if;
  return new;
end
$$;
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create or replace function app_private.enforce_fulfillment_client_staff_limit()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare allowed_count integer; current_count integer;
begin
  if new.status <> 'active' then return new; end if;
  if tg_op = 'UPDATE' and old.client_tenant_id = new.client_tenant_id and old.status = 'active' then return new; end if;
  select included_active_staff into allowed_count
  from public.fulfillment_client_entitlements
  where client_tenant_id = new.client_tenant_id and status = 'active'
  for update;
  if allowed_count is null then
    raise exception 'fulfillment_entitlement_required' using errcode = '23514';
  end if;
  select count(*) into current_count from public.fulfillment_client_members member
  where member.client_tenant_id = new.client_tenant_id and member.status = 'active'
    and (tg_op <> 'UPDATE' or member.id <> new.id);
  if current_count >= allowed_count then
    raise exception 'fulfillment_staff_limit_exceeded' using errcode = '23514';
  end if;
  return new;
end
$$;
-- source: supabase/migrations/20260915170000_fulfillment_pos_seller_ordering.sql


create or replace function app_private.enforce_pos_organization_pricing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists(
    select 1 from public.tenants tenant
    where tenant.id = new.client_tenant_id and tenant.slug = 'strada-vitality'
  ) and not exists(
    select 1
    from public.bulk_buyer_accounts account
    where account.id = new.organization_account_id
      and account.tenant_id = new.client_tenant_id
      and account.active
      and account.pricing_tier = new.organization_pricing_tier
      and account.commercial_version = new.organization_commercial_version
  ) then
    raise exception 'pos_organization_tier_required' using errcode = '23514';
  end if;
  return new;
end
$$;
-- source: supabase/migrations/20260916033000_fulfillment_identity_auth_guard.sql
-- Profiles intentionally permit portable seeds without an Auth identity.
-- Preserve that existing platform-member contract; only real Auth users get codes.
create or replace function app_private.ensure_fulfillment_user_code(p_user uuid)
returns text language plpgsql security definer set search_path='' as $$
declare result text;
begin
  if p_user is null or not exists(select 1 from auth.users where id=p_user) then return null; end if;
  insert into public.fulfillment_user_codes(user_id) values(p_user) on conflict(user_id) do nothing;
  select code into result from public.fulfillment_user_codes where user_id=p_user;
  return result;
end $$;
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create or replace function app_private.finish_fulfillment_access_request(
  p_actor uuid, p_request uuid, p_action text, p_payload jsonb, p_result jsonb
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.fulfillment_access_request_receipts(actor_user_id, request_id, action, payload, result)
  values (p_actor, p_request, p_action, p_payload, p_result);
  return p_result;
end
$$;
-- source: supabase/migrations/20260915220000_fulfillment_workspace_settings.sql
-- Platform owners/admins manage active fulfillment workspaces without duplicate
-- staff memberships. Ordinary staff remain bounded to their own relationships.
-- Active business, service, entitlement and record-validity gates remain intact.

create or replace function app_private.fulfillment_role_capabilities(p_role text)
returns text[]
language sql immutable set search_path = ''
as $$
  select case p_role
    when 'platform_admin' then array[
      'platform.fulfillment.admin', 'provider.relationships.manage', 'provider.staff.manage',
      'provider.facilities.manage', 'provider.billing.manage', 'fulfillment.read', 'fulfillment.work', 'fulfillment.ship',
      'client.staff.manage', 'client.owners.manage', 'client.settings.manage', 'client.catalog.manage',
      'client.pricing.manage', 'client.stock.adjust', 'client.wholesale.purchase',
      'client.orders.create', 'client.orders.read', 'client.orders.refund', 'client.pos.manage', 'client.pos.checkout'
    ]
    when 'provider_manager' then array[
      'provider.relationships.manage', 'provider.staff.manage', 'provider.facilities.manage',
      'provider.billing.manage', 'fulfillment.read', 'fulfillment.work', 'fulfillment.ship'
    ]
    when 'warehouse_staff' then array['fulfillment.read', 'fulfillment.work', 'fulfillment.ship']
    when 'client_owner' then array[
      'client.staff.manage', 'client.owners.manage', 'client.settings.manage', 'client.catalog.manage',
      'client.pricing.manage', 'client.stock.adjust', 'client.wholesale.purchase',
      'client.orders.create', 'client.orders.read', 'client.orders.refund', 'client.pos.manage', 'fulfillment.read'
    ]
    when 'client_manager' then array[
      'client.staff.manage', 'client.settings.manage', 'client.catalog.manage', 'client.pricing.manage',
      'client.stock.adjust', 'client.wholesale.purchase', 'client.orders.create',
      'client.orders.read', 'client.orders.refund', 'client.pos.manage', 'fulfillment.read'
    ]
    when 'salesperson' then array[
      'client.customers.read_assigned', 'client.sales.create', 'client.sales.read_own', 'client.stock.read_assigned'
    ]
    when 'pos_employee' then array['client.pos.checkout', 'client.orders.lookup']
    when 'viewer' then array['fulfillment.read']
    else array[]::text[]
  end
$$;
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql


create or replace function app_private.fulfillment_source_matches_order(p_order uuid,p_location uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select not exists(
  select 1 from public.order_inventory_reservations reservation
  where reservation.order_id=p_order and reservation.status in('reserved','allocated') and not exists(
   select 1 from public.fulfillment_stock_balances balance where balance.location_id=p_location
    and balance.batch_id=reservation.batch_id and balance.quantity_on_hand>=reservation.quantity))
 and exists(select 1 from public.order_inventory_reservations reservation where reservation.order_id=p_order and reservation.status in('reserved','allocated'))
$$;
-- source: supabase/migrations/20260720180000_fulfillment_usage_ledger_foundation.sql


create or replace function app_private.fulfillment_usage_evidence_is_allowed(payload jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  with recursive evidence_nodes(key, value) as (
    select null::text, payload
    union all
    select child.key, child.value
    from evidence_nodes parent
    cross join lateral pg_catalog.jsonb_each(
      case
        when pg_catalog.jsonb_typeof(parent.value) = 'object' then parent.value
        else '{}'::jsonb
      end
    ) child
  )
  select pg_catalog.jsonb_typeof(payload) = 'object'
    and pg_catalog.octet_length(payload::text) <= 32768
    and not exists (
      select 1
      from pg_catalog.jsonb_object_keys(
        case when pg_catalog.jsonb_typeof(payload) = 'object' then payload else '{}'::jsonb end
      ) as evidence_key(key)
      where evidence_key.key <> all (array[
        'amount',
        'currency',
        'document_id',
        'document_sha256',
        'document_type',
        'attestation_version',
        'lot_id',
        'material_sku',
        'measurement_end',
        'measurement_start',
        'notes',
        'order_number',
        'provider',
        'provider_account_owner',
        'provider_reconciliation_id',
        'shipment_id',
        'source_snapshot',
        'source_url',
        'transaction_id'
      ]::text[])
    )
    and not exists (
      select 1
      from evidence_nodes node
      where (
        node.key is not null
        and pg_catalog.lower(node.key) ~ '(address|card|credential|customer|email|password|phone|raw_response|secret|token)'
      )
      or (
        pg_catalog.jsonb_typeof(node.value) = 'array'
      )
      or (
        pg_catalog.jsonb_typeof(node.value) = 'string'
        and pg_catalog.length(node.value #>> '{}') > 2048
      )
      or (
        pg_catalog.jsonb_typeof(node.value) = 'string'
        and (node.value #>> '{}') ~* '([[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}|bearer[[:space:]]+|sk_(live|test)_|rk_(live|test)_|api[_-]?key|access[_-]?token|password|secret)'
      )
    )
    and (
      not payload ? 'source_snapshot'
      or pg_catalog.jsonb_typeof(payload->'source_snapshot') = 'object'
    )
    and (
      not payload ? 'notes'
      or (
        pg_catalog.jsonb_typeof(payload->'notes') = 'string'
        and pg_catalog.length(payload->>'notes') <= 1000
      )
    )
    and (
      not payload ? 'source_url'
      or (
        pg_catalog.jsonb_typeof(payload->'source_url') = 'string'
        and pg_catalog.length(payload->>'source_url') between 9 and 2048
        and payload->>'source_url' ~ '^https://[^[:space:]@?#]+$'
      )
    );
$$;
-- source: supabase/migrations/20260816145427_order_payment_ledger.sql


create or replace function app_private.guard_shipment_tracking_email_hold()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  order_on_hold boolean;
  payment_review_stage text := pg_catalog.current_setting(
    'app_private.payment_review_tracking_stage',
    true
  );
begin
  if new.event_type not in (
    'shipment_update',
    'battleborn_shipment_tracking_internal'
  ) then
    return new;
  end if;

  if new.order_id is null then
    raise exception 'shipment tracking notification requires an order'
      using errcode = '22023';
  end if;

  select order_row.compliance_hold
  into order_on_hold
  from public.orders order_row
  where order_row.id = new.order_id
    and order_row.tenant_id = new.tenant_id
    and order_row.deleted_at is null
  for update;

  if not found then
    raise exception 'order was not found' using errcode = 'P0002';
  end if;
  if order_on_hold then
    if payment_review_stage = new.tenant_id::text || ':' || new.order_id::text
      and exists (
        select 1
        from public.order_payment_review_holds review_hold
        where review_hold.tenant_id = new.tenant_id
          and review_hold.order_id = new.order_id
          and review_hold.status = 'open'
          and review_hold.resolved_at is null
      )
    then
      return new;
    end if;
    raise exception 'shipment tracking notification blocked by payment review hold'
      using errcode = '55000';
  end if;

  return new;
end;
$$;
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create or replace function app_private.is_direct_tenant_owner(p_actor uuid, p_tenant uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists(
    select 1 from public.tenant_members member
    join public.tenants tenant on tenant.id = member.tenant_id
    where member.user_id = p_actor and member.tenant_id = p_tenant
      and member.status = 'active' and member.access_origin = 'tenant' and member.role = 'owner'
      and tenant.status = 'active' and tenant.deleted_at is null
  )
$$;
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create or replace function app_private.is_fulfillment_platform_admin(p_actor uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists(
    select 1 from public.platform_members member
    where member.user_id = p_actor and member.status = 'active' and member.role in ('owner', 'admin')
  )
$$;
-- source: supabase/migrations/20260807160511_enforce_fulfillment_billing_timezone_names_forward.sql
-- Billing periods and invoice numbers depend on PostgreSQL resolving this
-- value consistently. Keep the validator private and exact: callers must
-- store a name exposed by pg_timezone_names, not a silently trimmed/coerced
-- value. That catalog deliberately includes IANA links and PostgreSQL legacy
-- names such as US/Central and EST, but not tokens available only through
-- pg_timezone_abbrevs.
create or replace function app_private.is_valid_timezone_name(candidate_timezone text)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select candidate_timezone is not null
    and pg_catalog.length(candidate_timezone) between 1 and 100
    and candidate_timezone = pg_catalog.btrim(candidate_timezone)
    and exists (
      select 1
      from pg_catalog.pg_timezone_names timezone_definition
      where timezone_definition.name = candidate_timezone
    );
$$;
-- source: supabase/migrations/20260720000001_revoke_oauth_payment_provider.sql


-- Default selection, OAuth commits, and revocations must all acquire the same
-- tenant-wide default lock first. Keep the prior v2 lock second during the
-- DB-first rollout, followed by the legacy provider locks in their established
-- order, so old and new callback paths cannot form a lock-order cycle.
create or replace function app_private.lock_payment_oauth_v2(
  target_tenant_id uuid
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if target_tenant_id is null then
    raise exception using
      errcode = '22023',
      message = 'payment OAuth tenant is required';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      target_tenant_id::text || ':default-payment-provider',
      0
    )
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'payment-oauth-v2:tenant-default:' || target_tenant_id::text,
      0
    )
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(target_tenant_id::text || ':stripe_connect', 0)
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(target_tenant_id::text || ':square', 0)
  );

  perform provider.id
  from public.payment_providers provider
  where provider.tenant_id = target_tenant_id
    and provider.deleted_at is null
  order by provider.id
  for update;
end;
$$;
-- source: supabase/migrations/20260726175417_merch_partner_membership_and_program_access.sql


create or replace function app_private.normalize_merch_partner_identity(value text)
returns text
language sql
immutable
strict
set search_path = ''
as $$
  select pg_catalog.lower(
    pg_catalog.regexp_replace(pg_catalog.btrim(value), '[^[:alnum:]]+', '', 'g')
  );
$$;
-- source: supabase/migrations/20260818012121_sendillo_strada_vitality_sms_pilot.sql


create or replace function app_private.normalize_sms_phone(target_phone text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  digits text;
begin
  if target_phone is null or btrim(target_phone) = '' then
    return null;
  end if;

  digits := regexp_replace(target_phone, '[^0-9]', '', 'g');

  if length(digits) = 10 then
    return '+1' || digits;
  end if;

  if length(digits) = 11 and left(digits, 1) = '1' then
    return '+' || digits;
  end if;

  if target_phone ~ '^\+[1-9][0-9]{7,14}$' then
    return target_phone;
  end if;

  return null;
end;
$$;
-- source: supabase/migrations/20260915170000_fulfillment_pos_seller_ordering.sql


create or replace function app_private.pos_tier_line_total(
  p_individual_cents integer,
  p_kit_cents integer,
  p_quantity integer
)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case
    when p_individual_cents > 0 and p_kit_cents > 0 and p_quantity > 0
      then (p_quantity / 10) * p_kit_cents + (p_quantity % 10) * p_individual_cents
    else null
  end
$$;
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql


create or replace function app_private.reject_fulfillment_immutable_change()
returns trigger language plpgsql security definer set search_path=''
as $$ begin raise exception 'fulfillment_immutable_record' using errcode='42501'; end $$;
-- source: supabase/migrations/20260720180000_fulfillment_usage_ledger_foundation.sql


create or replace function app_private.reject_fulfillment_reconciliation_proof_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'payment_transaction_reconciliation_proofs_are_immutable' using errcode = '55000';
end;
$$;
-- source: supabase/migrations/20260816145427_order_payment_ledger.sql


create or replace function app_private.reject_order_payment_record_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'order payment records are append-only' using errcode = '55000';
end;
$$;
-- source: supabase/migrations/20260915122853_fulfillment_locations_and_sku_mappings.sql


create or replace function app_private.require_active_fulfillment_relationship(
  p_relationship uuid, p_provider uuid, p_client uuid, p_service text default null
)
returns public.fulfillment_client_relationships
language plpgsql stable security definer set search_path = ''
as $$
declare relationship public.fulfillment_client_relationships;
begin
  select relation.* into relationship
  from public.fulfillment_client_relationships relation
  join public.fulfillment_provider_accounts provider
    on provider.id = relation.provider_id and provider.status = 'active'
  join public.tenants provider_tenant
    on provider_tenant.id = provider.operator_tenant_id and provider_tenant.status = 'active' and provider_tenant.deleted_at is null
  join public.tenants client_tenant
    on client_tenant.id = relation.client_tenant_id and client_tenant.status = 'active' and client_tenant.deleted_at is null
  where relation.id = p_relationship and relation.provider_id = p_provider
    and relation.client_tenant_id = p_client and relation.status = 'active'
    and (p_service is null or exists (
      select 1 from public.fulfillment_client_services service
      where service.relationship_id = relation.id and service.service_key = p_service and service.status = 'enabled'
    ));
  if not found then raise exception 'fulfillment_relationship_required' using errcode = '42501'; end if;
  return relationship;
end
$$;
-- source: supabase/migrations/20260914150000_bulk_buyer_accounts.sql


create or replace function app_private.require_bulk_seller(p_tenant uuid)
returns void language plpgsql security definer set search_path='' as $$ begin
  if auth.role()<>'authenticated' or not exists(select 1 from public.tenant_members m
    join public.tenants t on t.id=m.tenant_id where m.tenant_id=p_tenant and m.user_id=auth.uid()
      and m.status='active' and m.access_origin='tenant' and m.role in ('owner','admin') and t.status='active' and t.deleted_at is null) then
    raise exception 'bulk_seller_access_denied' using errcode='42501';
  end if;
end $$;
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create or replace function app_private.require_fulfillment_actor()
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare actor uuid := auth.uid();
begin
  if actor is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'fulfillment_access_denied' using errcode = '42501';
  end if;
  return actor;
end
$$;
-- source: supabase/migrations/20260914150000_bulk_buyer_accounts.sql

create or replace function app_private.valid_bulk_price_tiers(tiers jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare t jsonb; seen integer[]:='{}'; q integer; price integer; begin
  if jsonb_typeof(tiers) is distinct from 'array' or jsonb_array_length(tiers)>20 then return false; end if;
  for t in select value from jsonb_array_elements(tiers) loop
    if jsonb_typeof(t->'minimum_quantity') is distinct from 'number' or jsonb_typeof(t->'unit_price_cents') is distinct from 'number'
      or (t->>'minimum_quantity') !~ '^[0-9]+$' or (t->>'unit_price_cents') !~ '^[0-9]+$' then return false; end if;
    q:=(t->>'minimum_quantity')::integer; price:=(t->>'unit_price_cents')::integer;
    if q not between 1 and 100000 or price not between 1 and 100000000 or q=any(seen) then return false; end if;
    seen:=array_append(seen,q);
  end loop;
  return true;
exception when others then return false;
end $$;
-- source: supabase/migrations/20260827170000_harden_customer_profile_first.sql


create or replace function app_private.validate_customer_profile_source_url(
  candidate_url text
)
returns text
language plpgsql
immutable
set search_path = ''
as $function$
declare
  normalized_url text := nullif(candidate_url, '');
  remainder text;
  authority text;
  host_part text;
  port_part text;
  authority_suffix text;
  close_bracket integer;
  colon_count integer;
  host_label text;
  parsed_address pg_catalog.inet;
begin
  if normalized_url is null then
    return null;
  end if;

  if pg_catalog.char_length(normalized_url) > 2000
    or normalized_url <> pg_catalog.btrim(normalized_url)
    or normalized_url !~ '^[!-~]+$'
    or normalized_url !~ '^https://'
    or normalized_url ~ '[@?#\\]'
    or normalized_url ~* '%(25)*(40|3f|23|5c|0[0-9a-f]|1[0-9a-f]|20|7f)'
    or pg_catalog.strpos(
      pg_catalog.regexp_replace(normalized_url, '%[0-9A-Fa-f]{2}', '', 'g'),
      '%'
    ) > 0
  then
    raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
  end if;

  remainder := pg_catalog.substr(normalized_url, 9);
  authority := pg_catalog.split_part(remainder, '/', 1);
  if authority = '' then
    raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
  end if;

  if pg_catalog.left(authority, 1) = '[' then
    close_bracket := pg_catalog.strpos(authority, ']');
    if close_bracket <= 2 then
      raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
    end if;
    host_part := pg_catalog.substr(authority, 2, close_bracket - 2);
    authority_suffix := pg_catalog.substr(authority, close_bracket + 1);
    if authority_suffix <> '' then
      if authority_suffix !~ '^:[0-9]{1,5}$' then
        raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
      end if;
      port_part := pg_catalog.substr(authority_suffix, 2);
    end if;
    begin
      parsed_address := host_part::pg_catalog.inet;
      if pg_catalog.family(parsed_address) <> 6
        or pg_catalog.masklen(parsed_address) <> 128 then
        raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
      end if;
    exception
      when invalid_text_representation then
        raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
    end;
  else
    colon_count := pg_catalog.char_length(authority)
      - pg_catalog.char_length(pg_catalog.replace(authority, ':', ''));
    if colon_count > 1 then
      raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
    elsif colon_count = 1 then
      host_part := pg_catalog.split_part(authority, ':', 1);
      port_part := pg_catalog.split_part(authority, ':', 2);
      if port_part !~ '^[0-9]{1,5}$' then
        raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
      end if;
    else
      host_part := authority;
    end if;

    if host_part = '' or pg_catalog.char_length(host_part) > 253 then
      raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
    end if;

    if host_part ~ '^[0-9.]+$' then
      begin
        parsed_address := host_part::pg_catalog.inet;
        if pg_catalog.family(parsed_address) <> 4
          or pg_catalog.masklen(parsed_address) <> 32 then
          raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
        end if;
      exception
        when invalid_text_representation then
          raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
      end;
    else
      foreach host_label in array pg_catalog.string_to_array(host_part, '.')
      loop
        if pg_catalog.char_length(host_label) not between 1 and 63
          or host_label !~ '^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$'
        then
          raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
        end if;
      end loop;
    end if;
  end if;

  if port_part is not null
    and (port_part::integer < 1 or port_part::integer > 65535)
  then
    raise exception 'customer_profile_source_url_invalid' using errcode = '22023';
  end if;

  return normalized_url;
end;
$function$;
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql


create or replace function app_private.validate_fulfillment_stock_location(
 p_owner uuid,p_custodian uuid,p_location uuid
) returns void language plpgsql stable security definer set search_path=''
as $$
declare location public.fulfillment_locations; provider_tenant uuid; relationship_id uuid;
begin
 select * into location from public.fulfillment_locations where id=p_location and status='active';
 if not found then raise exception 'fulfillment_location_unavailable' using errcode='23514'; end if;
 if location.client_tenant_id is not null then
   if p_custodian is not null or location.client_tenant_id<>p_owner then
     raise exception 'fulfillment_stock_scope_invalid' using errcode='23514'; end if;
 else
   if p_custodian is distinct from location.provider_id then raise exception 'fulfillment_stock_scope_invalid' using errcode='23514'; end if;
   select operator_tenant_id into provider_tenant from public.fulfillment_provider_accounts where id=p_custodian and status='active';
   if provider_tenant is null then raise exception 'fulfillment_provider_unavailable' using errcode='23514'; end if;
   if p_owner<>provider_tenant then
     select relation.id into relationship_id from public.fulfillment_client_relationships relation
     join public.fulfillment_client_services service on service.relationship_id=relation.id
     where relation.provider_id=p_custodian and relation.client_tenant_id=p_owner and relation.status='active'
       and service.service_key='fulfillment' and service.status='enabled';
     if relationship_id is null then raise exception 'fulfillment_relationship_required' using errcode='42501'; end if;
   end if;
 end if;
end $$;
-- source: supabase/migrations/20260915153000_fulfillment_payment_hardware.sql


create or replace function public.attach_pos_hardware_checkout(p_attempt uuid,p_checkout_id text,p_evidence jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$declare attempt public.pos_hardware_payment_attempts;begin if auth.role()<>'service_role' then raise exception 'service_role_required' using errcode='42501';end if;select * into attempt from public.pos_hardware_payment_attempts where id=p_attempt for update;
 if attempt.id is null or attempt.status<>'creating' or nullif(btrim(p_checkout_id),'') is null or jsonb_typeof(p_evidence)<>'object' then raise exception 'pos_hardware_checkout_invalid' using errcode='23514';end if;
 update public.pos_hardware_payment_attempts set provider_checkout_id=btrim(p_checkout_id),status='pending',version=version+1,updated_at=now() where id=attempt.id returning * into attempt;
 update public.payment_transactions set external_id=attempt.provider_checkout_id,provider_response_summary=p_evidence,updated_at=now() where id=attempt.payment_transaction_id;
 return jsonb_build_object('attempt_id',attempt.id,'status',attempt.status,'version',attempt.version);end$$;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql


create or replace function public.attach_pos_payment_link(p_attempt uuid,p_external_id text,p_checkout_url text,p_token_sha256 text)
returns jsonb language plpgsql security definer set search_path=''
as $$declare attempt public.pos_payment_attempts;begin
 if auth.role()<>'service_role' then raise exception 'service_role_required' using errcode='42501';end if;select * into attempt from public.pos_payment_attempts where id=p_attempt for update;
 if attempt.id is null or attempt.status<>'creating' or attempt.expires_at<=now() or nullif(btrim(p_external_id),'') is null or p_checkout_url!~'^https://' or p_token_sha256!~'^[0-9a-f]{64}$' then raise exception 'pos_payment_link_invalid' using errcode='23514';end if;
 update public.pos_payment_attempts set status='pending',provider_external_id=btrim(p_external_id),version=version+1,updated_at=now() where id=attempt.id returning * into attempt;
 update public.payment_transactions set external_id=attempt.provider_external_id,raw_response=raw_response||jsonb_build_object('redirect_url',p_checkout_url),updated_at=now() where id=attempt.payment_transaction_id;
 insert into public.pos_payment_links(attempt_id,token_sha256,checkout_url,expires_at) values(attempt.id,p_token_sha256,p_checkout_url,attempt.expires_at);
 return jsonb_build_object('attempt_id',attempt.id,'status',attempt.status,'version',attempt.version,'expires_at',attempt.expires_at);end$$;
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql


create or replace function public.complete_fulfillment_provider_export(p_export uuid,p_status text,p_artifact_key text,p_manifest jsonb,p_expires_at timestamptz) returns jsonb language plpgsql security definer set search_path=''
as $$declare row public.fulfillment_provider_export_requests;begin if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' or p_status not in('ready','failed') or jsonb_typeof(p_manifest)<>'object' or (p_status='ready' and (nullif(btrim(p_artifact_key),'') is null or p_expires_at<=now())) then raise exception 'fulfillment_provider_export_evidence_invalid' using errcode='42501';end if;update public.fulfillment_provider_export_requests set status=p_status,artifact_key=case when p_status='ready' then p_artifact_key end,manifest=p_manifest,expires_at=case when p_status='ready' then p_expires_at end,completed_at=now() where id=p_export and status in('queued','processing') returning * into row;if row.id is null then raise exception 'fulfillment_provider_export_changed' using errcode='40001';end if;return jsonb_build_object('export_id',row.id,'status',row.status);end$$;
-- source: supabase/migrations/20260915115828_fulfillment_access_management.sql


create or replace function public.is_fulfillment_invitation_email_eligible(p_email_event uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.fulfillment_staff_invitations invitation
    join public.email_events email_event on email_event.id = invitation.email_event_id
    left join public.fulfillment_provider_accounts provider on provider.id = invitation.provider_id
    left join public.tenants provider_tenant on provider_tenant.id = provider.operator_tenant_id
    left join public.tenants client_tenant on client_tenant.id = invitation.client_tenant_id
    where email_event.id = p_email_event
      and email_event.event_type = 'fulfillment_staff_invitation'
      and invitation.status = 'pending'
      and invitation.expires_at > now()
      and coalesce(provider.status = 'active', true)
      and coalesce(provider_tenant.status = 'active' and provider_tenant.deleted_at is null, true)
      and coalesce(client_tenant.status = 'active' and client_tenant.deleted_at is null, true)
  )
$$;
-- source: supabase/migrations/20260816145427_order_payment_ledger.sql


-- Serialize provider webhook state with dashboard and fulfillment mutations on
-- the order row before taking the payment-transaction row lock. The initial
-- lookup resolves the order reference only; all evidence is revalidated after
-- both authoritative rows are locked.
create or replace function public.process_payment_webhook(
  target_provider_type text,
  target_external_id text,
  target_event_id text,
  target_event_type text,
  target_status text,
  target_raw_response jsonb,
  target_tenant_id uuid default null,
  target_order_id uuid default null,
  target_transaction_id uuid default null,
  target_provider_id uuid default null,
  target_provider_account_id text default null,
  target_amount_cents integer default null,
  target_currency text default null
)
returns table (updated boolean, reason text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  payment_row public.payment_transactions%rowtype;
  locked_order public.orders%rowtype;
  reference_transaction_id uuid;
  reference_tenant_id uuid;
  reference_order_id uuid;
  webhook_id uuid;
  next_order_status text;
  next_payment_status text;
  affected_rows integer;
  stored_provider_account_id text;
  late_expired_payment boolean := false;
  late_cancelled_payment boolean := false;
  late_payment_review boolean := false;
  late_payment_disposition_exists boolean := false;
begin
  if target_provider_type in ('stripe_connect', 'stripe_direct')
    and target_event_type = 'checkout.session.expired'
    and target_status = 'failed'
  then
    target_status := 'expired';
  end if;

  if target_external_id is null or pg_catalog.btrim(target_external_id) = '' then
    raise exception 'payment webhook external id is required';
  end if;
  if target_event_id is null or pg_catalog.btrim(target_event_id) = '' then
    raise exception 'payment webhook event id is required';
  end if;
  if target_status not in (
    'pending', 'authorized', 'paid', 'expired', 'failed', 'refunded', 'voided'
  ) then
    raise exception 'unsupported payment webhook status: %', target_status;
  end if;

  select transaction.id, transaction.tenant_id, transaction.order_id
  into reference_transaction_id, reference_tenant_id, reference_order_id
  from public.payment_transactions transaction
  where transaction.provider_type = target_provider_type
    and (
      transaction.external_id = target_external_id
      or (
        target_transaction_id is not null
        and transaction.id = target_transaction_id
        and transaction.external_id is null
      )
    )
    and (target_transaction_id is null or transaction.id = target_transaction_id);

  if not found then
    raise exception 'payment transaction not found for provider % and external id %',
      target_provider_type, target_external_id;
  end if;

  select order_row.*
  into locked_order
  from public.orders order_row
  where order_row.tenant_id = reference_tenant_id
    and order_row.id = reference_order_id
  for update;

  if not found then
    raise exception 'payment webhook order update affected 0 rows';
  end if;

  select transaction.*
  into payment_row
  from public.payment_transactions transaction
  where transaction.id = reference_transaction_id
  for update;

  if not found
    or payment_row.tenant_id <> reference_tenant_id
    or payment_row.order_id <> reference_order_id
    or payment_row.provider_type <> target_provider_type
    or (target_transaction_id is not null and payment_row.id <> target_transaction_id)
    or not (
      payment_row.external_id = target_external_id
      or (
        target_transaction_id is not null
        and payment_row.id = target_transaction_id
        and payment_row.external_id is null
      )
    )
  then
    raise exception 'payment transaction changed while webhook was waiting for its order';
  end if;

  if target_tenant_id is not null and payment_row.tenant_id <> target_tenant_id then
    raise exception 'payment webhook tenant mismatch';
  end if;
  if target_order_id is not null and payment_row.order_id <> target_order_id then
    raise exception 'payment webhook order mismatch';
  end if;
  if target_provider_id is not null
    and payment_row.provider_id is distinct from target_provider_id
  then
    raise exception 'payment webhook provider mismatch';
  end if;
  if target_amount_cents is not null
    and payment_row.amount_cents <> target_amount_cents
  then
    raise exception 'payment webhook amount mismatch';
  end if;
  if target_currency is not null
    and pg_catalog.lower(payment_row.currency) <> pg_catalog.lower(target_currency)
  then
    raise exception 'payment webhook currency mismatch';
  end if;

  if target_provider_account_id is not null then
    select provider.external_account_id
    into stored_provider_account_id
    from public.payment_providers provider
    where provider.id = payment_row.provider_id
      and provider.tenant_id = payment_row.tenant_id
      and provider.deleted_at is null;
    if stored_provider_account_id is distinct from target_provider_account_id then
      raise exception 'payment webhook connected account mismatch';
    end if;
  end if;

  insert into public.webhook_events (
    tenant_id, provider, event_type, external_id, status, attempts
  ) values (
    payment_row.tenant_id, target_provider_type, target_event_type,
    target_event_id, 'received', 1
  )
  on conflict (provider, external_id) where external_id is not null do nothing
  returning id into webhook_id;

  if webhook_id is null then
    if target_status = 'paid'
      and exists (
        select 1
        from public.order_payment_review_holds review_hold
        where review_hold.tenant_id = payment_row.tenant_id
          and review_hold.hold_reason = 'late_provider_payment'
          and review_hold.source_payment_transaction_id = payment_row.id
      )
    then
      return query select false, 'synced-review-required'::text;
    else
      return query select false, 'already-processed'::text;
    end if;
    return;
  end if;

  if payment_row.status = 'refunded'
    or (
      payment_row.status = 'paid'
      and target_status in ('pending', 'authorized', 'expired', 'failed', 'voided')
    )
    or (payment_row.status = 'authorized' and target_status = 'pending')
    or (payment_row.status in ('failed', 'voided') and target_status = 'expired')
    or (
      payment_row.status in ('expired', 'failed', 'voided')
      and target_status in ('pending', 'authorized')
    )
  then
    update public.webhook_events
    set
      status = 'ignored',
      processed_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
    where id = webhook_id;
    return query select false, 'stale-transition-ignored'::text;
    return;
  end if;

  late_expired_payment := target_status = 'paid' and payment_row.status = 'expired';
  late_cancelled_payment := target_status = 'paid'
    and (
      locked_order.status = 'cancelled'
      or locked_order.deleted_at is not null
    );
  late_payment_review := late_expired_payment or late_cancelled_payment;
  if late_payment_review then
    select exists (
      select 1
      from public.order_payment_review_holds review_hold
      where review_hold.tenant_id = payment_row.tenant_id
        and review_hold.hold_reason = 'late_provider_payment'
        and review_hold.source_payment_transaction_id = payment_row.id
    ) into late_payment_disposition_exists;
  end if;
  next_payment_status := case
    when target_status = 'voided' then 'failed'
    else target_status
  end;

  if late_payment_review and not late_payment_disposition_exists then
    insert into public.order_payment_review_holds (
      tenant_id,
      order_id,
      hold_reason,
      source_payment_transaction_id,
      source_webhook_event_id,
      owns_order_hold,
      opened_by_label
    )
    select
      payment_row.tenant_id,
      payment_row.order_id,
      'late_provider_payment',
      payment_row.id,
      webhook_id,
      not locked_order.compliance_hold
        or exists (
          select 1
          from public.order_payment_review_holds existing_hold
          where existing_hold.tenant_id = payment_row.tenant_id
            and existing_hold.order_id = payment_row.order_id
            and existing_hold.status = 'open'
            and existing_hold.resolved_at is null
            and existing_hold.owns_order_hold
        ),
      'Payment webhook'
    ;
  end if;

  update public.orders
  set
    status = case
      when late_cancelled_payment then status
      when target_status = 'paid'
        and status in ('pending', 'awaiting_payment') then 'paid'
      when target_status = 'paid'
        and status = 'cancelled'
        and payment_row.status = 'expired' then 'paid'
      when target_status = 'expired'
        and status in ('pending', 'awaiting_payment') then 'cancelled'
      when target_status = 'refunded'
        and status in ('pending', 'awaiting_payment', 'paid') then 'refunded'
      else status
    end,
    payment_status = next_payment_status,
    compliance_hold = case
      when late_payment_review and not late_payment_disposition_exists then true
      else compliance_hold
    end,
    updated_at = pg_catalog.now()
  where tenant_id = payment_row.tenant_id
    and id = payment_row.order_id
  returning status into next_order_status;

  get diagnostics affected_rows = row_count;
  if affected_rows <> 1 then
    raise exception 'payment webhook order update affected % rows', affected_rows;
  end if;

  if payment_row.status <> target_status then
    insert into public.order_status_events (
      tenant_id, order_id, status, note, actor_label
    ) values (
      payment_row.tenant_id,
      payment_row.order_id,
      case
        when target_status = 'expired' then 'checkout_expired'
        else next_order_status
      end,
      case
        when target_status = 'expired'
          then 'Stripe Checkout expired before payment was submitted.'
        else 'Payment ' || pg_catalog.replace(target_status, '_', ' ')
          || ' via ' || pg_catalog.replace(target_provider_type, '_', ' ') || '.'
      end,
      'Payment webhook'
    );
  end if;

  update public.payment_transactions
  set
    external_id = coalesce(external_id, target_external_id),
    status = target_status,
    raw_response = coalesce(target_raw_response, '{}'::jsonb) ||
      case when late_payment_review then pg_catalog.jsonb_build_object(
        'expired_order_recovery_requires_review', late_expired_payment,
        'cancelled_order_payment_requires_review', late_cancelled_payment
      ) else '{}'::jsonb end,
    updated_at = pg_catalog.now()
  where id = payment_row.id;

  get diagnostics affected_rows = row_count;
  if affected_rows <> 1 then
    raise exception 'payment webhook transaction update affected % rows', affected_rows;
  end if;

  update public.webhook_events
  set
    status = 'processed',
    processed_at = pg_catalog.now(),
    updated_at = pg_catalog.now()
  where id = webhook_id;

  return query select
    case when late_payment_review and not late_payment_disposition_exists then true
      else payment_row.status <> target_status
    end,
    case
      when late_payment_review then 'synced-review-required'
      when payment_row.status = target_status then 'already-synced'
      else 'synced'
    end;
end;
$$;
-- source: supabase/migrations/20260905100000_financial_reconciliation.sql


create or replace function public.process_stripe_financial_event(
 target_tenant_id uuid, target_provider_id uuid, target_provider_type text,
 target_provider_account_id text, target_payment_transaction_id uuid,
 target_order_id uuid, target_external_id text, target_charge_id text,
 target_payment_intent_id text, target_amount_cents integer, target_currency text,
 target_refunded_amount_cents integer, target_dispute_id text, target_dispute_status text,
 target_event_id text, target_event_type text, target_event_created_at timestamptz,
 target_verified_payload_sha256 text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 tx public.payment_transactions%rowtype;
 ord public.orders%rowtype;
 event_row public.stripe_financial_events%rowtype;
 next_refund integer;
 next_dispute text;
 hold_reason_value text;
 owns_hold boolean;
 financial_changed boolean;
begin
 if auth.role() is distinct from 'service_role' then
   raise exception 'financial_reconciliation_service_role_required' using errcode='42501';
 end if;
 if target_provider_type is null or target_provider_type not in ('stripe_connect','stripe_direct')
  or nullif(target_provider_account_id,'') is null or nullif(target_charge_id,'') is null
  or nullif(target_payment_intent_id,'') is null or nullif(target_event_id,'') is null
  or target_event_created_at is null or target_refunded_amount_cents is null
  or target_refunded_amount_cents < 0 or target_amount_cents is null
  or target_refunded_amount_cents > target_amount_cents
  or target_verified_payload_sha256 is null or target_verified_payload_sha256 !~ '^[a-f0-9]{64}$'
  or (target_dispute_id is null) <> (target_dispute_status is null)
  or (target_dispute_status is not null and target_dispute_status not in
     ('warning_needs_response','warning_under_review','warning_closed','needs_response','under_review','won','lost','withdrawn'))
 then raise exception 'financial_reconciliation_invalid_evidence' using errcode='22023'; end if;
 select * into ord from public.orders where id=target_order_id and tenant_id=target_tenant_id for update;
 if not found then raise exception 'financial_reconciliation_order_mismatch' using errcode='23514'; end if;
 select * into tx from public.payment_transactions where id=target_payment_transaction_id for update;
 if not found or tx.tenant_id is distinct from target_tenant_id or tx.order_id is distinct from target_order_id
  or tx.provider_id is distinct from target_provider_id or tx.provider_type is distinct from target_provider_type
  or tx.external_id is distinct from target_external_id or tx.amount_cents is distinct from target_amount_cents
  or lower(tx.currency) is distinct from lower(target_currency)
  or (tx.stripe_charge_id is not null and tx.stripe_charge_id <> target_charge_id)
  or (tx.stripe_payment_intent_id is not null and tx.stripe_payment_intent_id <> target_payment_intent_id)
  or (tx.external_id like 'pi_%' and tx.external_id <> target_payment_intent_id)
  or not exists (select 1 from public.payment_providers p where p.id=tx.provider_id and p.tenant_id=tx.tenant_id
    and p.provider_type=target_provider_type and p.external_account_id=target_provider_account_id)
 then raise exception 'financial_reconciliation_payment_mismatch' using errcode='23514'; end if;
 select * into event_row from public.stripe_financial_events
 where provider_account_id=target_provider_account_id and event_id=target_event_id;
 if found then
   if event_row.payment_transaction_id <> tx.id or event_row.verified_payload_sha256 <> target_verified_payload_sha256 then
     raise exception 'financial_reconciliation_event_mismatch' using errcode='23514';
   end if;
   return jsonb_build_object('updated',false,'reason','already-processed');
 end if;
 insert into public.stripe_financial_events(tenant_id,order_id,payment_transaction_id,provider_id,provider_account_id,
 event_id,event_type,event_created_at,verified_payload_sha256,refunded_amount_cents,dispute_id,dispute_status)
 values(tx.tenant_id,tx.order_id,tx.id,tx.provider_id,target_provider_account_id,target_event_id,target_event_type,
 target_event_created_at,target_verified_payload_sha256,target_refunded_amount_cents,target_dispute_id,target_dispute_status);
 next_refund := greatest(tx.refunded_amount_cents,target_refunded_amount_cents);
 next_dispute := tx.stripe_dispute_status;
 if target_dispute_id is not null then
   if tx.stripe_dispute_id is not null and tx.stripe_dispute_id <> target_dispute_id then
    raise exception 'financial_reconciliation_dispute_mismatch' using errcode='23514';
   end if;
   if tx.stripe_dispute_event_at is null or target_event_created_at > tx.stripe_dispute_event_at
    or (target_event_created_at = tx.stripe_dispute_event_at and target_dispute_status in ('won','lost','withdrawn','warning_closed')) then
    next_dispute := target_dispute_status;
   end if;
 end if;
 financial_changed := next_refund > tx.refunded_amount_cents or next_dispute is distinct from tx.stripe_dispute_status;
 update public.payment_transactions set refunded_amount_cents=next_refund,
 stripe_charge_id=target_charge_id,stripe_payment_intent_id=target_payment_intent_id,
 stripe_dispute_id=coalesce(target_dispute_id,stripe_dispute_id),stripe_dispute_status=next_dispute,
 stripe_dispute_event_at=case when target_dispute_id is not null then greatest(stripe_dispute_event_at,target_event_created_at) else stripe_dispute_event_at end,
 status=case when next_refund=amount_cents and next_refund>0 then 'refunded' else status end,
 updated_at=now() where id=tx.id;
 if next_refund>0 or next_dispute is not null then
  -- Every hold owns only the boolean it introduced; pre-existing compliance remains untouched.
  owns_hold := not ord.compliance_hold or exists(select 1 from public.order_payment_review_holds h
    where h.tenant_id=ord.tenant_id and h.order_id=ord.id and h.status='open' and h.owns_order_hold);
  foreach hold_reason_value in array array[
    case when next_refund=tx.amount_cents and next_refund>0 then 'stripe_full_refund'
         when next_refund>tx.refunded_amount_cents then 'stripe_partial_refund' end,
    case when next_dispute is not null and (next_dispute is distinct from tx.stripe_dispute_status or tx.stripe_dispute_id is null) then 'stripe_dispute' end
  ] loop
   if hold_reason_value is not null then
    insert into public.order_payment_review_holds(tenant_id,order_id,hold_reason,source_payment_transaction_id,owns_order_hold,opened_by_label)
    values(tx.tenant_id,tx.order_id,hold_reason_value,tx.id,owns_hold,'Stripe financial reconciliation') on conflict do nothing;
   end if;
  end loop;
  update public.orders set
    payment_status=case when next_refund=tx.amount_cents and next_refund>0 then 'refunded' else payment_status end,
    compliance_hold=case when financial_changed or next_refund=tx.amount_cents then true else compliance_hold end,
    updated_at=now() where id=ord.id and tenant_id=ord.tenant_id;
 end if;
 return jsonb_build_object('updated',financial_changed,'reason',case when financial_changed then 'synced-review-required' else 'already-synced' end);
end;
$$;
-- source: supabase/migrations/20260711174511_atomic_storefront_checkout_and_paid_fulfillment.sql


create or replace function public.release_order_inventory_reservations(target_order_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  reservation_row public.order_inventory_reservations%rowtype;
  released integer := 0;
begin
  for reservation_row in
    select reservation.*
    from public.order_inventory_reservations reservation
    where reservation.order_id = target_order_id
      and reservation.status = 'reserved'
    order by reservation.id
    for update
  loop
    update public.batches
    set quantity_available = quantity_available + reservation_row.quantity, updated_at = now()
    where id = reservation_row.batch_id
      and tenant_id = reservation_row.tenant_id
      and deleted_at is null;

    update public.order_inventory_reservations
    set status = 'released', updated_at = now()
    where id = reservation_row.id;

    released := released + 1;
  end loop;

  return released;
end;
$$;
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql


create or replace function app_private.assign_fulfillment_user_code()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform app_private.ensure_fulfillment_user_code((to_jsonb(new)->>tg_argv[0])::uuid);
  return new;
end $$;
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create or replace function app_private.can_manage_fulfillment_client_staff(p_actor uuid, p_client uuid, p_role text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select app_private.is_fulfillment_platform_admin(p_actor)
    or app_private.is_direct_tenant_owner(p_actor, p_client)
    or exists(
      select 1 from public.fulfillment_client_members member
      join public.fulfillment_client_entitlements entitlement on entitlement.client_tenant_id = member.client_tenant_id
      where member.user_id = p_actor and member.client_tenant_id = p_client
        and member.status = 'active' and entitlement.status = 'active'
        and (member.role = 'client_owner' or (member.role = 'client_manager' and p_role <> 'client_owner'))
    )
$$;
-- source: supabase/migrations/20260915220000_fulfillment_workspace_settings.sql


create or replace function app_private.has_fulfillment_client_capability(
  p_actor uuid, p_client uuid, p_capability text
)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.fulfillment_client_entitlements entitlement
    join public.tenants tenant on tenant.id = entitlement.client_tenant_id
    left join public.fulfillment_client_members member
      on member.client_tenant_id = entitlement.client_tenant_id
      and member.user_id = p_actor
      and member.status = 'active'
    where entitlement.client_tenant_id = p_client
      and entitlement.status = 'active'
      and tenant.status = 'active'
      and tenant.deleted_at is null
      and (p_capability = any(app_private.fulfillment_role_capabilities(member.role))
        or (app_private.is_fulfillment_platform_admin(p_actor)
          and p_capability = any(app_private.fulfillment_role_capabilities('platform_admin'))))
  )
$$;
-- source: supabase/migrations/20260915220000_fulfillment_workspace_settings.sql


create or replace function app_private.has_fulfillment_provider_capability(
  p_actor uuid, p_provider uuid, p_capability text
)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists(
    select 1
    from public.fulfillment_provider_accounts provider
    left join public.fulfillment_provider_members member
      on member.provider_id = provider.id and member.user_id = p_actor and member.status = 'active'
    join public.tenants tenant
      on tenant.id = provider.operator_tenant_id
      and tenant.status = 'active'
      and tenant.deleted_at is null
    where provider.id = p_provider and provider.status = 'active'
      and (p_capability = any(app_private.fulfillment_role_capabilities(member.role))
        or (app_private.is_fulfillment_platform_admin(p_actor)
          and p_capability = any(app_private.fulfillment_role_capabilities('platform_admin'))))
  )
$$;
-- source: supabase/migrations/20260915115828_fulfillment_access_management.sql


create or replace function app_private.is_fulfillment_client_manager(p_actor uuid, p_client uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select app_private.is_fulfillment_platform_admin(p_actor)
    or app_private.is_direct_tenant_owner(p_actor, p_client)
    or exists(
      select 1
      from public.fulfillment_client_members member
      join public.fulfillment_client_entitlements entitlement
        on entitlement.client_tenant_id = member.client_tenant_id
      join public.tenants tenant on tenant.id = member.client_tenant_id
      where member.client_tenant_id = p_client and member.user_id = p_actor
        and member.status = 'active' and member.role in ('client_owner', 'client_manager')
        and entitlement.status = 'active'
        and tenant.status = 'active' and tenant.deleted_at is null
    )
$$;
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create or replace function app_private.is_fulfillment_provider_manager(p_actor uuid, p_provider uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select app_private.is_fulfillment_platform_admin(p_actor) or exists(
    select 1 from public.fulfillment_provider_members member
    join public.fulfillment_provider_accounts provider on provider.id = member.provider_id
    join public.tenants tenant on tenant.id = provider.operator_tenant_id
    where member.user_id = p_actor and member.provider_id = p_provider
      and member.status = 'active' and member.role = 'provider_manager'
      and provider.status = 'active' and tenant.status = 'active' and tenant.deleted_at is null
  )
$$;
-- source: supabase/migrations/20260827170000_harden_customer_profile_first.sql


create or replace function app_private.normalize_customer_profile_phone(
  candidate_phone text
)
returns text
language sql
immutable
set search_path = ''
as $function$
  select app_private.normalize_sms_phone(
    nullif(pg_catalog.btrim(candidate_phone), '')
  );
$function$;
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create or replace function public.accept_fulfillment_client_relationship(
  p_relationship uuid, p_expected_version integer, p_request uuid
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor(); payload jsonb; replay jsonb;
  relationship public.fulfillment_client_relationships; result jsonb;
begin
  payload := jsonb_build_object('relationship_id', p_relationship, 'expected_version', p_expected_version);
  replay := app_private.begin_fulfillment_access_request(actor, p_request, 'accept_relationship', payload);
  if replay is not null then return replay; end if;
  select * into relationship from public.fulfillment_client_relationships where id = p_relationship for update;
  if not found or not app_private.is_direct_tenant_owner(actor, relationship.client_tenant_id) then
    raise exception 'fulfillment_client_owner_required' using errcode = '42501';
  end if;
  if relationship.status <> 'pending_client_acceptance' or relationship.version is distinct from p_expected_version then
    raise exception 'fulfillment_relationship_changed' using errcode = '40001';
  end if;
  if exists(select 1 from public.fulfillment_client_services
    where relationship_id = relationship.id and service_key = 'fulfillment') then
    insert into public.fulfillment_client_entitlements(client_tenant_id, activated_by)
    values (relationship.client_tenant_id, actor)
    on conflict (client_tenant_id) do update set status = 'active', version = public.fulfillment_client_entitlements.version + 1,
      updated_at = now();
    insert into public.fulfillment_client_members(client_tenant_id, user_id, role, status, created_by)
    values (relationship.client_tenant_id, actor, 'client_owner', 'active', actor)
    on conflict (client_tenant_id, user_id) do update set role = 'client_owner', status = 'active',
      version = public.fulfillment_client_members.version + 1, updated_at = now();
  end if;
  update public.fulfillment_client_relationships set status = 'active', accepted_by = actor,
    accepted_at = now(), version = version + 1, updated_at = now() where id = relationship.id
  returning * into relationship;
  update public.fulfillment_client_services set status = 'enabled', version = version + 1, updated_at = now()
    where relationship_id = relationship.id and status = 'requested';
  insert into public.fulfillment_access_audit(provider_id, client_tenant_id, actor_user_id, action, subject_id)
  values (relationship.provider_id, relationship.client_tenant_id, actor, 'client_relationship_accepted', relationship.id);
  result := jsonb_build_object('relationship_id', relationship.id, 'status', relationship.status, 'version', relationship.version);
  return app_private.finish_fulfillment_access_request(actor, p_request, 'accept_relationship', payload, result);
end
$$;
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create or replace function public.accept_fulfillment_staff_invitation(
  p_invitation uuid, p_expected_version integer, p_request uuid
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor(); payload jsonb; replay jsonb;
  invitation public.fulfillment_staff_invitations; actor_email text; member_id uuid; result jsonb;
begin
  payload := jsonb_build_object('invitation_id', p_invitation, 'expected_version', p_expected_version);
  replay := app_private.begin_fulfillment_access_request(actor, p_request, 'accept_invitation', payload);
  if replay is not null then return replay; end if;
  select lower(email) into actor_email from auth.users where id = actor and email_confirmed_at is not null;
  select * into invitation from public.fulfillment_staff_invitations where id = p_invitation for update;
  if not found or actor_email is null or actor_email <> lower(invitation.invited_email) then
    raise exception 'fulfillment_invitation_denied' using errcode = '42501';
  end if;
  if invitation.status <> 'pending' or invitation.expires_at <= now()
    or invitation.version is distinct from p_expected_version then
    raise exception 'fulfillment_invitation_changed' using errcode = '40001';
  end if;
  if invitation.scope_kind = 'provider' then
    if not exists(select 1 from public.fulfillment_provider_accounts where id = invitation.provider_id and status = 'active') then
      raise exception 'fulfillment_invitation_denied' using errcode = '42501';
    end if;
    insert into public.fulfillment_provider_members(provider_id, user_id, role, status, created_by)
    values (invitation.provider_id, actor, invitation.role, 'active', invitation.invited_by)
    on conflict (provider_id, user_id) do update set role = excluded.role, status = 'active',
      version = public.fulfillment_provider_members.version + 1, updated_at = now()
    returning id into member_id;
  else
    insert into public.fulfillment_client_members(client_tenant_id, user_id, role, status, created_by)
    values (invitation.client_tenant_id, actor, invitation.role, 'active', invitation.invited_by)
    on conflict (client_tenant_id, user_id) do update set role = excluded.role, status = 'active',
      version = public.fulfillment_client_members.version + 1, updated_at = now()
    returning id into member_id;
  end if;
  update public.fulfillment_staff_invitations set status = 'accepted', accepted_by = actor,
    accepted_at = now(), version = version + 1, updated_at = now() where id = invitation.id;
  insert into public.fulfillment_access_audit(provider_id, client_tenant_id, actor_user_id, action, subject_id,
    metadata) values (invitation.provider_id, invitation.client_tenant_id, actor, 'staff_invitation_accepted', member_id,
      jsonb_build_object('scope_kind', invitation.scope_kind, 'role', invitation.role));
  result := jsonb_build_object('membership_id', member_id, 'scope_kind', invitation.scope_kind,
    'role', invitation.role, 'status', 'active');
  return app_private.finish_fulfillment_access_request(actor, p_request, 'accept_invitation', payload, result);
end
$$;
-- source: supabase/migrations/20260915220000_fulfillment_workspace_settings.sql


create or replace function public.list_fulfillment_access_contexts()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor();
begin
  return jsonb_build_object(
    'platform_admin', app_private.is_fulfillment_platform_admin(actor),
    'platform_capabilities', case when app_private.is_fulfillment_platform_admin(actor)
      then to_jsonb(app_private.fulfillment_role_capabilities('platform_admin')) else '[]'::jsonb end,
    'providers', coalesce((select jsonb_agg(to_jsonb(item) order by item.name, item.id) from (
      select provider.id, tenant.id as tenant_id, tenant.name, provider.account_kind, provider.status,
        member.role, member.version as membership_version,
        app_private.fulfillment_role_capabilities(case when app_private.is_fulfillment_platform_admin(actor) then 'platform_admin' else member.role end) as capabilities
      from public.fulfillment_provider_accounts provider
      join public.fulfillment_provider_services provider_service
        on provider_service.provider_id = provider.id
        and provider_service.service_key = 'fulfillment'
        and provider_service.status = 'enabled'
      join public.tenants tenant
        on tenant.id = provider.operator_tenant_id
        and tenant.status = 'active'
        and tenant.deleted_at is null
      left join public.fulfillment_provider_members member
        on member.provider_id = provider.id
        and member.user_id = actor
        and member.status = 'active'
      where provider.status = 'active'
        and (member.id is not null or app_private.is_fulfillment_platform_admin(actor))
    ) item), '[]'::jsonb),
    'clients', coalesce((select jsonb_agg(to_jsonb(item) order by item.name, item.client_tenant_id, item.provider_id) from (
      select relationship.id as relationship_id, relationship.provider_id, relationship.client_tenant_id,
        tenant.name, relationship.status,
        client_member.role,
        client_member.version as membership_version,
        app_private.fulfillment_role_capabilities(case when app_private.is_fulfillment_platform_admin(actor) then 'platform_admin' else coalesce(client_member.role, provider_member.role) end) as capabilities
      from public.fulfillment_client_relationships relationship
      join public.fulfillment_provider_accounts provider
        on provider.id = relationship.provider_id and provider.status = 'active'
      join public.fulfillment_provider_services provider_service
        on provider_service.provider_id = provider.id
        and provider_service.service_key = 'fulfillment'
        and provider_service.status = 'enabled'
      join public.fulfillment_client_services client_service
        on client_service.relationship_id = relationship.id
        and client_service.service_key = 'fulfillment'
        and client_service.status = 'enabled'
      join public.fulfillment_client_entitlements entitlement
        on entitlement.client_tenant_id = relationship.client_tenant_id
        and entitlement.status = 'active'
      join public.tenants tenant
        on tenant.id = relationship.client_tenant_id
        and tenant.status = 'active'
        and tenant.deleted_at is null
      left join public.fulfillment_client_members client_member
        on client_member.client_tenant_id = relationship.client_tenant_id
        and client_member.user_id = actor
        and client_member.status = 'active'
      left join public.fulfillment_provider_members provider_member
        on provider_member.provider_id = relationship.provider_id
        and provider_member.user_id = actor
        and provider_member.status = 'active'
      where relationship.status = 'active'
        and (client_member.id is not null or provider_member.id is not null or app_private.is_fulfillment_platform_admin(actor))
    ) item), '[]'::jsonb)
  );
end
$$;
-- source: supabase/migrations/20260915115828_fulfillment_access_management.sql


create or replace function public.list_fulfillment_admin_overview()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor();
begin
  if not app_private.is_fulfillment_platform_admin(actor) then
    raise exception 'fulfillment_platform_admin_required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'providers', coalesce((select jsonb_agg(to_jsonb(item) order by item.name, item.id) from (
      select provider.id, provider.operator_tenant_id, tenant.name, provider.account_kind,
        provider.status, provider.version,
        coalesce((select jsonb_agg(jsonb_build_object('service_key', service.service_key, 'status', service.status)
          order by service.service_key) from public.fulfillment_provider_services service
          where service.provider_id = provider.id), '[]'::jsonb) services,
        (select count(*)::integer from public.fulfillment_provider_members member
          where member.provider_id = provider.id and member.status = 'active') active_staff,
        (select count(*)::integer from public.fulfillment_client_relationships relationship
          where relationship.provider_id = provider.id and relationship.status = 'active') active_clients
      from public.fulfillment_provider_accounts provider
      join public.tenants tenant on tenant.id = provider.operator_tenant_id and tenant.deleted_at is null
    ) item), '[]'::jsonb),
    'relationships', coalesce((select jsonb_agg(to_jsonb(item) order by item.client_name, item.provider_name, item.id) from (
      select relationship.id, relationship.provider_id, relationship.client_tenant_id, relationship.status,
        relationship.version, provider_tenant.name provider_name, client_tenant.name client_name,
        coalesce((select jsonb_agg(jsonb_build_object('service_key', service.service_key, 'status', service.status)
          order by service.service_key) from public.fulfillment_client_services service
          where service.relationship_id = relationship.id), '[]'::jsonb) services
      from public.fulfillment_client_relationships relationship
      join public.fulfillment_provider_accounts provider on provider.id = relationship.provider_id
      join public.tenants provider_tenant on provider_tenant.id = provider.operator_tenant_id
      join public.tenants client_tenant on client_tenant.id = relationship.client_tenant_id
    ) item), '[]'::jsonb)
  );
end
$$;
-- source: supabase/migrations/20260915115828_fulfillment_access_management.sql


create or replace function public.list_fulfillment_pending_invitations()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor(); actor_email text;
begin
  select lower(email) into actor_email from auth.users where id = actor and email_confirmed_at is not null;
  if actor_email is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', invitation.id, 'scope_kind', invitation.scope_kind, 'role', invitation.role,
      'status', invitation.status, 'version', invitation.version, 'expires_at', invitation.expires_at,
      'workspace_name', coalesce(provider_tenant.name, client_tenant.name)
    ) order by invitation.expires_at, invitation.id)
    from public.fulfillment_staff_invitations invitation
    left join public.fulfillment_provider_accounts provider on provider.id = invitation.provider_id
    left join public.tenants provider_tenant on provider_tenant.id = provider.operator_tenant_id
    left join public.tenants client_tenant on client_tenant.id = invitation.client_tenant_id
    where invitation.status = 'pending' and invitation.expires_at > now()
      and lower(invitation.invited_email) = actor_email
      and coalesce(provider.status = 'active', true)
      and coalesce(provider_tenant.status = 'active' and provider_tenant.deleted_at is null, true)
      and coalesce(client_tenant.status = 'active' and client_tenant.deleted_at is null, true)
  ), '[]'::jsonb);
end
$$;
-- source: supabase/migrations/20260915115828_fulfillment_access_management.sql


create or replace function public.list_fulfillment_pending_relationships()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', relationship.id, 'provider_id', relationship.provider_id,
      'client_tenant_id', relationship.client_tenant_id, 'provider_name', provider_tenant.name,
      'client_name', client_tenant.name, 'status', relationship.status, 'version', relationship.version,
      'services', coalesce((select jsonb_agg(service.service_key order by service.service_key)
        from public.fulfillment_client_services service
        where service.relationship_id = relationship.id and service.status = 'requested'), '[]'::jsonb)
    ) order by client_tenant.name, provider_tenant.name, relationship.id)
    from public.fulfillment_client_relationships relationship
    join public.fulfillment_provider_accounts provider
      on provider.id = relationship.provider_id and provider.status = 'active'
    join public.tenants provider_tenant
      on provider_tenant.id = provider.operator_tenant_id and provider_tenant.status = 'active' and provider_tenant.deleted_at is null
    join public.tenants client_tenant
      on client_tenant.id = relationship.client_tenant_id and client_tenant.status = 'active' and client_tenant.deleted_at is null
    where relationship.status = 'pending_client_acceptance'
      and app_private.is_direct_tenant_owner(actor, relationship.client_tenant_id)
  ), '[]'::jsonb);
end
$$;
-- source: supabase/migrations/20260915220000_fulfillment_workspace_settings.sql


create or replace function public.list_fulfillment_workspaces()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor();
begin
  return coalesce((select jsonb_agg(to_jsonb(workspace) order by workspace.name, workspace.id) from (
    select relationship.client_tenant_id as id, tenant.name, tenant.slug,
      case when app_private.is_fulfillment_platform_admin(actor) then 'platform' when bool_or(provider_member.id is not null) then 'staff' else 'owner' end as access,
      app_private.is_fulfillment_platform_admin(actor) or bool_or(
        provider_member.id is not null
        and 'fulfillment.ship' = any(app_private.fulfillment_role_capabilities(provider_member.role))
      ) as can_ship
    from public.fulfillment_client_relationships relationship
    join public.fulfillment_provider_accounts provider
      on provider.id = relationship.provider_id and provider.status = 'active'
    join public.fulfillment_provider_services provider_service
      on provider_service.provider_id = provider.id
      and provider_service.service_key = 'fulfillment'
      and provider_service.status = 'enabled'
    join public.fulfillment_client_services client_service
      on client_service.relationship_id = relationship.id
      and client_service.service_key = 'fulfillment'
      and client_service.status = 'enabled'
    join public.fulfillment_client_entitlements entitlement
      on entitlement.client_tenant_id = relationship.client_tenant_id
      and entitlement.status = 'active'
    join public.tenants tenant
      on tenant.id = relationship.client_tenant_id
      and tenant.status = 'active'
      and tenant.deleted_at is null
    left join public.fulfillment_client_members client_member
      on client_member.client_tenant_id = relationship.client_tenant_id
      and client_member.user_id = actor
      and client_member.status = 'active'
      and 'fulfillment.read' = any(app_private.fulfillment_role_capabilities(client_member.role))
    left join public.fulfillment_provider_members provider_member
      on provider_member.provider_id = relationship.provider_id
      and provider_member.user_id = actor
      and provider_member.status = 'active'
      and 'fulfillment.read' = any(app_private.fulfillment_role_capabilities(provider_member.role))
    where relationship.status = 'active'
      and (client_member.id is not null or provider_member.id is not null or app_private.is_fulfillment_platform_admin(actor))
    group by relationship.client_tenant_id, tenant.name, tenant.slug
  ) workspace), '[]'::jsonb);
end
$$;
-- source: supabase/migrations/20260915170000_fulfillment_pos_seller_ordering.sql


create or replace function public.manage_bulk_buyer(p_tenant uuid, p_action text, p_input jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  subject uuid;
  account public.bulk_buyer_accounts;
  requested_tier text;
  requires_organization_pricing boolean;
begin
  perform app_private.require_bulk_seller(p_tenant);
  select tenant.slug = 'strada-vitality'
  into requires_organization_pricing
  from public.tenants tenant
  where tenant.id = p_tenant
    and tenant.deleted_at is null;
  if p_action = 'portal' then
    insert into public.bulk_buyer_portals(tenant_id, slug, name, enabled)
    values(p_tenant, p_input ->> 'slug', p_input ->> 'name', (p_input ->> 'enabled')::boolean)
    on conflict(tenant_id) do update set
      slug = excluded.slug, name = excluded.name, enabled = excluded.enabled;
    subject := p_tenant;
  elsif p_action = 'account' then
    requested_tier := nullif(p_input ->> 'pricing_tier', '');
    if requires_organization_pricing and requested_tier not in ('tier_2', 'tier_3') then
      raise exception 'bulk_pricing_tier_required' using errcode = '22023';
    end if;
    if not requires_organization_pricing then
      requested_tier := null;
    end if;
    if not exists(
      select 1
      from public.customer_addresses address
      join public.customers customer on customer.id = address.customer_id
        and customer.tenant_id = address.tenant_id
      where address.id = (p_input ->> 'address_id')::uuid
        and address.customer_id = (p_input ->> 'customer_id')::uuid
        and address.tenant_id = p_tenant
        and address.deleted_at is null
        and customer.deleted_at is null
        and customer.status = 'active'
    ) then
      raise exception 'bulk_invalid_customer_address' using errcode = '23514';
    end if;
    subject := coalesce((p_input ->> 'id')::uuid, gen_random_uuid());
    if exists(select 1 from public.bulk_buyer_accounts where id = subject and tenant_id <> p_tenant) then
      raise exception 'bulk_seller_access_denied' using errcode = '42501';
    end if;
    insert into public.bulk_buyer_accounts(
      id, tenant_id, customer_id, address_id, name, active, currency,
      shipping_cents, tax_basis_points, pricing_tier
    ) values (
      subject, p_tenant, (p_input ->> 'customer_id')::uuid,
      (p_input ->> 'address_id')::uuid, p_input ->> 'name',
      (p_input ->> 'active')::boolean, p_input ->> 'currency',
      (p_input ->> 'shipping_cents')::integer,
      (p_input ->> 'tax_basis_points')::integer, requested_tier
    )
    on conflict(id) do update set
      name = excluded.name,
      active = excluded.active,
      address_id = excluded.address_id,
      customer_id = excluded.customer_id,
      currency = excluded.currency,
      shipping_cents = excluded.shipping_cents,
      tax_basis_points = excluded.tax_basis_points,
      pricing_tier = excluded.pricing_tier,
      commercial_version = public.bulk_buyer_accounts.commercial_version + 1
    where public.bulk_buyer_accounts.tenant_id = p_tenant;
    if not found then
      raise exception 'bulk_seller_access_denied' using errcode = '42501';
    end if;
  elsif p_action in ('member', 'catalog') then
    select * into account
    from public.bulk_buyer_accounts
    where id = (p_input ->> 'account_id')::uuid and tenant_id = p_tenant
    for update;
    if not found then raise exception 'bulk_seller_access_denied' using errcode = '42501'; end if;
    if p_action = 'member' then
      select case when count(*) = 1 then min(id::text)::uuid end into subject
      from auth.users
      where lower(email) = lower(btrim(p_input ->> 'email'))
        and email_confirmed_at is not null;
      if not exists(select 1 from auth.users where id = subject and email_confirmed_at is not null) then
        raise exception 'bulk_verified_identity_required' using errcode = '23514';
      end if;
      insert into public.bulk_buyer_members(account_id, user_id, active)
      values(account.id, subject, (p_input ->> 'active')::boolean)
      on conflict(account_id, user_id) do update set active = excluded.active;
    else
      if not exists(
        select 1
        from public.product_variants variant
        join public.batches batch on batch.variant_id = variant.id
          and batch.tenant_id = variant.tenant_id
          and batch.product_id = variant.product_id
        where variant.id = (p_input ->> 'variant_id')::uuid
          and batch.id = (p_input ->> 'batch_id')::uuid
          and variant.tenant_id = p_tenant
          and variant.deleted_at is null
          and batch.deleted_at is null
      ) then
        raise exception 'bulk_invalid_catalog' using errcode = '23514';
      end if;
      insert into public.bulk_buyer_catalog(
        account_id, tenant_id, variant_id, batch_id, unit_price_cents,
        minimum_quantity, quantity_increment, maximum_quantity, active, price_tiers
      ) values (
        account.id, p_tenant, (p_input ->> 'variant_id')::uuid,
        (p_input ->> 'batch_id')::uuid, (p_input ->> 'unit_price_cents')::integer,
        (p_input ->> 'minimum_quantity')::integer,
        (p_input ->> 'quantity_increment')::integer,
        (p_input ->> 'maximum_quantity')::integer,
        (p_input ->> 'active')::boolean, coalesce(p_input -> 'price_tiers', '[]'::jsonb)
      )
      on conflict(account_id, variant_id, batch_id) do update set
        unit_price_cents = excluded.unit_price_cents,
        minimum_quantity = excluded.minimum_quantity,
        quantity_increment = excluded.quantity_increment,
        maximum_quantity = excluded.maximum_quantity,
        active = excluded.active,
        price_tiers = excluded.price_tiers,
        version = public.bulk_buyer_catalog.version + 1
      returning id into subject;
    end if;
  elsif p_action = 'warehouse' then
    select case when count(*) = 1 then min(id::text)::uuid end into subject
    from auth.users
    where lower(email) = lower(btrim(p_input ->> 'email'))
      and email_confirmed_at is not null;
    if subject is null then raise exception 'bulk_verified_identity_required' using errcode = '23514'; end if;
    insert into public.bulk_warehouse_members(tenant_id, user_id, active)
    values(p_tenant, subject, (p_input ->> 'active')::boolean)
    on conflict(tenant_id, user_id) do update set active = excluded.active;
  else
    raise exception 'bulk_invalid_action' using errcode = '22023';
  end if;
  insert into public.bulk_buyer_audit(tenant_id, actor_id, action, subject_id)
  values(p_tenant, auth.uid(), p_action, subject);
  return subject;
end
$$;
-- source: supabase/migrations/20260816145427_order_payment_ledger.sql


-- Signed Stripe and Square late-payment events must retain the same immutable
-- payload digest and reconciliation proof as ordinary paid events. Reinstall
-- the verified wrapper so the new review result follows that proof path.
create or replace function public.process_verified_payment_webhook(
  target_provider_type text,
  target_external_id text,
  target_event_id text,
  target_event_type text,
  target_status text,
  target_raw_response jsonb,
  target_tenant_id uuid,
  target_order_id uuid,
  target_transaction_id uuid,
  target_provider_id uuid,
  target_provider_account_id text,
  target_amount_cents integer,
  target_currency text,
  target_verified_payload_sha256 text
)
returns table (
  updated boolean,
  reason text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  transaction_row public.payment_transactions%rowtype;
  provider_row public.payment_providers%rowtype;
  event_row public.webhook_events%rowtype;
  proof_row public.payment_transaction_reconciliation_proofs%rowtype;
  sync_updated boolean;
  sync_reason text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'verified_payment_webhook_service_role_required' using errcode = '42501';
  end if;

  if target_verified_payload_sha256 is null
     or target_verified_payload_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'verified_payment_webhook_payload_digest_required' using errcode = '22023';
  end if;

  if target_provider_type not in ('square', 'stripe_connect') then
    raise exception 'verified_payment_webhook_signature_provider_required' using errcode = '22023';
  end if;

  select result.updated, result.reason
  into sync_updated, sync_reason
  from public.process_payment_webhook(
    target_provider_type,
    target_external_id,
    target_event_id,
    target_event_type,
    target_status,
    target_raw_response,
    target_tenant_id,
    target_order_id,
    target_transaction_id,
    target_provider_id,
    target_provider_account_id,
    target_amount_cents,
    target_currency
  ) result;

  if target_status <> 'paid' then
    return query select sync_updated, sync_reason;
    return;
  end if;

  if sync_reason not in ('synced', 'synced-review-required', 'already-synced', 'already-processed') then
    return query select sync_updated, sync_reason;
    return;
  end if;

  if target_tenant_id is null
     or target_provider_id is null
     or nullif(pg_catalog.btrim(target_provider_account_id), '') is null
     or target_amount_cents is null
     or target_currency is null then
    raise exception 'verified_paid_webhook_evidence_incomplete' using errcode = '22023';
  end if;

  if sync_reason in ('already-processed', 'synced-review-required') then
    select event.*
    into event_row
    from public.webhook_events event
    where event.tenant_id = target_tenant_id
      and event.provider = target_provider_type
      and event.external_id = target_event_id
    for update;

    if sync_reason = 'synced-review-required'
       and found
       and event_row.payload_hash is null then
      -- This is the first verified delivery of a late paid event. Continue to
      -- the proof-writing path below. A replay already has a payload digest.
      event_row := null;
    elsif not found
       or event_row.status <> 'processed'
       or event_row.processed_at is null
       or event_row.event_type <> target_event_type then
      raise exception 'verified_payment_webhook_unproven_duplicate' using errcode = '23514';
    else

      if event_row.payload_hash is distinct from target_verified_payload_sha256 then
        raise exception 'verified_payment_webhook_payload_digest_conflict' using errcode = '23514';
      end if;

    select proof.*
    into proof_row
    from public.payment_transaction_reconciliation_proofs proof
    where proof.webhook_event_id = event_row.id;

    if not found
       or proof_row.tenant_id <> target_tenant_id
       or (target_order_id is not null and proof_row.order_id <> target_order_id)
       or (target_transaction_id is not null
           and proof_row.payment_transaction_id <> target_transaction_id)
       or proof_row.payment_provider_id <> target_provider_id
       or proof_row.provider_type <> target_provider_type
       or proof_row.provider_external_id <> target_external_id
       or proof_row.external_event_id <> target_event_id
       or proof_row.event_type is distinct from target_event_type
       or proof_row.transaction_status <> 'paid'
       or proof_row.amount_cents <> target_amount_cents
       or proof_row.currency <> pg_catalog.upper(target_currency)
       or proof_row.payload_sha256 <> target_verified_payload_sha256
       or proof_row.reconciled_at <> event_row.processed_at then
      raise exception 'verified_payment_webhook_proof_conflict' using errcode = '23514';
    end if;

    select provider.*
    into provider_row
    from public.payment_providers provider
    where provider.id = proof_row.payment_provider_id
      and provider.tenant_id = proof_row.tenant_id
      and provider.provider_type = proof_row.provider_type
      and provider.external_account_id = target_provider_account_id
      and provider.deleted_at is null;

    if not found then
      raise exception 'verified_paid_webhook_provider_mismatch' using errcode = '23514';
    end if;

      return query select sync_updated, sync_reason;
      return;
    end if;
  end if;

  select transaction.*
  into transaction_row
  from public.payment_transactions transaction
  where transaction.provider_type = target_provider_type
    and transaction.external_id = target_external_id
    and transaction.tenant_id = target_tenant_id
    and transaction.provider_id = target_provider_id
    and (target_order_id is null or transaction.order_id = target_order_id)
    and (target_transaction_id is null or transaction.id = target_transaction_id)
    and transaction.status = 'paid'
    and transaction.amount_cents = target_amount_cents
    and pg_catalog.upper(transaction.currency) = pg_catalog.upper(target_currency)
  for update;

  if not found then
    raise exception 'verified_paid_webhook_transaction_mismatch' using errcode = '23514';
  end if;

  select provider.*
  into provider_row
  from public.payment_providers provider
    where provider.id = transaction_row.provider_id
    and provider.tenant_id = transaction_row.tenant_id
    and provider.provider_type = transaction_row.provider_type
    and provider.deleted_at is null;

  if not found
     or provider_row.id <> target_provider_id
     or provider_row.external_account_id is distinct from target_provider_account_id then
    raise exception 'verified_paid_webhook_provider_mismatch' using errcode = '23514';
  end if;

  select event.*
  into event_row
  from public.webhook_events event
  where event.tenant_id = transaction_row.tenant_id
    and event.provider = transaction_row.provider_type
    and event.external_id = target_event_id
  for update;

  if not found or event_row.status <> 'processed' or event_row.processed_at is null then
    raise exception 'verified_paid_webhook_event_not_processed' using errcode = '23514';
  end if;

  if event_row.payload_hash is not null
     and event_row.payload_hash <> target_verified_payload_sha256 then
    raise exception 'verified_payment_webhook_payload_digest_conflict' using errcode = '23514';
  end if;

  update public.webhook_events
  set payload_hash = target_verified_payload_sha256
  where id = event_row.id
    and payload_hash is null;

  insert into public.payment_transaction_reconciliation_proofs (
    id,
    tenant_id,
    order_id,
    payment_transaction_id,
    payment_provider_id,
    webhook_event_id,
    provider_type,
    provider_external_id,
    external_event_id,
    event_type,
    transaction_status,
    amount_cents,
    currency,
    payload_sha256,
    reconciled_at
  ) values (
    event_row.id,
    transaction_row.tenant_id,
    transaction_row.order_id,
    transaction_row.id,
    provider_row.id,
    event_row.id,
    transaction_row.provider_type,
    transaction_row.external_id,
    target_event_id,
    event_row.event_type,
    transaction_row.status,
    transaction_row.amount_cents,
    pg_catalog.upper(transaction_row.currency),
    target_verified_payload_sha256,
    event_row.processed_at
  )
  on conflict (webhook_event_id) do nothing;

  select proof.*
  into proof_row
  from public.payment_transaction_reconciliation_proofs proof
  where proof.webhook_event_id = event_row.id;

  if not found
     or proof_row.tenant_id <> transaction_row.tenant_id
     or proof_row.order_id <> transaction_row.order_id
     or proof_row.payment_transaction_id <> transaction_row.id
     or proof_row.payment_provider_id <> provider_row.id
     or proof_row.provider_type <> transaction_row.provider_type
     or proof_row.provider_external_id <> transaction_row.external_id
     or proof_row.external_event_id <> target_event_id
     or proof_row.event_type is distinct from event_row.event_type
     or proof_row.transaction_status <> 'paid'
     or proof_row.amount_cents <> transaction_row.amount_cents
     or proof_row.currency <> pg_catalog.upper(transaction_row.currency)
     or proof_row.payload_sha256 <> target_verified_payload_sha256
     or proof_row.reconciled_at <> event_row.processed_at then
    raise exception 'verified_payment_webhook_proof_conflict' using errcode = '23514';
  end if;

  return query select sync_updated, sync_reason;
end;
$$;
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql


create or replace function public.read_my_fulfillment_user_code()
returns text language plpgsql stable security definer set search_path='' as $$
declare actor uuid := app_private.require_fulfillment_actor(); result text;
begin
  select code into result from public.fulfillment_user_codes where user_id=actor;
  return result;
end $$;
-- source: supabase/migrations/20260915153000_fulfillment_payment_hardware.sql


create or replace function public.reconcile_pos_hardware_attempt(p_attempt uuid,p_event_id text,p_event_at timestamptz,p_status text,p_evidence jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$declare attempt public.pos_hardware_payment_attempts;sale public.pos_sales;begin if auth.role()<>'service_role' then raise exception 'service_role_required' using errcode='42501';end if;if p_status not in('pending','uncertain','succeeded','failed','cancelled') or nullif(btrim(p_event_id),'') is null or jsonb_typeof(p_evidence)<>'object' then raise exception 'pos_hardware_evidence_invalid' using errcode='22023';end if;
 select * into attempt from public.pos_hardware_payment_attempts where id=p_attempt for update;if attempt.id is null then raise exception 'pos_hardware_attempt_missing' using errcode='23514';end if;if exists(select 1 from public.pos_hardware_payment_events where attempt_id=p_attempt and provider_event_id=p_event_id) then return jsonb_build_object('attempt_id',attempt.id,'status',attempt.status,'version',attempt.version);end if;
 if attempt.status in('succeeded','failed','cancelled') and attempt.status<>p_status then raise exception 'pos_hardware_attempt_terminal' using errcode='23514';end if;
 insert into public.pos_hardware_payment_events(attempt_id,provider_event_id,provider_event_at,target_status,evidence) values(attempt.id,btrim(p_event_id),p_event_at,p_status,p_evidence);
 update public.pos_hardware_payment_attempts set status=p_status,version=version+1,updated_at=now() where id=attempt.id returning * into attempt;select * into sale from public.pos_sales where id=attempt.sale_id for update;
 if p_status='succeeded' then update public.payment_transactions set status='paid',provider_response_summary=p_evidence,updated_at=now() where id=attempt.payment_transaction_id;update public.pos_sales set status='paid',updated_at=now() where id=sale.id;update public.orders set status='paid',payment_status='paid',updated_at=now() where id=sale.order_id;
 elsif p_status='uncertain' then update public.pos_sales set status='review_required',updated_at=now() where id=sale.id;update public.payment_transactions set provider_response_summary=p_evidence,updated_at=now() where id=attempt.payment_transaction_id;
 elsif p_status in('failed','cancelled') then update public.payment_transactions set status=case when p_status='failed' then 'failed' else 'voided' end,provider_response_summary=p_evidence,updated_at=now() where id=attempt.payment_transaction_id;update public.pos_sales set status='cancelled',updated_at=now() where id=sale.id;update public.orders set status='cancelled',payment_status='failed',updated_at=now() where id=sale.order_id;perform public.release_order_inventory_reservations(sale.order_id);end if;
 return jsonb_build_object('attempt_id',attempt.id,'status',attempt.status,'version',attempt.version,'order_id',sale.order_id);end$$;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql


create or replace function public.reconcile_pos_payment_attempt(p_attempt uuid,p_event_id text,p_event_at timestamptz,p_status text,p_evidence jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$declare attempt public.pos_payment_attempts;sale public.pos_sales;quote public.pos_quotes;line public.pos_sale_lines;target_tx text;target_order text;begin
 if auth.role()<>'service_role' then raise exception 'service_role_required' using errcode='42501';end if;if p_status not in('pending','uncertain','paid','failed','expired') or nullif(btrim(p_event_id),'') is null or jsonb_typeof(p_evidence)<>'object' then raise exception 'pos_payment_evidence_invalid' using errcode='22023';end if;
 select * into attempt from public.pos_payment_attempts where id=p_attempt for update;if attempt.id is null then raise exception 'pos_payment_attempt_missing' using errcode='22023';end if;
 if exists(select 1 from public.pos_payment_events where attempt_id=p_attempt and provider_event_id=p_event_id) then return jsonb_build_object('attempt_id',attempt.id,'status',attempt.status,'version',attempt.version);end if;
 if attempt.status in('paid','failed','expired') and attempt.status<>p_status then raise exception 'pos_payment_terminal' using errcode='23514';end if;
 update public.pos_payment_attempts set status=p_status,version=version+1,updated_at=now() where id=attempt.id returning * into attempt;
 target_tx:=case p_status when 'paid' then 'paid' when 'failed' then 'failed' when 'expired' then 'failed' else 'pending' end;
 update public.payment_transactions set status=target_tx,raw_response=raw_response||jsonb_build_object('latest_pos_evidence',p_evidence),updated_at=now() where id=attempt.payment_transaction_id;
 select * into sale from public.pos_sales where id=attempt.sale_id for update;target_order:=case when p_status='paid' then 'paid' when p_status in('failed','expired') then 'cancelled' else 'awaiting_payment' end;
 update public.pos_sales set status=case when p_status='paid' then 'paid' when p_status in('failed','expired') then 'cancelled' else 'review_required' end,updated_at=now() where id=sale.id;
 update public.orders set status=target_order,payment_status=case when p_status='paid' then 'paid' when p_status in('failed','expired') then 'failed' else 'pending' end,updated_at=now() where id=sale.order_id;
 if p_status in('failed','expired') then
  perform public.release_order_inventory_reservations(sale.order_id);select * into quote from public.pos_quotes where id=sale.quote_id;
  for line in select * from public.pos_sale_lines where sale_id=sale.id loop
   perform app_private.apply_fulfillment_stock_delta(sale.client_tenant_id,null,quote.location_id,line.batch_id,line.quantity,'pos_release','pos_sale',sale.id,attempt.request_id,sale.actor_user_id);
  end loop;
 end if;
 insert into public.pos_payment_events(attempt_id,provider_event_id,provider_event_at,event_type,target_status,evidence) values(attempt.id,p_event_id,p_event_at,'provider_reconciliation',p_status,p_evidence);
 return jsonb_build_object('attempt_id',attempt.id,'status',attempt.status,'version',attempt.version,'order_id',sale.order_id);end$$;
-- source: supabase/migrations/20260915220000_fulfillment_workspace_settings.sql


-- Reuse the existing dispatch implementation; platform identity replaces only
-- the duplicate warehouse assignment, never payment/reservation/shipper checks.
create or replace function public.record_bulk_warehouse_shipment(p_order uuid,p_request uuid,p_carrier text,p_tracking text)
returns uuid language plpgsql security definer set search_path='' as $$
declare o public.orders; shipment uuid; existing public.shipments; begin
  select orders.* into o from public.orders orders join public.bulk_buyer_orders link on link.order_id=orders.id
    join public.bulk_buyer_portals p on p.tenant_id=link.tenant_id and p.enabled
    join public.tenants t on t.id=p.tenant_id and t.status='active' and t.deleted_at is null
    left join public.bulk_warehouse_members m on m.tenant_id=link.tenant_id and m.user_id=auth.uid() and m.active
    where orders.id=p_order and orders.tenant_id=link.tenant_id
      and (m.user_id is not null or app_private.is_fulfillment_platform_admin(auth.uid()));
  if o.id is null or auth.role()<>'authenticated' then raise exception 'bulk_access_denied' using errcode='42501'; end if;
  if p_request is null or p_carrier is null or p_tracking is null or char_length(btrim(p_carrier)) not between 2 and 80 or char_length(btrim(p_tracking)) not between 4 and 120
    or p_carrier ~ '[[:cntrl:]]' or p_tracking ~ '[[:cntrl:]]' then raise exception 'bulk_invalid_shipment' using errcode='22023'; end if;
  select * into o from public.orders where id=p_order for update;
  if o.payment_status<>'paid' or o.compliance_hold or o.deleted_at is not null or o.status not in ('paid','processing','shipped') then
    raise exception 'bulk_shipment_not_ready' using errcode='23514';
  end if;
  select * into existing from public.shipments where id=p_request;
  if found then
    if existing.order_id=o.id and existing.tenant_id=o.tenant_id and existing.carrier=btrim(p_carrier) and existing.tracking_number=btrim(p_tracking) then return existing.id; end if;
    raise exception 'bulk_request_conflict' using errcode='23505';
  end if;
  if exists(select 1 from public.tenant_managed_fulfillment_work_orders where order_id=o.id)
    or exists(select 1 from public.shipments where order_id=o.id and deleted_at is null)
    or exists(select 1 from public.payment_transactions where order_id=o.id and provider_type<>'manual_invoice')
    or exists(select 1 from public.order_items i where i.order_id=o.id and not exists(
      select 1 from public.order_inventory_reservations r where r.order_item_id=i.id and r.status='allocated' and r.quantity=i.quantity
    )) then raise exception 'bulk_shipment_not_ready' using errcode='23514'; end if;
  insert into public.shipments(id,tenant_id,order_id,carrier,tracking_number,status,shipped_at)
    values(p_request,o.tenant_id,o.id,btrim(p_carrier),btrim(p_tracking),'in_transit',now()) returning id into shipment;
  update public.orders set status='shipped' where id=o.id;
  insert into public.shipment_events(tenant_id,shipment_id,status,details)
    values(o.tenant_id,shipment,'in_transit','Manual tracking recorded by assigned bulk warehouse operator.');
  insert into public.order_status_events(tenant_id,order_id,status,note,actor_user_id,actor_label)
    values(o.tenant_id,o.id,'shipped','Manual tracking recorded; this is not proof of a purchased platform label.',auth.uid(),'Bulk warehouse');
  insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id) values(o.tenant_id,auth.uid(),'manual_shipment',shipment);
  return shipment;
end $$;
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql


create or replace function public.record_fulfillment_provider_recovery_event(p_provider uuid,p_event_type text,p_status text,p_evidence jsonb,p_request uuid) returns jsonb language plpgsql security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();row public.fulfillment_provider_recovery_events;payload jsonb;replay jsonb;result jsonb;begin if not app_private.is_fulfillment_platform_admin(actor) then raise exception 'platform_fulfillment_admin_required' using errcode='42501';end if;payload:=jsonb_build_object('provider',p_provider,'event_type',p_event_type,'status',p_status,'evidence',p_evidence);replay:=app_private.begin_fulfillment_access_request(actor,p_request,'record_provider_recovery_event',payload);if replay is not null then return replay;end if;insert into public.fulfillment_provider_recovery_events(provider_id,event_type,status,evidence,recorded_by) values(p_provider,p_event_type,p_status,p_evidence,actor) returning * into row;result:=jsonb_build_object('recovery_event_id',row.id,'event_type',row.event_type,'status',row.status,'recorded_at',row.recorded_at);return app_private.finish_fulfillment_access_request(actor,p_request,'record_provider_recovery_event',payload,result);end$$;
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create or replace function public.register_fulfillment_provider(
  p_operator_tenant uuid, p_account_kind text, p_service_keys text[], p_request uuid
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor(); payload jsonb; replay jsonb;
  provider public.fulfillment_provider_accounts; service_key text; result jsonb;
begin
  if not app_private.is_fulfillment_platform_admin(actor) then
    raise exception 'fulfillment_platform_admin_required' using errcode = '42501';
  end if;
  if p_account_kind not in ('internal', 'external') or p_service_keys is null
    or cardinality(p_service_keys) = 0 or p_service_keys <@ array['wholesale','fulfillment']::text[] is not true then
    raise exception 'fulfillment_provider_invalid' using errcode = '22023';
  end if;
  if not exists(select 1 from public.tenants where id = p_operator_tenant and status = 'active' and deleted_at is null) then
    raise exception 'fulfillment_provider_tenant_unavailable' using errcode = '22023';
  end if;
  payload := jsonb_build_object('operator_tenant_id', p_operator_tenant, 'account_kind', p_account_kind,
    'service_keys', (select jsonb_agg(value order by value) from (select distinct unnest(p_service_keys) value) services));
  replay := app_private.begin_fulfillment_access_request(actor, p_request, 'register_provider', payload);
  if replay is not null then return replay; end if;
  begin
    insert into public.fulfillment_provider_accounts(operator_tenant_id, account_kind, status, created_by, updated_by)
    values (p_operator_tenant, p_account_kind, 'active', actor, actor)
    returning * into provider;
  exception when unique_violation then
    raise exception 'fulfillment_provider_exists' using errcode = '23505';
  end;
  foreach service_key in array p_service_keys loop
    insert into public.fulfillment_provider_services(provider_id, service_key, status, updated_by)
    values (provider.id, service_key, 'enabled', actor) on conflict do nothing;
  end loop;
  insert into public.fulfillment_access_audit(provider_id, actor_user_id, action, subject_id, metadata)
  values (provider.id, actor, 'provider_registered', provider.id, payload);
  result := jsonb_build_object('provider_id', provider.id, 'version', provider.version);
  return app_private.finish_fulfillment_access_request(actor, p_request, 'register_provider', payload, result);
end
$$;
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql


create or replace function public.review_fulfillment_provider_readiness(p_provider uuid,p_stage text,p_verification text,p_operations text,p_checklist jsonb,p_profile_approved boolean,p_expected_version integer,p_request uuid) returns jsonb language plpgsql security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();row public.fulfillment_provider_onboarding;payload jsonb;replay jsonb;result jsonb;begin
 if not app_private.is_fulfillment_platform_admin(actor) then raise exception 'platform_fulfillment_admin_required' using errcode='42501';end if;
 if p_stage not in('profile','identity_review','operations_review','pilot_ready','offboarded') or p_verification not in('not_started','pending','verified','rejected') or p_operations not in('not_started','pending','passed','failed') or jsonb_typeof(p_checklist)<>'object' or (p_stage='pilot_ready' and (p_verification<>'verified' or p_operations<>'passed' or not p_profile_approved)) then raise exception 'fulfillment_provider_readiness_invalid' using errcode='23514';end if;
 payload:=jsonb_build_object('provider',p_provider,'stage',p_stage,'verification',p_verification,'operations',p_operations,'checklist',p_checklist,'profile_approved',p_profile_approved,'expected_version',p_expected_version);replay:=app_private.begin_fulfillment_access_request(actor,p_request,'review_provider_readiness',payload);if replay is not null then return replay;end if;
 if p_profile_approved and not exists(select 1 from public.fulfillment_provider_profiles where provider_id=p_provider) then raise exception 'fulfillment_provider_profile_required' using errcode='23514';end if;update public.fulfillment_provider_profiles set status=case when p_profile_approved then 'approved' else 'draft' end,version=version+1,updated_by=actor,updated_at=now() where provider_id=p_provider;
 select * into row from public.fulfillment_provider_onboarding where provider_id=p_provider for update;
 if row.provider_id is null then if p_expected_version is not null then raise exception 'fulfillment_provider_readiness_changed' using errcode='40001';end if;insert into public.fulfillment_provider_onboarding(provider_id,stage,verification_status,operation_status,checklist,reviewed_by,reviewed_at) values(p_provider,p_stage,p_verification,p_operations,p_checklist,actor,now()) returning * into row;
 else if row.version is distinct from p_expected_version then raise exception 'fulfillment_provider_readiness_changed' using errcode='40001';end if;update public.fulfillment_provider_onboarding set stage=p_stage,verification_status=p_verification,operation_status=p_operations,checklist=p_checklist,version=version+1,reviewed_by=actor,reviewed_at=now(),updated_at=now() where provider_id=p_provider returning * into row;end if;
 result:=jsonb_build_object('provider_id',row.provider_id,'stage',row.stage,'version',row.version);return app_private.finish_fulfillment_access_request(actor,p_request,'review_provider_readiness',payload,result);end$$;
-- source: supabase/migrations/20260720000001_revoke_oauth_payment_provider.sql


create or replace function public.revoke_oauth_payment_provider(
  target_provider_type text,
  target_external_account_id text,
  target_event_id text,
  target_event_type text,
  target_expected_application_id text default null,
  target_event_created_at timestamptz default null
)
returns table (
  updated boolean,
  reason text,
  provider_id uuid,
  tenant_id uuid
)
language plpgsql
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  matched_provider public.payment_providers%rowtype;
  locked_provider public.payment_providers%rowtype;
  existing_event public.webhook_events%rowtype;
  inserted_webhook_id uuid;
  normalized_external_account_id text;
  normalized_event_id text;
  normalized_expected_application_id text;
  stored_application_id text;
  connected_at_text text;
  current_connection_created_at timestamptz;
  revocation_recorded_at timestamptz := pg_catalog.clock_timestamp();
  updated_count integer;
begin
  if not (
    (target_provider_type = 'stripe_connect'
      and target_event_type = 'account.application.deauthorized')
    or
    (target_provider_type = 'square'
      and target_event_type = 'oauth.authorization.revoked')
  ) then
    raise exception using
      errcode = '22023',
      message = 'unsupported payment provider revocation event';
  end if;

  normalized_external_account_id := nullif(
    pg_catalog.btrim(target_external_account_id),
    ''
  );
  if normalized_external_account_id is null
    or pg_catalog.char_length(normalized_external_account_id) > 255
    or pg_catalog.octet_length(normalized_external_account_id) > 1024 then
    raise exception using
      errcode = '22023',
      message = 'payment provider revocation account id is required';
  end if;

  normalized_event_id := nullif(pg_catalog.btrim(target_event_id), '');
  if normalized_event_id is null
    or pg_catalog.char_length(normalized_event_id) > 255
    or pg_catalog.octet_length(normalized_event_id) > 1024 then
    raise exception using
      errcode = '22023',
      message = 'payment provider revocation event id is required';
  end if;

  normalized_expected_application_id := nullif(
    pg_catalog.btrim(target_expected_application_id),
    ''
  );
  if normalized_expected_application_id is null
    or normalized_expected_application_id !~ '^[A-Za-z0-9._-]{1,255}$'
    or pg_catalog.octet_length(normalized_expected_application_id) > 1024 then
    raise exception using
      errcode = '22023',
      message = 'payment provider OAuth application id is required';
  end if;

  if target_event_created_at is null
    or target_event_created_at < timestamptz '2000-01-01 00:00:00+00'
    or target_event_created_at > pg_catalog.clock_timestamp() + interval '5 minutes' then
    raise exception using
      errcode = '22023',
      message = 'payment provider revocation event time is invalid';
  end if;

  -- Resolve ownership without a row lock so the tenant-wide advisory lock can
  -- still be acquired before any provider row. The global live-account unique
  -- index guarantees at most one candidate.
  select provider.*
  into matched_provider
  from public.payment_providers provider
  where provider.provider_type = target_provider_type
    and provider.external_account_id = normalized_external_account_id
    and provider.environment = 'live'
    and provider.deleted_at is null;

  if not found then
    return query
      select false, 'provider_not_found'::text, null::uuid, null::uuid;
    return;
  end if;

  perform app_private.lock_payment_oauth_v2(matched_provider.tenant_id);

  select provider.*
  into locked_provider
  from public.payment_providers provider
  where provider.id = matched_provider.id
    and provider.tenant_id = matched_provider.tenant_id
    and provider.provider_type = target_provider_type
    and provider.external_account_id = normalized_external_account_id
    and provider.environment = 'live'
    and provider.deleted_at is null
  for update;

  if not found then
    raise exception using
      errcode = '40001',
      message = 'payment provider ownership changed during revocation';
  end if;

  if target_provider_type = 'square'
    and not coalesce(locked_provider.config_public, '{}'::jsonb) ? 'oauthScopes' then
    return query
      select
        false,
        'provider_not_oauth'::text,
        locked_provider.id,
        locked_provider.tenant_id;
    return;
  end if;

  stored_application_id := nullif(
    pg_catalog.btrim(locked_provider.config_public->>'oauthApplicationId'),
    ''
  );
  if stored_application_id is not null
    and stored_application_id <> normalized_expected_application_id then
    raise exception using
      errcode = '22023',
      message = 'payment provider OAuth application does not match';
  end if;

  connected_at_text := nullif(
    pg_catalog.btrim(locked_provider.config_public->>'oauthConnectedAt'),
    ''
  );
  if connected_at_text is not null then
    begin
      current_connection_created_at := connected_at_text::timestamptz;
    exception
      when invalid_datetime_format or datetime_field_overflow then
        raise exception using
          errcode = '22023',
          message = 'payment provider OAuth connection time is invalid';
    end;
  end if;

  insert into public.webhook_events (
    tenant_id,
    provider,
    event_type,
    external_id,
    status,
    attempts
  ) values (
    locked_provider.tenant_id,
    target_provider_type,
    target_event_type,
    normalized_event_id,
    'received',
    1
  )
  on conflict (provider, external_id) where external_id is not null do nothing
  returning id into inserted_webhook_id;

  if inserted_webhook_id is null then
    select event.*
    into existing_event
    from public.webhook_events event
    where event.provider = target_provider_type
      and event.external_id = normalized_event_id
    for update;

    if not found
      or existing_event.tenant_id <> locked_provider.tenant_id
      or existing_event.event_type <> target_event_type then
      raise exception using
        errcode = '23505',
        message = 'payment provider revocation event ownership mismatch';
    end if;

    if existing_event.status not in ('processed', 'ignored') then
      raise exception using
        errcode = '55000',
        message = 'payment provider revocation event is not complete';
    end if;

    return query
      select
        false,
        'already_processed'::text,
        locked_provider.id,
        locked_provider.tenant_id;
    return;
  end if;

  if current_connection_created_at is not null
    and target_event_created_at < current_connection_created_at then
    update public.webhook_events event
    set status = 'ignored',
        processed_at = revocation_recorded_at,
        updated_at = revocation_recorded_at
    where event.id = inserted_webhook_id;

    return query
      select
        false,
        'stale_event'::text,
        locked_provider.id,
        locked_provider.tenant_id;
    return;
  end if;

  update public.payment_providers provider
  set status = 'disabled',
      onboarding_status = 'disabled',
      health_status = 'error',
      is_default = false,
      config_secret_ref = null,
      config_public = (
        coalesce(provider.config_public, '{}'::jsonb)
        || case target_provider_type
          when 'stripe_connect' then
            pg_catalog.jsonb_build_object('chargesEnabled', false)
          when 'square' then
            pg_catalog.jsonb_build_object('merchantAccountVerified', false)
          else '{}'::jsonb
        end
      ) || pg_catalog.jsonb_build_object(
        'oauthRevocation',
        pg_catalog.jsonb_build_object(
          'eventId', normalized_event_id,
          'eventType', target_event_type,
          'eventCreatedAt', target_event_created_at,
          'recordedAt', revocation_recorded_at,
          'applicationId', normalized_expected_application_id,
          'externalAccountId', normalized_external_account_id
        )
      ),
      updated_at = revocation_recorded_at
  where provider.id = locked_provider.id
    and provider.tenant_id = locked_provider.tenant_id
    and provider.provider_type = target_provider_type
    and provider.external_account_id = normalized_external_account_id
    and provider.environment = 'live'
    and provider.deleted_at is null;

  get diagnostics updated_count = row_count;
  if updated_count <> 1 then
    raise exception using
      errcode = '55000',
      message = 'payment provider revocation did not update exactly one provider';
  end if;

  delete from public.payment_provider_secrets secret
  where secret.provider_id = locked_provider.id
    and secret.tenant_id = locked_provider.tenant_id;

  update public.webhook_events event
  set status = 'processed',
      processed_at = revocation_recorded_at,
      updated_at = revocation_recorded_at
  where event.id = inserted_webhook_id;

  -- Keep this insert last. Any audit failure aborts every provider, method,
  -- secret, default, and webhook mutation above.
  insert into public.audit_logs (
    tenant_id,
    actor_user_id,
    actor_label,
    action,
    resource_type,
    resource_id,
    metadata
  ) values (
    locked_provider.tenant_id,
    null,
    'Payment webhook',
    'OAuth payment provider revoked',
    'payment_provider',
    locked_provider.id,
    pg_catalog.jsonb_build_object(
      'provider_type', target_provider_type,
      'external_account_id', normalized_external_account_id,
      'event_id', normalized_event_id,
      'event_type', target_event_type,
      'event_created_at', target_event_created_at,
      'application_id', normalized_expected_application_id
    )
  );

  return query
    select
      true,
      'revoked'::text,
      locked_provider.id,
      locked_provider.tenant_id;
end;
$$;
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql


create or replace function public.set_fulfillment_provider_software_entitlement(p_provider uuid,p_status text,p_expected_version integer,p_request uuid) returns jsonb language plpgsql security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();row public.fulfillment_provider_software_entitlements;payload jsonb;replay jsonb;result jsonb;begin
 if not app_private.is_fulfillment_platform_admin(actor) then raise exception 'platform_fulfillment_admin_required' using errcode='42501';end if;if p_status not in('inactive','active','suspended','ended') then raise exception 'fulfillment_provider_entitlement_invalid' using errcode='22023';end if;if p_status='active' and not exists(select 1 from public.fulfillment_provider_onboarding o join public.fulfillment_provider_profiles p on p.provider_id=o.provider_id join public.fulfillment_provider_accounts a on a.id=o.provider_id where o.provider_id=p_provider and o.stage='pilot_ready' and o.verification_status='verified' and o.operation_status='passed' and p.status='approved' and a.status='active') then raise exception 'fulfillment_provider_not_pilot_ready' using errcode='23514';end if;
 payload:=jsonb_build_object('provider',p_provider,'status',p_status,'expected_version',p_expected_version);replay:=app_private.begin_fulfillment_access_request(actor,p_request,'set_provider_software_entitlement',payload);if replay is not null then return replay;end if;select * into row from public.fulfillment_provider_software_entitlements where provider_id=p_provider for update;
 if row.provider_id is null then if p_expected_version is not null then raise exception 'fulfillment_provider_entitlement_changed' using errcode='40001';end if;insert into public.fulfillment_provider_software_entitlements(provider_id,status,effective_at,updated_by) values(p_provider,p_status,case when p_status='active' then now() end,actor) returning * into row;
 else if row.version is distinct from p_expected_version then raise exception 'fulfillment_provider_entitlement_changed' using errcode='40001';end if;update public.fulfillment_provider_software_entitlements set status=p_status,effective_at=case when p_status='active' then coalesce(effective_at,now()) else effective_at end,ended_at=case when p_status='ended' then now() else null end,version=version+1,updated_by=actor,updated_at=now() where provider_id=p_provider returning * into row;end if;
 result:=jsonb_build_object('provider_id',row.provider_id,'plan_key',row.plan_key,'status',row.status,'billing_mode',row.billing_mode,'automatic_billing_enabled',row.automatic_billing_enabled,'version',row.version);return app_private.finish_fulfillment_access_request(actor,p_request,'set_provider_software_entitlement',payload,result);end$$;
-- source: supabase/migrations/20260915115828_fulfillment_access_management.sql


create or replace function public.set_fulfillment_provider_status(
  p_provider uuid, p_status text, p_expected_version integer, p_request uuid
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor(); payload jsonb; replay jsonb;
  provider public.fulfillment_provider_accounts; result jsonb;
begin
  if not app_private.is_fulfillment_platform_admin(actor) then
    raise exception 'fulfillment_platform_admin_required' using errcode = '42501';
  end if;
  if p_status not in ('active', 'suspended') then
    raise exception 'fulfillment_provider_status_invalid' using errcode = '22023';
  end if;
  payload := jsonb_build_object('provider_id', p_provider, 'status', p_status, 'expected_version', p_expected_version);
  replay := app_private.begin_fulfillment_access_request(actor, p_request, 'set_provider_status', payload);
  if replay is not null then return replay; end if;
  select * into provider from public.fulfillment_provider_accounts where id = p_provider for update;
  if not found or provider.version is distinct from p_expected_version then
    raise exception 'fulfillment_provider_changed' using errcode = '40001';
  end if;
  update public.fulfillment_provider_accounts
  set status = p_status, version = version + 1, updated_by = actor, updated_at = now()
  where id = provider.id returning * into provider;
  insert into public.fulfillment_access_audit(provider_id, actor_user_id, action, subject_id, metadata)
  values (provider.id, actor, 'provider_status_changed', provider.id, jsonb_build_object('status', p_status));
  result := jsonb_build_object('provider_id', provider.id, 'status', provider.status, 'version', provider.version);
  return app_private.finish_fulfillment_access_request(actor, p_request, 'set_provider_status', payload, result);
end
$$;
-- source: supabase/migrations/20260915115828_fulfillment_access_management.sql


create or replace function public.transfer_fulfillment_client_ownership(
  p_client_tenant uuid, p_target_membership uuid, p_expected_owner_version integer, p_expected_target_version integer,
  p_request uuid
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor(); payload jsonb; replay jsonb;
  owner_member public.fulfillment_client_members; target_member public.fulfillment_client_members; result jsonb;
begin
  payload := jsonb_build_object('client_tenant_id', p_client_tenant, 'target_membership_id', p_target_membership,
    'expected_owner_version', p_expected_owner_version, 'expected_target_version', p_expected_target_version);
  replay := app_private.begin_fulfillment_access_request(actor, p_request, 'transfer_client_ownership', payload);
  if replay is not null then return replay; end if;
  select * into owner_member from public.fulfillment_client_members
  where client_tenant_id = p_client_tenant and user_id = actor and role = 'client_owner' and status = 'active'
  for update;
  if not found then raise exception 'fulfillment_client_owner_required' using errcode = '42501'; end if;
  select * into target_member from public.fulfillment_client_members where id = p_target_membership for update;
  if not found or target_member.client_tenant_id <> p_client_tenant or target_member.status <> 'active'
    or target_member.id = owner_member.id or target_member.role = 'client_owner' then
    raise exception 'fulfillment_ownership_target_invalid' using errcode = '22023';
  end if;
  if owner_member.version is distinct from p_expected_owner_version
    or target_member.version is distinct from p_expected_target_version then
    raise exception 'fulfillment_staff_changed' using errcode = '40001';
  end if;
  update public.fulfillment_client_members set role = 'client_manager', version = version + 1, updated_at = now()
    where id = owner_member.id;
  update public.fulfillment_client_members set role = 'client_owner', version = version + 1, updated_at = now()
    where id = target_member.id returning * into target_member;
  insert into public.fulfillment_access_audit(client_tenant_id, actor_user_id, action, subject_id, metadata)
  values (p_client_tenant, actor, 'client_ownership_transferred', target_member.id,
    jsonb_build_object('previous_owner_membership_id', owner_member.id));
  result := jsonb_build_object('client_tenant_id', p_client_tenant, 'owner_membership_id', target_member.id,
    'previous_owner_membership_id', owner_member.id, 'version', target_member.version);
  return app_private.finish_fulfillment_access_request(actor, p_request, 'transfer_client_ownership', payload, result);
end
$$;
-- source: supabase/migrations/20260915220000_fulfillment_workspace_settings.sql


-- Platform administrators do not need a second register-operator membership.
create or replace function app_private.can_operate_pos_register(p_actor uuid,p_register uuid)
returns boolean language sql stable security definer set search_path=''
as $$select exists(select 1 from public.pos_registers register join public.pos_register_assignments assignment on assignment.register_id=register.id
 join public.fulfillment_client_members member on member.id=assignment.client_membership_id
 join public.fulfillment_client_entitlements entitlement on entitlement.client_tenant_id=member.client_tenant_id
 where register.id=p_register and register.status='active' and assignment.status='active' and member.status='active' and entitlement.status='active'
 and member.user_id=p_actor and member.client_tenant_id=register.client_tenant_id and (assignment.role='manager' or 'client.pos.checkout'=any(app_private.fulfillment_role_capabilities(member.role)))) or (app_private.is_fulfillment_platform_admin(p_actor) and exists (
 select 1 from public.pos_registers register join public.fulfillment_locations location on location.id=register.location_id
 where register.id=p_register and register.status='active' and location.status='active'
 and app_private.has_fulfillment_client_capability(p_actor,register.client_tenant_id,'client.pos.manage')))$$;
-- source: supabase/migrations/20260915220000_fulfillment_workspace_settings.sql


create or replace function app_private.can_work_fulfillment_location(
  p_actor uuid, p_location uuid, p_roles text[]
)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists(
    select 1
    from public.fulfillment_location_assignments assignment
    join public.fulfillment_locations location
      on location.id = assignment.location_id and location.status = 'active'
    left join public.fulfillment_provider_members provider_member
      on provider_member.id = assignment.provider_membership_id
      and provider_member.user_id = p_actor
      and provider_member.status = 'active'
    left join public.fulfillment_provider_accounts provider
      on provider.id = provider_member.provider_id and provider.status = 'active'
    left join public.fulfillment_client_members client_member
      on client_member.id = assignment.client_membership_id
      and client_member.user_id = p_actor
      and client_member.status = 'active'
    left join public.fulfillment_client_entitlements entitlement
      on entitlement.client_tenant_id = client_member.client_tenant_id
      and entitlement.status = 'active'
    where assignment.location_id = p_location
      and assignment.status = 'active'
      and assignment.role = any(p_roles)
      and (provider.id is not null or entitlement.client_tenant_id is not null)
  ) or (app_private.is_fulfillment_platform_admin(p_actor) and exists (
    select 1 from public.fulfillment_locations location
    where location.id = p_location and location.status = 'active'
      and (app_private.has_fulfillment_client_capability(p_actor, location.client_tenant_id, 'client.settings.manage')
        or app_private.has_fulfillment_provider_capability(p_actor, location.provider_id, 'provider.facilities.manage'))
  ))
$$;
-- source: supabase/migrations/20260914193000_fulfillment_operations_access.sql


create or replace function app_private.require_fulfillment_workspace(p_tenant uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare workspace jsonb; begin
  select value into workspace from jsonb_array_elements(public.list_fulfillment_workspaces())
    where value->>'id'=p_tenant::text;
  if workspace is null then raise exception 'fulfillment_access_denied' using errcode='42501'; end if;
  return workspace;
end $$;
-- source: supabase/migrations/20260915153000_fulfillment_payment_hardware.sql


create or replace function public.activate_pos_reader_registration(p_client uuid,p_provider uuid,p_capability uuid,p_location uuid,p_register uuid,p_device_id text,p_model text,p_actor uuid,p_evidence jsonb)
returns jsonb language plpgsql security definer set search_path=''
as $$declare cap public.pos_hardware_capabilities;row public.pos_reader_registrations;begin
 if auth.role()<>'service_role' then raise exception 'service_role_required' using errcode='42501';end if;
 select * into cap from public.pos_hardware_capabilities where id=p_capability and client_tenant_id=p_client and payment_provider_id=p_provider and status='enabled';
 if cap.id is null or not app_private.has_fulfillment_client_capability(p_actor,p_client,'client.pos.manage') or nullif(btrim(p_device_id),'') is null or p_model<>cap.model or jsonb_typeof(p_evidence)<>'object'
  or not exists(select 1 from public.fulfillment_locations where id=p_location and client_tenant_id=p_client and status='active')
  or (p_register is not null and not exists(select 1 from public.pos_registers where id=p_register and client_tenant_id=p_client and location_id=p_location and status='active')) then raise exception 'pos_reader_registration_invalid' using errcode='23514';end if;
 insert into public.pos_reader_registrations(client_tenant_id,payment_provider_id,capability_id,location_id,register_id,provider_device_id,model,registered_by,provider_evidence)
 values(p_client,p_provider,p_capability,p_location,p_register,btrim(p_device_id),p_model,p_actor,p_evidence) returning * into row;
 return jsonb_build_object('reader_registration_id',row.id,'status',row.status,'version',row.version);end$$;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql


create or replace function public.assign_pos_register(p_register uuid,p_membership uuid,p_role text,p_status text,p_expected_version integer,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();register public.pos_registers;member public.fulfillment_client_members;row public.pos_register_assignments;payload jsonb;replay jsonb;result jsonb;begin
 select * into register from public.pos_registers where id=p_register;select * into member from public.fulfillment_client_members where id=p_membership;
 if register.id is null or member.client_tenant_id is distinct from register.client_tenant_id or member.status<>'active' or p_role not in('operator','manager') or p_status not in('active','disabled') then raise exception 'pos_assignment_invalid' using errcode='22023';end if;
 if not app_private.has_fulfillment_client_capability(actor,register.client_tenant_id,'client.pos.manage') then raise exception 'pos_manage_required' using errcode='42501';end if;
 payload:=jsonb_build_object('register',p_register,'membership',p_membership,'role',p_role,'status',p_status,'expected_version',p_expected_version);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'assign_pos_register',payload);if replay is not null then return replay;end if;
 select * into row from public.pos_register_assignments where register_id=p_register and client_membership_id=p_membership for update;
 if row.id is null then if p_expected_version is not null then raise exception 'pos_assignment_changed' using errcode='40001';end if;
  insert into public.pos_register_assignments(register_id,client_membership_id,role,status) values(p_register,p_membership,p_role,p_status) returning * into row;
 else if row.version is distinct from p_expected_version then raise exception 'pos_assignment_changed' using errcode='40001';end if;
  update public.pos_register_assignments set role=p_role,status=p_status,version=version+1,updated_at=now() where id=row.id returning * into row;end if;
 result:=jsonb_build_object('assignment_id',row.id,'status',row.status,'version',row.version);return app_private.finish_fulfillment_access_request(actor,p_request,'assign_pos_register',payload,result);end$$;
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql


create or replace function public.configure_fulfillment_provider_profile(p_provider uuid,p_display_name text,p_support_email text,p_logo_url text,p_accent_color text,p_expected_version integer,p_request uuid) returns jsonb language plpgsql security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();row public.fulfillment_provider_profiles;payload jsonb;replay jsonb;result jsonb;begin
 if not app_private.has_fulfillment_provider_capability(actor,p_provider,'provider.staff.manage') then raise exception 'fulfillment_provider_profile_manage_required' using errcode='42501';end if;
 payload:=jsonb_build_object('provider',p_provider,'display_name',btrim(p_display_name),'support_email',lower(nullif(btrim(p_support_email),'')),'logo_url',nullif(btrim(p_logo_url),''),'accent_color',nullif(btrim(p_accent_color),''),'expected_version',p_expected_version);replay:=app_private.begin_fulfillment_access_request(actor,p_request,'configure_provider_profile',payload);if replay is not null then return replay;end if;
 select * into row from public.fulfillment_provider_profiles where provider_id=p_provider for update;
 if row.provider_id is null then if p_expected_version is not null then raise exception 'fulfillment_provider_profile_changed' using errcode='40001';end if;insert into public.fulfillment_provider_profiles(provider_id,display_name,support_email,logo_url,accent_color,updated_by) values(p_provider,btrim(p_display_name),lower(nullif(btrim(p_support_email),'')),nullif(btrim(p_logo_url),''),nullif(btrim(p_accent_color),''),actor) returning * into row;
 else if row.version is distinct from p_expected_version then raise exception 'fulfillment_provider_profile_changed' using errcode='40001';end if;update public.fulfillment_provider_profiles set display_name=btrim(p_display_name),support_email=lower(nullif(btrim(p_support_email),'')),logo_url=nullif(btrim(p_logo_url),''),accent_color=nullif(btrim(p_accent_color),''),status='draft',version=version+1,updated_by=actor,updated_at=now() where provider_id=p_provider returning * into row;end if;
 result:=jsonb_build_object('provider_id',row.provider_id,'status',row.status,'version',row.version);return app_private.finish_fulfillment_access_request(actor,p_request,'configure_provider_profile',payload,result);end$$;
-- source: supabase/migrations/20260915153000_fulfillment_payment_hardware.sql


create or replace function public.configure_pos_hardware_capability(p_client uuid,p_provider uuid,p_capability text,p_status text,p_expected_version integer,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();provider public.payment_providers;row public.pos_hardware_capabilities;chosen_model text;payload jsonb;replay jsonb;result jsonb;begin
 if not app_private.has_fulfillment_client_capability(actor,p_client,'client.pos.manage') then raise exception 'pos_hardware_manage_required' using errcode='42501';end if;
 select * into provider from public.payment_providers where id=p_provider and tenant_id=p_client and status='active' and onboarding_status='connected' and health_status='healthy' and deleted_at is null;
 if provider.id is null or p_status not in('enabled','disabled') or p_capability not in('square_terminal','stripe_internet_reader','square_tap_to_pay','stripe_tap_to_pay') then raise exception 'pos_hardware_configuration_invalid' using errcode='22023';end if;
 if p_capability='square_terminal' and provider.provider_type='square' then chosen_model:='square_terminal';elsif p_capability='stripe_internet_reader' and provider.provider_type in('stripe_connect','stripe_direct') then chosen_model:='bbpos_wisepos_e';elsif p_capability in('square_tap_to_pay','stripe_tap_to_pay') then chosen_model:='device_runtime_eligibility_required';if p_status='enabled' then raise exception 'pos_tap_to_pay_release_required' using errcode='42501';end if;else raise exception 'pos_hardware_provider_mismatch' using errcode='23514';end if;
 payload:=jsonb_build_object('client',p_client,'provider',p_provider,'capability',p_capability,'status',p_status,'expected_version',p_expected_version);replay:=app_private.begin_fulfillment_access_request(actor,p_request,'configure_pos_hardware',payload);if replay is not null then return replay;end if;
 select * into row from public.pos_hardware_capabilities where client_tenant_id=p_client and payment_provider_id=p_provider and capability=p_capability for update;
 if row.id is null then if p_expected_version is not null then raise exception 'pos_hardware_configuration_changed' using errcode='40001';end if;insert into public.pos_hardware_capabilities(client_tenant_id,payment_provider_id,capability,model,status,configured_by) values(p_client,p_provider,p_capability,chosen_model,p_status,actor) returning * into row;
 else if row.version is distinct from p_expected_version then raise exception 'pos_hardware_configuration_changed' using errcode='40001';end if;update public.pos_hardware_capabilities set status=p_status,model=chosen_model,version=version+1,configured_by=actor,updated_at=now() where id=row.id returning * into row;end if;
 result:=jsonb_build_object('capability_id',row.id,'capability',row.capability,'model',row.model,'status',row.status,'version',row.version);return app_private.finish_fulfillment_access_request(actor,p_request,'configure_pos_hardware',payload,result);end$$;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql


create or replace function public.configure_pos_tax_coverage(p_client uuid,p_region text,p_status text,p_expected_version integer,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();row public.pos_tax_coverages;payload jsonb;replay jsonb;result jsonb;begin
 if not app_private.has_fulfillment_client_capability(actor,p_client,'client.pos.manage') then raise exception 'pos_manage_required' using errcode='42501';end if;
 if p_region!~'^[A-Z]{2}$' or p_status not in('active','disabled') then raise exception 'pos_tax_coverage_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('client',p_client,'region',p_region,'status',p_status,'expected_version',p_expected_version);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'configure_pos_tax',payload);if replay is not null then return replay;end if;
 select * into row from public.pos_tax_coverages where client_tenant_id=p_client and country_code='US' and region=p_region for update;
 if row.id is null then if p_expected_version is not null then raise exception 'pos_tax_coverage_changed' using errcode='40001';end if;
  insert into public.pos_tax_coverages(client_tenant_id,country_code,region,status,created_by) values(p_client,'US',p_region,p_status,actor) returning * into row;
 else if p_expected_version is distinct from row.version then raise exception 'pos_tax_coverage_changed' using errcode='40001';end if;
  update public.pos_tax_coverages set status=p_status,version=version+1,updated_at=now() where id=row.id returning * into row;end if;
 result:=jsonb_build_object('coverage_id',row.id,'status',row.status,'version',row.version);return app_private.finish_fulfillment_access_request(actor,p_request,'configure_pos_tax',payload,result);end$$;
-- source: supabase/migrations/20260915122853_fulfillment_locations_and_sku_mappings.sql


create or replace function public.create_fulfillment_location(
  p_scope_kind text, p_provider uuid, p_client_tenant uuid, p_kind text, p_code text,
  p_name text, p_timezone text, p_address jsonb, p_request uuid
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor(); payload jsonb; replay jsonb;
  address public.fulfillment_location_addresses; location public.fulfillment_locations; result jsonb;
begin
  if p_scope_kind not in ('provider','client')
    or (p_scope_kind = 'provider' and (p_provider is null or p_client_tenant is not null or p_kind <> 'warehouse'))
    or (p_scope_kind = 'client' and (p_client_tenant is null or p_provider is not null or p_kind not in ('store','rep'))) then
    raise exception 'fulfillment_location_scope_invalid' using errcode = '22023';
  end if;
  if p_scope_kind = 'provider' and not app_private.is_fulfillment_provider_manager(actor, p_provider) then
    raise exception 'fulfillment_provider_manager_required' using errcode = '42501';
  end if;
  if p_scope_kind = 'provider' and not exists(
    select 1 from public.fulfillment_provider_accounts provider join public.tenants tenant on tenant.id=provider.operator_tenant_id
    where provider.id=p_provider and provider.status='active' and tenant.status='active' and tenant.deleted_at is null
  ) then raise exception 'fulfillment_provider_unavailable' using errcode='23514'; end if;
  if p_scope_kind = 'client' and not app_private.has_fulfillment_client_capability(actor, p_client_tenant, 'client.settings.manage') then
    raise exception 'fulfillment_client_settings_required' using errcode = '42501';
  end if;
  if not exists(select 1 from pg_catalog.pg_timezone_names zone where zone.name = p_timezone)
    or p_address is null or jsonb_typeof(p_address) <> 'object'
    or nullif(btrim(p_address->>'name'),'') is null or nullif(btrim(p_address->>'line1'),'') is null
    or nullif(btrim(p_address->>'city'),'') is null or nullif(btrim(p_address->>'region'),'') is null
    or nullif(btrim(p_address->>'postal_code'),'') is null or coalesce(p_address->>'country_code','US') <> 'US'
    or upper(btrim(p_code)) !~ '^[A-Z0-9][A-Z0-9._-]{0,31}$'
    or char_length(btrim(p_name)) not between 2 and 120 then
    raise exception 'fulfillment_location_invalid' using errcode = '22023';
  end if;
  payload := jsonb_build_object('scope_kind',p_scope_kind,'provider_id',p_provider,'client_tenant_id',p_client_tenant,
    'kind',p_kind,'code',upper(btrim(p_code)),'name',btrim(p_name),'timezone',p_timezone,'address',p_address);
  replay := app_private.begin_fulfillment_access_request(actor,p_request,'create_location',payload);
  if replay is not null then return replay; end if;
  insert into public.fulfillment_location_addresses(name,line1,line2,city,region,postal_code,country_code)
  values (btrim(p_address->>'name'),btrim(p_address->>'line1'),nullif(btrim(p_address->>'line2'),''),
    btrim(p_address->>'city'),btrim(p_address->>'region'),btrim(p_address->>'postal_code'),'US') returning * into address;
  begin
    insert into public.fulfillment_locations(provider_id,client_tenant_id,kind,code,name,timezone,address_id,created_by)
    values(p_provider,p_client_tenant,p_kind,upper(btrim(p_code)),btrim(p_name),p_timezone,address.id,actor) returning * into location;
  exception when unique_violation then
    raise exception 'fulfillment_location_code_exists' using errcode = '23505';
  end;
  insert into public.fulfillment_access_audit(provider_id,client_tenant_id,actor_user_id,action,subject_id,metadata)
  values(p_provider,p_client_tenant,actor,'location_created',location.id,payload - 'address');
  result := jsonb_build_object('location_id',location.id,'status',location.status,'version',location.version);
  return app_private.finish_fulfillment_access_request(actor,p_request,'create_location',payload,result);
end
$$;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql


create or replace function public.create_pos_register(p_client uuid,p_location uuid,p_code text,p_name text,p_accepts_cash boolean,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();row public.pos_registers;payload jsonb;replay jsonb;result jsonb;begin
 if not app_private.has_fulfillment_client_capability(actor,p_client,'client.pos.manage') then raise exception 'pos_manage_required' using errcode='42501';end if;
 if not exists(select 1 from public.fulfillment_locations where id=p_location and client_tenant_id=p_client and status='active') or nullif(btrim(p_code),'') is null or nullif(btrim(p_name),'') is null then raise exception 'pos_register_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('client',p_client,'location',p_location,'code',p_code,'name',p_name,'accepts_cash',p_accepts_cash);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'create_pos_register',payload);if replay is not null then return replay;end if;
 insert into public.pos_registers(client_tenant_id,location_id,code,name,accepts_cash,created_by) values(p_client,p_location,upper(btrim(p_code)),btrim(p_name),p_accepts_cash,actor) returning * into row;
 result:=jsonb_build_object('register_id',row.id,'status',row.status,'version',row.version);return app_private.finish_fulfillment_access_request(actor,p_request,'create_pos_register',payload,result);end$$;
-- source: supabase/migrations/20260915122853_fulfillment_locations_and_sku_mappings.sql


create or replace function public.decide_fulfillment_sku_mapping(
  p_mapping uuid, p_status text, p_expected_version integer, p_request uuid
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor uuid:=app_private.require_fulfillment_actor(); payload jsonb; replay jsonb;
  mapping public.fulfillment_sku_mappings; result jsonb;
begin
  select * into mapping from public.fulfillment_sku_mappings where id=p_mapping for update;
  if not found or p_status not in ('active','rejected','disabled') then
    raise exception 'fulfillment_sku_decision_invalid' using errcode='22023';
  end if;
  if not app_private.has_fulfillment_client_capability(actor,mapping.client_tenant_id,'client.catalog.manage') then
    raise exception 'fulfillment_client_catalog_required' using errcode='42501';
  end if;
  perform app_private.require_active_fulfillment_relationship(mapping.relationship_id,mapping.provider_id,mapping.client_tenant_id,null);
  if mapping.version is distinct from p_expected_version
    or (mapping.status <> 'requested' and not (mapping.status='active' and p_status='disabled')) then
    raise exception 'fulfillment_sku_mapping_changed' using errcode='40001';
  end if;
  payload:=jsonb_build_object('mapping_id',p_mapping,'status',p_status,'expected_version',p_expected_version);
  replay:=app_private.begin_fulfillment_access_request(actor,p_request,'decide_sku_mapping',payload);
  if replay is not null then return replay; end if;
  update public.fulfillment_sku_mappings set status=p_status,version=version+1,decided_by=actor,decided_at=now(),updated_at=now()
    where id=mapping.id returning * into mapping;
  insert into public.fulfillment_access_audit(provider_id,client_tenant_id,actor_user_id,action,subject_id,metadata)
  values(mapping.provider_id,mapping.client_tenant_id,actor,'sku_mapping_decided',mapping.id,jsonb_build_object('status',p_status));
  result:=jsonb_build_object('mapping_id',mapping.id,'status',mapping.status,'version',mapping.version);
  return app_private.finish_fulfillment_access_request(actor,p_request,'decide_sku_mapping',payload,result);
end
$$;
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql


create or replace function public.initialize_fulfillment_batch_stock(
 p_owner_tenant uuid,p_custodian_provider uuid,p_location uuid,p_batch uuid,p_request uuid
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare actor uuid:=app_private.require_fulfillment_actor(); payload jsonb; replay jsonb; batch public.batches;
 quantity integer; result jsonb; provider_tenant uuid;
begin
 perform app_private.validate_fulfillment_stock_location(p_owner_tenant,p_custodian_provider,p_location);
 select * into batch from public.batches where id=p_batch and tenant_id=p_owner_tenant and deleted_at is null for update;
 if not found then raise exception 'fulfillment_batch_invalid' using errcode='22023'; end if;
 if p_custodian_provider is null then
   if not app_private.has_fulfillment_client_capability(actor,p_owner_tenant,'client.stock.adjust') then
     raise exception 'fulfillment_client_stock_required' using errcode='42501'; end if;
 else
   select operator_tenant_id into provider_tenant from public.fulfillment_provider_accounts where id=p_custodian_provider;
   if p_owner_tenant=provider_tenant then
     if not app_private.is_fulfillment_provider_manager(actor,p_custodian_provider) then raise exception 'fulfillment_provider_manager_required' using errcode='42501'; end if;
   elsif not app_private.has_fulfillment_client_capability(actor,p_owner_tenant,'client.stock.adjust') then
     raise exception 'fulfillment_client_stock_required' using errcode='42501';
   end if;
 end if;
 select batch.quantity_available+coalesce((select sum(reservation.quantity)::integer
   from public.order_inventory_reservations reservation where reservation.batch_id=batch.id
     and reservation.status in('reserved','allocated')),0) into quantity;
 payload:=jsonb_build_object('owner_tenant_id',p_owner_tenant,'custodian_provider_id',p_custodian_provider,
   'location_id',p_location,'batch_id',p_batch,'quantity',quantity);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'initialize_batch_stock',payload);
 if replay is not null then return replay; end if;
 if quantity<=0 or exists(select 1 from public.fulfillment_stock_ledger where batch_id=p_batch) then
   raise exception 'fulfillment_batch_stock_initialized_or_empty' using errcode='23514'; end if;
 perform app_private.apply_fulfillment_stock_delta(p_owner_tenant,p_custodian_provider,p_location,p_batch,quantity,
   'opening_balance','batch',p_batch,p_request,actor);
 result:=jsonb_build_object('batch_id',p_batch,'quantity_on_hand',quantity);
 return app_private.finish_fulfillment_access_request(actor,p_request,'initialize_batch_stock',payload,result);
end $$;
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create or replace function public.invite_fulfillment_staff(
  p_scope_kind text, p_provider uuid, p_client_tenant uuid, p_email text, p_role text,
  p_expires_at timestamptz, p_request uuid
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor(); normalized_email text := lower(btrim(p_email));
  payload jsonb; replay jsonb; invitation public.fulfillment_staff_invitations; result jsonb;
begin
  if p_expires_at <= now() or p_expires_at > now() + interval '30 days' then
    raise exception 'fulfillment_invitation_invalid' using errcode = '22023';
  end if;
  if p_scope_kind = 'provider' then
    if p_client_tenant is not null or p_role not in ('provider_manager','warehouse_staff','viewer')
      or not app_private.is_fulfillment_provider_manager(actor, p_provider) then
      raise exception 'fulfillment_provider_manager_required' using errcode = '42501';
    end if;
  elsif p_scope_kind = 'client' then
    if p_provider is not null or p_role not in ('client_owner','client_manager','salesperson','pos_employee','viewer')
      or not app_private.can_manage_fulfillment_client_staff(actor, p_client_tenant, p_role)
      or not exists(select 1 from public.fulfillment_client_entitlements where client_tenant_id = p_client_tenant and status = 'active') then
      raise exception 'fulfillment_client_staff_manager_required' using errcode = '42501';
    end if;
  else raise exception 'fulfillment_invitation_invalid' using errcode = '22023'; end if;
  payload := jsonb_build_object('scope_kind', p_scope_kind, 'provider_id', p_provider,
    'client_tenant_id', p_client_tenant, 'email', normalized_email, 'role', p_role, 'expires_at', p_expires_at);
  replay := app_private.begin_fulfillment_access_request(actor, p_request, 'invite_staff', payload);
  if replay is not null then return replay; end if;
  begin
    insert into public.fulfillment_staff_invitations(scope_kind, provider_id, client_tenant_id, invited_email,
      role, invited_by, expires_at)
    values (p_scope_kind, p_provider, p_client_tenant, normalized_email, p_role, actor, p_expires_at)
    returning * into invitation;
  exception when unique_violation then
    raise exception 'fulfillment_invitation_exists' using errcode = '23505';
  end;
  insert into public.fulfillment_access_audit(provider_id, client_tenant_id, actor_user_id, action, subject_id,
    metadata) values (p_provider, p_client_tenant, actor, 'staff_invited', invitation.id,
      jsonb_build_object('scope_kind', p_scope_kind, 'role', p_role));
  result := jsonb_build_object('invitation_id', invitation.id, 'status', invitation.status,
    'version', invitation.version, 'expires_at', invitation.expires_at);
  return app_private.finish_fulfillment_access_request(actor, p_request, 'invite_staff', payload, result);
end
$$;
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql


create or replace function public.link_fulfillment_order_workflow(
 p_client_tenant uuid,p_retail_order uuid,p_workflow text,p_provider uuid,p_relationship uuid,p_wholesale_order uuid,
 p_fulfillment_operation uuid,p_split_group uuid,p_source_location uuid,p_fulfillment_method text,p_request uuid
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare actor uuid:=app_private.require_fulfillment_actor();payload jsonb;replay jsonb;retail public.orders;wholesale public.orders;
 provider_tenant uuid;location public.fulfillment_locations;link public.fulfillment_linked_orders;hold text;result jsonb;
begin
 if not app_private.has_fulfillment_client_capability(actor,p_client_tenant,'client.orders.create') then raise exception 'fulfillment_client_order_create_required' using errcode='42501'; end if;
 select * into retail from public.orders where id=p_retail_order and tenant_id=p_client_tenant and currency='USD' and deleted_at is null;
 select * into location from public.fulfillment_locations where id=p_source_location and status='active';
 if retail.id is null or location.id is null or p_workflow not in('local','client_warehouse','supplier_owned') or p_fulfillment_method not in('local_handover','shipment') then raise exception 'fulfillment_link_invalid' using errcode='22023'; end if;
 if p_split_group is not null and not exists(select 1 from public.fulfillment_order_split_members member join public.fulfillment_order_split_groups split on split.id=member.split_group_id
   where member.split_group_id=p_split_group and member.order_id=p_retail_order and member.stock_source_location_id=p_source_location
    and member.fulfillment_method=p_fulfillment_method and split.client_tenant_id=p_client_tenant and split.status='confirmed') then raise exception 'fulfillment_split_binding_invalid' using errcode='23514'; end if;
 if p_workflow='local' then
  if p_provider is not null or p_relationship is not null or p_wholesale_order is not null or p_fulfillment_operation is not null or location.client_tenant_id is distinct from p_client_tenant then raise exception 'fulfillment_local_workflow_invalid' using errcode='22023'; end if;
 else
  perform app_private.require_active_fulfillment_relationship(p_relationship,p_provider,p_client_tenant,case when p_workflow='supplier_owned' then 'wholesale' else 'fulfillment' end);
  if location.provider_id is distinct from p_provider then raise exception 'fulfillment_provider_source_invalid' using errcode='23514'; end if;
  if p_workflow='client_warehouse' and p_wholesale_order is not null then raise exception 'fulfillment_client_warehouse_invalid' using errcode='22023'; end if;
  if p_workflow='supplier_owned' then
   select operator_tenant_id into provider_tenant from public.fulfillment_provider_accounts where id=p_provider;
   select * into wholesale from public.orders where id=p_wholesale_order and tenant_id=provider_tenant and currency='USD' and deleted_at is null;
   if wholesale.id is null or exists(select 1 from public.order_items retail_item where retail_item.order_id=retail.id and not exists(
     select 1 from public.fulfillment_sku_mappings mapping join public.order_items wholesale_item on wholesale_item.order_id=wholesale.id
      and wholesale_item.variant_id=mapping.provider_variant_id and wholesale_item.quantity>=retail_item.quantity
     where mapping.relationship_id=p_relationship and mapping.status='active' and mapping.client_variant_id=retail_item.variant_id))
   then raise exception 'fulfillment_supplier_mapping_required' using errcode='23514'; end if;
  end if;
  if p_workflow='client_warehouse' and p_fulfillment_operation is not null and not exists(
    select 1 from public.tenant_managed_fulfillment_work_orders operation
    where operation.id=p_fulfillment_operation and operation.tenant_id=p_client_tenant and operation.order_id=p_retail_order
  ) then raise exception 'fulfillment_operation_binding_invalid' using errcode='23514'; end if;
 end if;
 hold:=case when retail.payment_status<>'paid' then 'payment_review'
   when p_workflow='supplier_owned' and wholesale.payment_status<>'paid' then 'procurement_review'
   when not app_private.fulfillment_source_matches_order(retail.id,location.id) then 'stock_mismatch' end;
 payload:=jsonb_build_object('client_tenant_id',p_client_tenant,'retail_order_id',p_retail_order,'workflow',p_workflow,'provider_id',p_provider,
  'relationship_id',p_relationship,'wholesale_order_id',p_wholesale_order,'fulfillment_operation_id',p_fulfillment_operation,
  'split_group_id',p_split_group,'source_location_id',p_source_location,'fulfillment_method',p_fulfillment_method);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'link_order_workflow',payload);if replay is not null then return replay;end if;
 insert into public.fulfillment_linked_orders(client_tenant_id,provider_id,relationship_id,retail_order_id,wholesale_order_id,
  fulfillment_operation_id,split_group_id,stock_source_location_id,fulfillment_method,workflow,status,hold_code,created_by)
 values(p_client_tenant,p_provider,p_relationship,p_retail_order,p_wholesale_order,p_fulfillment_operation,p_split_group,p_source_location,
  p_fulfillment_method,p_workflow,case when hold is null then 'active' else 'review_required' end,hold,actor) returning * into link;
 insert into public.fulfillment_order_obligations(linked_order_id,obligation_kind,source_order_id,amount_cents,status) values
  (link.id,'retail_revenue',retail.id,retail.total_cents,case when retail.payment_status='paid' then 'provider_observed' else 'pending' end),
  (link.id,'fulfillment_fee',null,null,'unpriced');
 if wholesale.id is not null then insert into public.fulfillment_order_obligations(linked_order_id,obligation_kind,source_order_id,amount_cents,status)
  values(link.id,'procurement',wholesale.id,wholesale.total_cents,case when wholesale.payment_status='paid' then 'provider_observed' else 'pending' end);end if;
 insert into public.fulfillment_linked_order_events(linked_order_id,event_type,to_status,to_version,actor_user_id,request_id,evidence)
 values(link.id,'linked',link.status,link.version,actor,p_request,jsonb_build_object('workflow',p_workflow,'hold_code',hold));
 result:=jsonb_build_object('linked_order_id',link.id,'status',link.status,'hold_code',link.hold_code,'version',link.version);
 return app_private.finish_fulfillment_access_request(actor,p_request,'link_order_workflow',payload,result);
end $$;
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create or replace function public.link_fulfillment_purchasing_account(
  p_relationship uuid, p_purchasing_account uuid, p_request uuid
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor(); payload jsonb; replay jsonb;
  relationship public.fulfillment_client_relationships; provider public.fulfillment_provider_accounts; result jsonb;
begin
  select * into relationship from public.fulfillment_client_relationships where id = p_relationship;
  if not found or relationship.status <> 'active'
    or not app_private.is_fulfillment_provider_manager(actor, relationship.provider_id)
    or not exists(select 1 from public.fulfillment_client_services service
      where service.relationship_id = relationship.id and service.service_key = 'wholesale' and service.status = 'enabled') then
    raise exception 'fulfillment_purchasing_link_denied' using errcode = '42501';
  end if;
  select * into provider from public.fulfillment_provider_accounts where id = relationship.provider_id and status = 'active';
  if not exists(select 1 from public.bulk_buyer_accounts account
    where account.id = p_purchasing_account and account.tenant_id = provider.operator_tenant_id) then
    raise exception 'fulfillment_purchasing_account_invalid' using errcode = '23514';
  end if;
  payload := jsonb_build_object('relationship_id', p_relationship, 'purchasing_account_id', p_purchasing_account);
  replay := app_private.begin_fulfillment_access_request(actor, p_request, 'link_purchasing_account', payload);
  if replay is not null then return replay; end if;
  begin
    insert into public.fulfillment_client_purchasing_links(relationship_id, provider_id, provider_tenant_id,
      client_tenant_id, purchasing_account_id, linked_by)
    values (relationship.id, relationship.provider_id, provider.operator_tenant_id,
      relationship.client_tenant_id, p_purchasing_account, actor);
  exception when unique_violation then
    raise exception 'fulfillment_purchasing_account_already_linked' using errcode = '23505';
  end;
  insert into public.fulfillment_access_audit(provider_id, client_tenant_id, actor_user_id, action, subject_id)
  values (relationship.provider_id, relationship.client_tenant_id, actor, 'purchasing_account_linked', p_purchasing_account);
  result := jsonb_build_object('relationship_id', relationship.id, 'purchasing_account_id', p_purchasing_account);
  return app_private.finish_fulfillment_access_request(actor, p_request, 'link_purchasing_account', payload, result);
end
$$;
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql


create or replace function public.open_fulfillment_provider_support_case(p_provider uuid,p_client uuid,p_category text,p_subject text,p_description text,p_request uuid) returns jsonb language plpgsql security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();row public.fulfillment_provider_support_cases;payload jsonb;replay jsonb;result jsonb;begin
 if not (app_private.has_fulfillment_provider_capability(actor,p_provider,'fulfillment.read') or (p_client is not null and app_private.has_fulfillment_client_capability(actor,p_client,'fulfillment.read') and exists(select 1 from public.fulfillment_client_relationships r where r.provider_id=p_provider and r.client_tenant_id=p_client and r.status='active'))) then raise exception 'fulfillment_provider_support_access_required' using errcode='42501';end if;
 if p_client is not null and not exists(select 1 from public.fulfillment_client_relationships r where r.provider_id=p_provider and r.client_tenant_id=p_client and r.status='active') then raise exception 'fulfillment_provider_support_scope_invalid' using errcode='23514';end if;
 payload:=jsonb_build_object('provider',p_provider,'client',p_client,'category',p_category,'subject',btrim(p_subject),'description',btrim(p_description));replay:=app_private.begin_fulfillment_access_request(actor,p_request,'open_provider_support_case',payload);if replay is not null then return replay;end if;insert into public.fulfillment_provider_support_cases(provider_id,client_tenant_id,opened_by,category,subject,description) values(p_provider,p_client,actor,p_category,btrim(p_subject),btrim(p_description)) returning * into row;result:=jsonb_build_object('case_id',row.id,'status',row.status,'version',row.version);return app_private.finish_fulfillment_access_request(actor,p_request,'open_provider_support_case',payload,result);end$$;
-- source: supabase/migrations/20260915122853_fulfillment_locations_and_sku_mappings.sql


create or replace function public.propose_fulfillment_sku_mapping(
  p_relationship uuid, p_provider_variant uuid, p_client_variant uuid, p_request uuid
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor uuid:=app_private.require_fulfillment_actor(); payload jsonb; replay jsonb;
  relationship public.fulfillment_client_relationships; provider_tenant uuid; mapping public.fulfillment_sku_mappings; result jsonb;
begin
  select * into relationship from public.fulfillment_client_relationships where id=p_relationship;
  if not found then raise exception 'fulfillment_relationship_required' using errcode='42501'; end if;
  perform app_private.require_active_fulfillment_relationship(relationship.id,relationship.provider_id,relationship.client_tenant_id,null);
  if not app_private.is_fulfillment_provider_manager(actor,relationship.provider_id) then
    raise exception 'fulfillment_provider_manager_required' using errcode='42501';
  end if;
  select operator_tenant_id into provider_tenant from public.fulfillment_provider_accounts where id=relationship.provider_id;
  if not exists(select 1 from public.product_variants variant where variant.id=p_provider_variant and variant.tenant_id=provider_tenant and variant.status='active' and variant.deleted_at is null)
    or not exists(select 1 from public.product_variants variant where variant.id=p_client_variant and variant.tenant_id=relationship.client_tenant_id and variant.status='active' and variant.deleted_at is null) then
    raise exception 'fulfillment_sku_variant_invalid' using errcode='22023';
  end if;
  payload:=jsonb_build_object('relationship_id',p_relationship,'provider_variant_id',p_provider_variant,'client_variant_id',p_client_variant);
  replay:=app_private.begin_fulfillment_access_request(actor,p_request,'propose_sku_mapping',payload);
  if replay is not null then return replay; end if;
  begin
    insert into public.fulfillment_sku_mappings(relationship_id,provider_id,client_tenant_id,provider_variant_id,client_variant_id,proposed_by)
    values(relationship.id,relationship.provider_id,relationship.client_tenant_id,p_provider_variant,p_client_variant,actor)
    returning * into mapping;
  exception when unique_violation then raise exception 'fulfillment_sku_mapping_exists' using errcode='23505'; end;
  insert into public.fulfillment_access_audit(provider_id,client_tenant_id,actor_user_id,action,subject_id,metadata)
  values(relationship.provider_id,relationship.client_tenant_id,actor,'sku_mapping_proposed',mapping.id,payload);
  result:=jsonb_build_object('mapping_id',mapping.id,'status',mapping.status,'version',mapping.version);
  return app_private.finish_fulfillment_access_request(actor,p_request,'propose_sku_mapping',payload,result);
end
$$;
-- source: supabase/migrations/20260916031000_fulfillment_order_attribution.sql



-- Existing manager-scoped roster includes permanent individual attribution.
create or replace function public.read_fulfillment_access_management(p_provider uuid, p_client_tenant uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor();
begin
  if (p_provider is null) = (p_client_tenant is null) then
    raise exception 'fulfillment_management_scope_invalid' using errcode = '22023';
  end if;
  if p_provider is not null and not app_private.is_fulfillment_provider_manager(actor, p_provider) then
    raise exception 'fulfillment_provider_manager_required' using errcode = '42501';
  end if;
  if p_client_tenant is not null and not app_private.is_fulfillment_client_manager(actor, p_client_tenant) then
    raise exception 'fulfillment_client_staff_manager_required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'scope_kind', case when p_provider is not null then 'provider' else 'client' end,
    'scope_id', coalesce(p_provider, p_client_tenant),
    'scope_name', case when p_provider is not null then (
      select tenant.name from public.fulfillment_provider_accounts provider
      join public.tenants tenant on tenant.id = provider.operator_tenant_id where provider.id = p_provider
    ) else (select tenant.name from public.tenants tenant where tenant.id = p_client_tenant) end,
    'members', coalesce((
      select jsonb_agg(to_jsonb(item) order by item.email, item.id) from (
        select member.id, member.user_id, auth_user.email, member.role, member.status, member.version,
          (select code from public.fulfillment_user_codes where user_id=member.user_id) as user_code
        from public.fulfillment_provider_members member join auth.users auth_user on auth_user.id = member.user_id
        where p_provider is not null and member.provider_id = p_provider
        union all
        select member.id, member.user_id, auth_user.email, member.role, member.status, member.version,
          (select code from public.fulfillment_user_codes where user_id=member.user_id) as user_code
        from public.fulfillment_client_members member join auth.users auth_user on auth_user.id = member.user_id
        where p_client_tenant is not null and member.client_tenant_id = p_client_tenant
      ) item
    ), '[]'::jsonb),
    'invitations', coalesce((
      select jsonb_agg(jsonb_build_object('id', invitation.id, 'email', invitation.invited_email,
        'role', invitation.role, 'status', invitation.status, 'version', invitation.version,
        'expires_at', invitation.expires_at, 'delivery_status', email_event.status)
        order by invitation.created_at desc, invitation.id)
      from public.fulfillment_staff_invitations invitation
      left join public.email_events email_event on email_event.id = invitation.email_event_id
      where (p_provider is not null and invitation.provider_id = p_provider)
        or (p_client_tenant is not null and invitation.client_tenant_id = p_client_tenant)
    ), '[]'::jsonb),
    'relationships', coalesce((
      select jsonb_agg(to_jsonb(item) order by item.workspace_name, item.id) from (
        select relationship.id, relationship.client_tenant_id scope_tenant_id, client_tenant.name workspace_name,
          relationship.status, relationship.version, provider.status provider_status,
          coalesce((select jsonb_agg(jsonb_build_object('service_key', service.service_key, 'status', service.status)
            order by service.service_key) from public.fulfillment_client_services service
            where service.relationship_id = relationship.id), '[]'::jsonb) services
        from public.fulfillment_client_relationships relationship
        join public.fulfillment_provider_accounts provider on provider.id = relationship.provider_id
        join public.tenants client_tenant on client_tenant.id = relationship.client_tenant_id
        where p_provider is not null and relationship.provider_id = p_provider
        union all
        select relationship.id, relationship.provider_id scope_tenant_id, provider_tenant.name workspace_name,
          relationship.status, relationship.version, provider.status provider_status,
          coalesce((select jsonb_agg(jsonb_build_object('service_key', service.service_key, 'status', service.status)
            order by service.service_key) from public.fulfillment_client_services service
            where service.relationship_id = relationship.id), '[]'::jsonb) services
        from public.fulfillment_client_relationships relationship
        join public.fulfillment_provider_accounts provider on provider.id = relationship.provider_id
        join public.tenants provider_tenant on provider_tenant.id = provider.operator_tenant_id
        where p_client_tenant is not null and relationship.client_tenant_id = p_client_tenant
      ) item
    ), '[]'::jsonb),
    'entitlement', case when p_client_tenant is null then null else (
      select to_jsonb(entitlement) - 'activated_by' from public.fulfillment_client_entitlements entitlement
      where entitlement.client_tenant_id = p_client_tenant
    ) end
  );
end
$$;
-- source: supabase/migrations/20260915122853_fulfillment_locations_and_sku_mappings.sql


create or replace function public.read_fulfillment_inventory_configuration(p_provider uuid, p_client_tenant uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare actor uuid:=app_private.require_fulfillment_actor();
begin
  if (p_provider is null)=(p_client_tenant is null) then raise exception 'fulfillment_inventory_scope_invalid' using errcode='22023'; end if;
  if p_provider is not null and not app_private.is_fulfillment_provider_manager(actor,p_provider) then
    raise exception 'fulfillment_provider_manager_required' using errcode='42501'; end if;
  if p_client_tenant is not null and not app_private.has_fulfillment_client_capability(actor,p_client_tenant,'client.settings.manage') then
    raise exception 'fulfillment_client_settings_required' using errcode='42501'; end if;
  return jsonb_build_object(
    'locations',coalesce((select jsonb_agg(to_jsonb(item) order by item.name,item.id) from (
      select location.id,case when location.provider_id is not null then 'provider' else 'client' end scope_kind,
        location.provider_id,location.client_tenant_id,location.kind,location.code,location.name,location.status,
        location.timezone,location.version,address.name address_name,address.city,address.region,address.country_code,
        coalesce((select jsonb_agg(jsonb_build_object('id',assignment.id,'membership_scope',assignment.membership_scope,
          'membership_id',coalesce(assignment.provider_membership_id,assignment.client_membership_id),'role',assignment.role,
          'status',assignment.status,'version',assignment.version) order by assignment.created_at,assignment.id)
          from public.fulfillment_location_assignments assignment where assignment.location_id=location.id),'[]'::jsonb) assignments
      from public.fulfillment_locations location join public.fulfillment_location_addresses address on address.id=location.address_id
      where (p_provider is not null and location.provider_id=p_provider)
        or (p_client_tenant is not null and location.client_tenant_id=p_client_tenant)
    ) item),'[]'::jsonb),
    'mappings',coalesce((select jsonb_agg(to_jsonb(item) order by item.updated_at desc,item.id) from (
      select mapping.id,mapping.relationship_id,mapping.provider_id,mapping.client_tenant_id,
        mapping.provider_variant_id,mapping.client_variant_id,provider_variant.sku provider_sku,client_variant.sku client_sku,
        mapping.status,mapping.version,mapping.updated_at
      from public.fulfillment_sku_mappings mapping
      join public.product_variants provider_variant on provider_variant.id=mapping.provider_variant_id
      join public.product_variants client_variant on client_variant.id=mapping.client_variant_id
      where (p_provider is not null and mapping.provider_id=p_provider)
        or (p_client_tenant is not null and mapping.client_tenant_id=p_client_tenant)
    ) item),'[]'::jsonb)
  );
end
$$;
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql


create or replace function public.read_fulfillment_linked_orders(p_client_tenant uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare actor uuid:=app_private.require_fulfillment_actor();begin
 if not app_private.has_fulfillment_client_capability(actor,p_client_tenant,'client.orders.read') then raise exception 'fulfillment_client_order_read_required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(to_jsonb(item) order by item.created_at desc,item.id) from(
  select link.id,link.retail_order_id,retail.order_number,link.wholesale_order_id,link.fulfillment_operation_id,link.split_group_id,
   link.stock_source_location_id,location.name source_name,link.fulfillment_method,link.workflow,link.status,link.hold_code,link.version,link.created_at,
   coalesce((select jsonb_agg(jsonb_build_object('kind',obligation.obligation_kind,'source_order_id',obligation.source_order_id,
    'amount_cents',obligation.amount_cents,'currency',obligation.currency,'status',obligation.status) order by obligation.obligation_kind)
    from public.fulfillment_order_obligations obligation where obligation.linked_order_id=link.id),'[]'::jsonb) obligations
  from public.fulfillment_linked_orders link join public.orders retail on retail.id=link.retail_order_id
  join public.fulfillment_locations location on location.id=link.stock_source_location_id where link.client_tenant_id=p_client_tenant
 )item),'[]'::jsonb);
end $$;
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql


create or replace function public.read_fulfillment_provider_readiness(p_provider uuid) returns jsonb language plpgsql stable security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();begin if not app_private.has_fulfillment_provider_capability(actor,p_provider,'fulfillment.read') then raise exception 'fulfillment_provider_readiness_access_required' using errcode='42501';end if;return jsonb_build_object(
 'profile',(select to_jsonb(x) from(select display_name,support_email,logo_url,accent_color,status,version from public.fulfillment_provider_profiles where provider_id=p_provider)x),
 'onboarding',(select to_jsonb(x) from(select stage,verification_status,operation_status,checklist,version from public.fulfillment_provider_onboarding where provider_id=p_provider)x),
 'software_entitlement',(select to_jsonb(x) from(select plan_key,status,billing_mode,automatic_billing_enabled,version from public.fulfillment_provider_software_entitlements where provider_id=p_provider)x),
 'support_cases',case when app_private.has_fulfillment_provider_capability(actor,p_provider,'provider.staff.manage') then coalesce((select jsonb_agg(to_jsonb(x) order by created_at desc) from(select id,client_tenant_id,category,subject,status,version,created_at from public.fulfillment_provider_support_cases where provider_id=p_provider limit 100)x),'[]'::jsonb) else '[]'::jsonb end,
 'exports',coalesce((select jsonb_agg(to_jsonb(x) order by created_at desc) from(select id,scope,status,format,expires_at,created_at from public.fulfillment_provider_export_requests where provider_id=p_provider and requested_by=actor limit 50)x),'[]'::jsonb),
 'recovery',coalesce((select jsonb_agg(to_jsonb(x) order by recorded_at desc) from(select event_type,status,recorded_at from public.fulfillment_provider_recovery_events where provider_id=p_provider limit 50)x),'[]'::jsonb));end$$;
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql


create or replace function public.read_fulfillment_stock_workspace(p_provider uuid,p_client_tenant uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare actor uuid:=app_private.require_fulfillment_actor();
begin
 if (p_provider is null)=(p_client_tenant is null) then raise exception 'fulfillment_inventory_scope_invalid' using errcode='22023'; end if;
 if p_provider is not null and not app_private.has_fulfillment_provider_capability(actor,p_provider,'fulfillment.read') then raise exception 'fulfillment_provider_read_required' using errcode='42501'; end if;
 if p_client_tenant is not null and not (app_private.has_fulfillment_client_capability(actor,p_client_tenant,'fulfillment.read') or app_private.has_fulfillment_client_capability(actor,p_client_tenant,'client.stock.read_assigned')) then raise exception 'fulfillment_client_read_required' using errcode='42501'; end if;
 return jsonb_build_object(
  'balances',coalesce((select jsonb_agg(to_jsonb(item) order by item.location_name,item.batch_id) from (
    select balance.id,balance.stock_owner_tenant_id,balance.custodian_provider_id,balance.location_id,location.name location_name,
      balance.batch_id,batch.lot_number,balance.quantity_on_hand,balance.version,
      batch.quantity_available+coalesce((select sum(reservation.quantity) from public.order_inventory_reservations reservation where reservation.batch_id=batch.id and reservation.status in('reserved','allocated')),0)::integer authoritative_on_hand
    from public.fulfillment_stock_balances balance join public.fulfillment_locations location on location.id=balance.location_id
    join public.batches batch on batch.id=balance.batch_id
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
end $$;
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql


create or replace function public.record_fulfillment_link_cancellation(p_link uuid,p_expected_version integer,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare actor uuid:=app_private.require_fulfillment_actor();link public.fulfillment_linked_orders;retail public.orders;payload jsonb;replay jsonb;result jsonb;prior_status text;
begin
 select * into link from public.fulfillment_linked_orders where id=p_link for update;
 if not found or link.version is distinct from p_expected_version or link.status='cancelled' then raise exception 'fulfillment_link_changed' using errcode='40001';end if;
 if not app_private.has_fulfillment_client_capability(actor,link.client_tenant_id,'client.orders.refund') then raise exception 'fulfillment_client_refund_required' using errcode='42501';end if;
 select * into retail from public.orders where id=link.retail_order_id;
 if retail.status not in('cancelled','refunded') then raise exception 'fulfillment_retail_cancellation_required' using errcode='23514';end if;
 payload:=jsonb_build_object('linked_order_id',p_link,'expected_version',p_expected_version);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'cancel_linked_order',payload);if replay is not null then return replay;end if;
 prior_status:=link.status;
 update public.fulfillment_linked_orders set status='cancelled',hold_code=null,version=version+1,updated_at=now() where id=link.id returning * into link;
 update public.fulfillment_order_obligations set status=case when obligation_kind='retail_revenue' and retail.payment_status<>'paid' then 'cancelled' else 'review_required' end,updated_at=now()
  where linked_order_id=link.id and obligation_kind='retail_revenue';
 insert into public.fulfillment_linked_order_events(linked_order_id,event_type,from_status,to_status,from_version,to_version,actor_user_id,request_id,evidence)
 values(link.id,'cancelled',prior_status,'cancelled',p_expected_version,link.version,actor,p_request,jsonb_build_object('retail_status',retail.status,'procurement_unchanged',true));
 result:=jsonb_build_object('linked_order_id',link.id,'status',link.status,'version',link.version,'procurement_unchanged',true);
 return app_private.finish_fulfillment_access_request(actor,p_request,'cancel_linked_order',payload,result);
end $$;
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql


create or replace function public.register_fulfillment_order_split(p_client_tenant uuid,p_orders jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare actor uuid:=app_private.require_fulfillment_actor();payload jsonb;replay jsonb;entry jsonb;customer_order public.orders;
 location public.fulfillment_locations;group_row public.fulfillment_order_split_groups;result jsonb;
begin
 if not app_private.has_fulfillment_client_capability(actor,p_client_tenant,'client.orders.create') then raise exception 'fulfillment_client_order_create_required' using errcode='42501'; end if;
 if jsonb_typeof(p_orders)<>'array' or jsonb_array_length(p_orders)<2 then raise exception 'fulfillment_split_requires_multiple_orders' using errcode='22023'; end if;
 if (select count(*) from jsonb_array_elements(p_orders))<>(select count(distinct value->>'order_id') from jsonb_array_elements(p_orders)) then raise exception 'fulfillment_split_duplicate_order' using errcode='22023'; end if;
 for entry in select value from jsonb_array_elements(p_orders) loop
  select * into customer_order from public.orders where id=(entry->>'order_id')::uuid and tenant_id=p_client_tenant and currency='USD' and deleted_at is null;
  select * into location from public.fulfillment_locations where id=(entry->>'stock_source_location_id')::uuid and status='active';
  if customer_order.id is null or location.id is null or entry->>'fulfillment_method' not in('local_handover','shipment')
    or not app_private.fulfillment_source_matches_order(customer_order.id,location.id) then raise exception 'fulfillment_split_order_invalid' using errcode='23514'; end if;
  if location.client_tenant_id is distinct from p_client_tenant and not exists(
    select 1 from public.fulfillment_client_relationships relation where relation.client_tenant_id=p_client_tenant and relation.provider_id=location.provider_id and relation.status='active')
  then raise exception 'fulfillment_split_source_forbidden' using errcode='42501'; end if;
 end loop;
 payload:=jsonb_build_object('client_tenant_id',p_client_tenant,'orders',p_orders);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'register_order_split',payload);if replay is not null then return replay;end if;
 insert into public.fulfillment_order_split_groups(client_tenant_id,created_by) values(p_client_tenant,actor) returning * into group_row;
 for entry in select value from jsonb_array_elements(p_orders) loop
  insert into public.fulfillment_order_split_members(split_group_id,order_id,stock_source_location_id,fulfillment_method)
  values(group_row.id,(entry->>'order_id')::uuid,(entry->>'stock_source_location_id')::uuid,entry->>'fulfillment_method');
 end loop;
 result:=jsonb_build_object('split_group_id',group_row.id,'status',group_row.status,'version',group_row.version,'order_count',jsonb_array_length(p_orders));
 return app_private.finish_fulfillment_access_request(actor,p_request,'register_order_split',payload,result);
end $$;
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create or replace function public.request_fulfillment_client_relationship(
  p_provider uuid, p_client_tenant uuid, p_service_keys text[], p_request uuid
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor(); payload jsonb; replay jsonb;
  provider public.fulfillment_provider_accounts; relationship public.fulfillment_client_relationships;
  service_key text; result jsonb;
begin
  if not app_private.is_fulfillment_provider_manager(actor, p_provider) then
    raise exception 'fulfillment_provider_manager_required' using errcode = '42501';
  end if;
  select * into provider from public.fulfillment_provider_accounts where id = p_provider and status = 'active';
  if not found or provider.operator_tenant_id = p_client_tenant
    or not exists(select 1 from public.tenants where id = p_client_tenant and status = 'active' and deleted_at is null)
    or p_service_keys is null or cardinality(p_service_keys) = 0
    or p_service_keys <@ array['wholesale','fulfillment']::text[] is not true then
    raise exception 'fulfillment_relationship_invalid' using errcode = '22023';
  end if;
  if exists(
    select 1 from unnest(p_service_keys) requested(service_key)
    where not exists(select 1 from public.fulfillment_provider_services service
      where service.provider_id = p_provider and service.service_key = requested.service_key and service.status = 'enabled')
  ) then raise exception 'fulfillment_service_unavailable' using errcode = '23514'; end if;
  payload := jsonb_build_object('provider_id', p_provider, 'client_tenant_id', p_client_tenant,
    'service_keys', (select jsonb_agg(value order by value) from (select distinct unnest(p_service_keys) value) services));
  replay := app_private.begin_fulfillment_access_request(actor, p_request, 'request_relationship', payload);
  if replay is not null then return replay; end if;
  begin
    insert into public.fulfillment_client_relationships(provider_id, client_tenant_id, requested_by)
    values (p_provider, p_client_tenant, actor) returning * into relationship;
  exception when unique_violation then
    raise exception 'fulfillment_relationship_exists' using errcode = '23505';
  end;
  foreach service_key in array p_service_keys loop
    insert into public.fulfillment_client_services(relationship_id, service_key, status)
    values (relationship.id, service_key, 'requested') on conflict do nothing;
  end loop;
  insert into public.fulfillment_access_audit(provider_id, client_tenant_id, actor_user_id, action, subject_id, metadata)
  values (p_provider, p_client_tenant, actor, 'client_relationship_requested', relationship.id, payload);
  result := jsonb_build_object('relationship_id', relationship.id, 'status', relationship.status, 'version', relationship.version);
  return app_private.finish_fulfillment_access_request(actor, p_request, 'request_relationship', payload, result);
end
$$;
-- source: supabase/migrations/20260915163000_fulfillment_external_provider_readiness.sql


create or replace function public.request_fulfillment_provider_export(p_provider uuid,p_scope text,p_format text,p_request uuid) returns jsonb language plpgsql security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();row public.fulfillment_provider_export_requests;payload jsonb;replay jsonb;result jsonb;begin
 if not app_private.has_fulfillment_provider_capability(actor,p_provider,'provider.staff.manage') then raise exception 'fulfillment_provider_export_required' using errcode='42501';end if;payload:=jsonb_build_object('provider',p_provider,'scope',p_scope,'format',p_format);replay:=app_private.begin_fulfillment_access_request(actor,p_request,'request_provider_export',payload);if replay is not null then return replay;end if;insert into public.fulfillment_provider_export_requests(provider_id,requested_by,scope,format) values(p_provider,actor,p_scope,p_format) returning * into row;result:=jsonb_build_object('export_id',row.id,'status',row.status,'format',row.format);return app_private.finish_fulfillment_access_request(actor,p_request,'request_provider_export',payload,result);end$$;
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql


create or replace function public.request_fulfillment_transfer(
 p_source_location uuid,p_destination_location uuid,p_title_transfer boolean,p_lines jsonb,p_request uuid
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare actor uuid:=app_private.require_fulfillment_actor(); payload jsonb; replay jsonb;
 source public.fulfillment_locations; destination public.fulfillment_locations; balance record; line jsonb; source_batch public.batches; destination_batch public.batches;
 owner uuid; destination_owner uuid; relationship uuid; transfer public.fulfillment_transfers; result jsonb;
begin
 select * into source from public.fulfillment_locations where id=p_source_location and status='active';
 select * into destination from public.fulfillment_locations where id=p_destination_location and status='active';
 if source.id is null or destination.id is null or source.id=destination.id or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then
   raise exception 'fulfillment_transfer_invalid' using errcode='22023'; end if;
 select stock_owner_tenant_id into owner from public.fulfillment_stock_balances
   where location_id=source.id and quantity_on_hand>0 and batch_id=(p_lines->0->>'batch_id')::uuid;
 if owner is null then raise exception 'fulfillment_stock_unavailable' using errcode='23514'; end if;
 destination_owner:=case when p_title_transfer then destination.client_tenant_id else owner end;
 if destination_owner is null or (p_title_transfer and destination.client_tenant_id is null) then
   raise exception 'fulfillment_title_destination_invalid' using errcode='22023'; end if;
 if p_title_transfer and (source.provider_id is null or destination.client_tenant_id is null) then
   raise exception 'fulfillment_title_destination_invalid' using errcode='22023'; end if;
 perform app_private.validate_fulfillment_stock_location(destination_owner,destination.provider_id,destination.id);
 if owner=source.client_tenant_id then
   if not app_private.has_fulfillment_client_capability(actor,owner,'client.stock.adjust') then raise exception 'fulfillment_client_stock_required' using errcode='42501'; end if;
 elsif source.provider_id is not null and not app_private.is_fulfillment_provider_manager(actor,source.provider_id) then
   raise exception 'fulfillment_provider_manager_required' using errcode='42501';
 end if;
 if source.provider_id is not null and destination.client_tenant_id is not null then
   select id into relationship from public.fulfillment_client_relationships where provider_id=source.provider_id and client_tenant_id=destination.client_tenant_id and status='active';
 elsif destination.provider_id is not null and source.client_tenant_id is not null then
   select id into relationship from public.fulfillment_client_relationships where provider_id=destination.provider_id and client_tenant_id=source.client_tenant_id and status='active';
 elsif source.provider_id is not null and destination.provider_id is distinct from source.provider_id then
   raise exception 'fulfillment_cross_provider_transfer_invalid' using errcode='22023';
 end if;
 if (source.provider_id is not null and destination.client_tenant_id is not null)
   or (destination.provider_id is not null and source.client_tenant_id is not null) then
   perform app_private.require_active_fulfillment_relationship(relationship,coalesce(source.provider_id,destination.provider_id),
     coalesce(source.client_tenant_id,destination.client_tenant_id),'fulfillment');
 end if;
  for line in select value from jsonb_array_elements(p_lines) loop
   if (line->>'quantity')::integer<=0 then raise exception 'fulfillment_transfer_line_invalid' using errcode='22023'; end if;
   select * into balance from public.fulfillment_stock_balances where location_id=source.id
     and stock_owner_tenant_id=owner and batch_id=(line->>'batch_id')::uuid and quantity_on_hand>=(line->>'quantity')::integer;
   if not found then raise exception 'fulfillment_stock_unavailable' using errcode='23514'; end if;
   select * into source_batch from public.batches where id=(line->>'batch_id')::uuid and tenant_id=owner and deleted_at is null;
   if not found or source_batch.quantity_available<(line->>'quantity')::integer then raise exception 'fulfillment_transfer_available_stock_required' using errcode='23514'; end if;
   if p_title_transfer then
     select * into destination_batch from public.batches where id=(line->>'destination_batch_id')::uuid
       and tenant_id=destination_owner and status='quarantined' and deleted_at is null;
     if not found or not exists(
       select 1 from public.fulfillment_sku_mappings mapping
       where mapping.relationship_id=relationship and mapping.status='active'
         and mapping.provider_variant_id=source_batch.variant_id and mapping.client_variant_id=destination_batch.variant_id
     ) then raise exception 'fulfillment_title_batch_mapping_required' using errcode='23514'; end if;
   elsif line ? 'destination_batch_id' and nullif(line->>'destination_batch_id','') is not null then
     raise exception 'fulfillment_transfer_line_invalid' using errcode='22023';
   end if;
 end loop;
 payload:=jsonb_build_object('source_location_id',source.id,'destination_location_id',destination.id,
   'title_transfer',p_title_transfer,'lines',p_lines);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'request_transfer',payload);
 if replay is not null then return replay; end if;
 insert into public.fulfillment_transfers(relationship_id,source_location_id,destination_location_id,
   stock_owner_tenant_id,destination_owner_tenant_id,title_transfer,requested_by)
 values(relationship,source.id,destination.id,owner,destination_owner,p_title_transfer,actor) returning * into transfer;
 for line in select value from jsonb_array_elements(p_lines) loop
   insert into public.fulfillment_transfer_lines(transfer_id,batch_id,destination_batch_id,quantity_sent)
   values(transfer.id,(line->>'batch_id')::uuid,case when p_title_transfer then (line->>'destination_batch_id')::uuid end,(line->>'quantity')::integer);
 end loop;
 insert into public.fulfillment_transfer_events(transfer_id,event_type,to_status,to_version,actor_user_id,request_id,evidence)
 values(transfer.id,'requested','requested',transfer.version,actor,p_request,jsonb_build_object('line_count',jsonb_array_length(p_lines),'title_transfer',p_title_transfer));
 result:=jsonb_build_object('transfer_id',transfer.id,'status',transfer.status,'version',transfer.version);
 return app_private.finish_fulfillment_access_request(actor,p_request,'request_transfer',payload,result);
end $$;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql


create or replace function public.request_pos_refund(p_sale uuid,p_amount integer,p_reason text,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();sale public.pos_sales;return_row public.pos_returns;attempt public.pos_payment_attempts;refund public.pos_refund_attempts;payload jsonb;replay jsonb;result jsonb;begin
 select * into sale from public.pos_sales where id=p_sale;if sale.id is null or sale.status<>'paid' or p_amount<=0 or p_amount>sale.net_sales_cents or nullif(btrim(p_reason),'') is null then raise exception 'pos_refund_invalid' using errcode='23514';end if;
 if not app_private.has_fulfillment_client_capability(actor,sale.client_tenant_id,'client.orders.refund') then raise exception 'pos_refund_manager_required' using errcode='42501';end if;
 payload:=jsonb_build_object('sale',p_sale,'amount',p_amount,'reason',p_reason);replay:=app_private.begin_fulfillment_access_request(actor,p_request,'request_pos_refund',payload);if replay is not null then return replay;end if;
 insert into public.pos_returns(sale_id,client_tenant_id,reason,requested_by,request_id) values(sale.id,sale.client_tenant_id,btrim(p_reason),actor,p_request) returning * into return_row;
 select * into attempt from public.pos_payment_attempts where sale_id=sale.id and status='paid';insert into public.pos_refund_attempts(return_id,sale_id,payment_attempt_id,amount_cents) values(return_row.id,sale.id,attempt.id,p_amount) returning * into refund;
 result:=jsonb_build_object('return_id',return_row.id,'refund_attempt_id',refund.id,'status',refund.status,'amount_cents',refund.amount_cents);return app_private.finish_fulfillment_access_request(actor,p_request,'request_pos_refund',payload,result);end$$;
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create or replace function public.revoke_fulfillment_client_relationship(
  p_relationship uuid, p_expected_version integer, p_request uuid
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor(); payload jsonb; replay jsonb;
  relationship public.fulfillment_client_relationships; result jsonb;
begin
  payload := jsonb_build_object('relationship_id', p_relationship, 'expected_version', p_expected_version);
  replay := app_private.begin_fulfillment_access_request(actor, p_request, 'revoke_relationship', payload);
  if replay is not null then return replay; end if;
  select * into relationship from public.fulfillment_client_relationships where id = p_relationship for update;
  if not found or not (
    app_private.is_fulfillment_provider_manager(actor, relationship.provider_id)
    or app_private.is_direct_tenant_owner(actor, relationship.client_tenant_id)
    or exists(select 1 from public.fulfillment_client_members member
      where member.client_tenant_id = relationship.client_tenant_id and member.user_id = actor
        and member.status = 'active' and member.role = 'client_owner')
  ) then raise exception 'fulfillment_relationship_revoke_denied' using errcode = '42501'; end if;
  if relationship.status <> 'active' or relationship.version is distinct from p_expected_version then
    raise exception 'fulfillment_relationship_changed' using errcode = '40001';
  end if;
  update public.fulfillment_client_relationships set status = 'revoked', revoked_by = actor,
    revoked_at = now(), version = version + 1, updated_at = now() where id = relationship.id
  returning * into relationship;
  update public.fulfillment_client_services set status = 'disabled', version = version + 1, updated_at = now()
    where relationship_id = relationship.id and status <> 'disabled';
  if not exists(
    select 1 from public.fulfillment_client_relationships active_relationship
    join public.fulfillment_client_services service on service.relationship_id = active_relationship.id
    where active_relationship.client_tenant_id = relationship.client_tenant_id
      and active_relationship.status = 'active' and service.service_key = 'fulfillment' and service.status = 'enabled'
  ) then
    update public.fulfillment_client_entitlements set status = 'disabled', version = version + 1, updated_at = now()
      where client_tenant_id = relationship.client_tenant_id and status <> 'disabled';
  end if;
  insert into public.fulfillment_access_audit(provider_id, client_tenant_id, actor_user_id, action, subject_id)
  values (relationship.provider_id, relationship.client_tenant_id, actor, 'client_relationship_revoked', relationship.id);
  result := jsonb_build_object('relationship_id', relationship.id, 'status', relationship.status, 'version', relationship.version);
  return app_private.finish_fulfillment_access_request(actor, p_request, 'revoke_relationship', payload, result);
end
$$;
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create or replace function public.revoke_fulfillment_staff_invitation(
  p_invitation uuid, p_expected_version integer, p_request uuid
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor(); payload jsonb; replay jsonb;
  invitation public.fulfillment_staff_invitations; result jsonb;
begin
  payload := jsonb_build_object('invitation_id', p_invitation, 'expected_version', p_expected_version);
  replay := app_private.begin_fulfillment_access_request(actor, p_request, 'revoke_invitation', payload);
  if replay is not null then return replay; end if;
  select * into invitation from public.fulfillment_staff_invitations where id = p_invitation for update;
  if not found or invitation.status <> 'pending' or invitation.version is distinct from p_expected_version then
    raise exception 'fulfillment_invitation_changed' using errcode = '40001';
  end if;
  if (invitation.scope_kind = 'provider' and not app_private.is_fulfillment_provider_manager(actor, invitation.provider_id))
    or (invitation.scope_kind = 'client' and not app_private.can_manage_fulfillment_client_staff(actor, invitation.client_tenant_id, invitation.role)) then
    raise exception 'fulfillment_invitation_revoke_denied' using errcode = '42501';
  end if;
  update public.fulfillment_staff_invitations set status = 'revoked', revoked_by = actor,
    revoked_at = now(), version = version + 1, updated_at = now() where id = invitation.id
  returning * into invitation;
  insert into public.fulfillment_access_audit(provider_id, client_tenant_id, actor_user_id, action, subject_id)
  values (invitation.provider_id, invitation.client_tenant_id, actor, 'staff_invitation_revoked', invitation.id);
  result := jsonb_build_object('invitation_id', invitation.id, 'status', invitation.status, 'version', invitation.version);
  return app_private.finish_fulfillment_access_request(actor, p_request, 'revoke_invitation', payload, result);
end
$$;
-- source: supabase/migrations/20260915122853_fulfillment_locations_and_sku_mappings.sql


create or replace function public.set_fulfillment_location_assignment(
  p_location uuid, p_membership_scope text, p_membership uuid, p_role text,
  p_status text, p_expected_version integer, p_request uuid
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor(); payload jsonb; replay jsonb;
  location public.fulfillment_locations; assignment public.fulfillment_location_assignments; result jsonb;
  provider_member public.fulfillment_provider_members; client_member public.fulfillment_client_members;
begin
  select * into location from public.fulfillment_locations where id = p_location and status <> 'retired';
  if not found or p_membership_scope not in ('provider','client') or p_role not in ('manager','operator','receiver','viewer')
    or p_status not in ('active','disabled') then raise exception 'fulfillment_location_assignment_invalid' using errcode='22023'; end if;
  if location.provider_id is not null then
    if p_membership_scope <> 'provider' or not app_private.is_fulfillment_provider_manager(actor,location.provider_id) then
      raise exception 'fulfillment_provider_manager_required' using errcode='42501';
    end if;
    select * into provider_member from public.fulfillment_provider_members
      where id=p_membership and provider_id=location.provider_id and status='active';
    if not found then raise exception 'fulfillment_location_member_invalid' using errcode='22023'; end if;
  else
    if p_membership_scope <> 'client' or not app_private.has_fulfillment_client_capability(actor,location.client_tenant_id,'client.settings.manage') then
      raise exception 'fulfillment_client_settings_required' using errcode='42501';
    end if;
    select * into client_member from public.fulfillment_client_members
      where id=p_membership and client_tenant_id=location.client_tenant_id and status='active';
    if not found then raise exception 'fulfillment_location_member_invalid' using errcode='22023'; end if;
  end if;
  payload:=jsonb_build_object('location_id',p_location,'membership_scope',p_membership_scope,'membership_id',p_membership,
    'role',p_role,'status',p_status,'expected_version',p_expected_version);
  replay:=app_private.begin_fulfillment_access_request(actor,p_request,'set_location_assignment',payload);
  if replay is not null then return replay; end if;
  select * into assignment from public.fulfillment_location_assignments
    where location_id=p_location and ((p_membership_scope='provider' and provider_membership_id=p_membership)
      or (p_membership_scope='client' and client_membership_id=p_membership)) for update;
  if found then
    if p_expected_version is null or assignment.version is distinct from p_expected_version then
      raise exception 'fulfillment_location_assignment_changed' using errcode='40001';
    end if;
    update public.fulfillment_location_assignments set role=p_role,status=p_status,version=version+1,updated_at=now()
      where id=assignment.id returning * into assignment;
  else
    if p_expected_version is not null then raise exception 'fulfillment_location_assignment_changed' using errcode='40001'; end if;
    insert into public.fulfillment_location_assignments(location_id,membership_scope,provider_membership_id,client_membership_id,role,status,created_by)
    values(p_location,p_membership_scope,case when p_membership_scope='provider' then p_membership end,
      case when p_membership_scope='client' then p_membership end,p_role,p_status,actor) returning * into assignment;
  end if;
  insert into public.fulfillment_access_audit(provider_id,client_tenant_id,actor_user_id,action,subject_id,metadata)
  values(location.provider_id,location.client_tenant_id,actor,'location_assignment_changed',assignment.id,payload);
  result:=jsonb_build_object('assignment_id',assignment.id,'status',assignment.status,'version',assignment.version);
  return app_private.finish_fulfillment_access_request(actor,p_request,'set_location_assignment',payload,result);
end
$$;
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create or replace function public.set_fulfillment_staff_status(
  p_membership uuid, p_scope_kind text, p_status text, p_expected_version integer, p_request uuid
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor(); payload jsonb; replay jsonb;
  provider_member public.fulfillment_provider_members; client_member public.fulfillment_client_members; result jsonb;
begin
  if p_status not in ('active','disabled') then raise exception 'fulfillment_staff_status_invalid' using errcode = '22023'; end if;
  payload := jsonb_build_object('membership_id', p_membership, 'scope_kind', p_scope_kind,
    'status', p_status, 'expected_version', p_expected_version);
  replay := app_private.begin_fulfillment_access_request(actor, p_request, 'set_staff_status', payload);
  if replay is not null then return replay; end if;
  if p_scope_kind = 'provider' then
    select * into provider_member from public.fulfillment_provider_members where id = p_membership for update;
    if not found or not app_private.is_fulfillment_provider_manager(actor, provider_member.provider_id) then
      raise exception 'fulfillment_staff_manager_required' using errcode = '42501';
    end if;
    if provider_member.version is distinct from p_expected_version then raise exception 'fulfillment_staff_changed' using errcode = '40001'; end if;
    update public.fulfillment_provider_members set status = p_status, version = version + 1, updated_at = now()
      where id = provider_member.id returning * into provider_member;
    result := jsonb_build_object('membership_id', provider_member.id, 'status', provider_member.status, 'version', provider_member.version);
    insert into public.fulfillment_access_audit(provider_id, actor_user_id, action, subject_id, metadata)
    values (provider_member.provider_id, actor, 'provider_staff_status_changed', provider_member.id, jsonb_build_object('status', p_status));
  elsif p_scope_kind = 'client' then
    select * into client_member from public.fulfillment_client_members where id = p_membership for update;
    if not found or not app_private.can_manage_fulfillment_client_staff(actor, client_member.client_tenant_id, client_member.role) then
      raise exception 'fulfillment_staff_manager_required' using errcode = '42501';
    end if;
    if client_member.version is distinct from p_expected_version then raise exception 'fulfillment_staff_changed' using errcode = '40001'; end if;
    if client_member.user_id = actor and client_member.role = 'client_owner' and p_status = 'disabled' then
      raise exception 'fulfillment_owner_self_revoke_denied' using errcode = '23514';
    end if;
    update public.fulfillment_client_members set status = p_status, version = version + 1, updated_at = now()
      where id = client_member.id returning * into client_member;
    result := jsonb_build_object('membership_id', client_member.id, 'status', client_member.status, 'version', client_member.version);
    insert into public.fulfillment_access_audit(client_tenant_id, actor_user_id, action, subject_id, metadata)
    values (client_member.client_tenant_id, actor, 'client_staff_status_changed', client_member.id, jsonb_build_object('status', p_status));
  else raise exception 'fulfillment_staff_status_invalid' using errcode = '22023'; end if;
  return app_private.finish_fulfillment_access_request(actor, p_request, 'set_staff_status', payload, result);
end
$$;
-- source: supabase/migrations/20260915170000_fulfillment_pos_seller_ordering.sql


create or replace function app_private.consume_pos_quote(
  p_actor uuid,
  p_quote uuid,
  p_expected integer,
  p_payment_method text,
  p_customer_email text
)
returns public.pos_sales
language plpgsql
security definer
set search_path = ''
as $$
declare
  quote public.pos_quotes;
  sale public.pos_sales;
  line public.pos_quote_lines;
  order_id uuid := gen_random_uuid();
  item_id uuid;
  order_number text;
  snapshot jsonb;
  order_email text;
  order_phone text;
  order_address jsonb;
begin
  select * into quote from public.pos_quotes where id = p_quote for update;
  if quote.id is null
    or quote.actor_user_id <> p_actor
    or quote.status <> 'open'
    or quote.version <> p_expected
    or quote.expires_at <= now()
    or p_payment_method not in ('cash', 'online', 'hardware')
  then
    raise exception 'pos_quote_changed' using errcode = '40001';
  end if;
  if not app_private.can_operate_pos_register(p_actor, quote.register_id) then
    raise exception 'pos_checkout_denied' using errcode = '42501';
  end if;

  snapshot := coalesce(quote.customer_snapshot, '{}'::jsonb);
  order_email := coalesce(
    nullif(pg_catalog.lower(pg_catalog.btrim(p_customer_email)), ''),
    nullif(snapshot ->> 'email', '')
  );
  order_phone := nullif(snapshot ->> 'phone', '');
  order_address := coalesce(snapshot -> 'address', '{}'::jsonb);
  order_number := 'POS-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));

  insert into public.orders(
    id, tenant_id, order_number, email, phone, status, payment_status,
    currency, subtotal_cents, discount_cents, tax_cents,
    taxable_amount_cents, sales_tax_rate_millionths, total_cents,
    shipping_address
  ) values (
    order_id, quote.client_tenant_id, order_number, order_email, order_phone,
    case when p_payment_method = 'cash' then 'paid' else 'awaiting_payment' end,
    case when p_payment_method = 'cash' then 'paid' else 'pending' end,
    'USD', quote.subtotal_cents, quote.discount_cents, quote.tax_cents,
    quote.taxable_amount_cents, quote.tax_rate_millionths, quote.total_cents,
    order_address
  );
  insert into public.pos_sales(
    client_tenant_id, quote_id, order_id, register_id, actor_user_id,
    payment_method, status, net_sales_cents
  ) values (
    quote.client_tenant_id, quote.id, order_id, quote.register_id, p_actor,
    p_payment_method,
    case when p_payment_method = 'cash' then 'paid' else 'awaiting_payment' end,
    quote.total_cents
  ) returning * into sale;

  for line in select * from public.pos_quote_lines where quote_id = quote.id order by batch_id for update
  loop
    update public.batches
    set quantity_available = quantity_available - line.quantity, updated_at = now()
    where id = line.batch_id and quantity_available >= line.quantity;
    if not found then raise exception 'pos_stock_changed' using errcode = '40001'; end if;
    perform app_private.apply_fulfillment_stock_delta(
      quote.client_tenant_id, null, quote.location_id, line.batch_id,
      -line.quantity, 'pos_reserve', 'pos_sale', sale.id,
      quote.request_id, p_actor
    );
    item_id := gen_random_uuid();
    insert into public.order_items(
      id, tenant_id, order_id, product_id, variant_id, batch_id,
      product_name, sku, quantity, unit_price_cents, total_cents
    )
    select item_id, quote.client_tenant_id, order_id, variant.product_id,
      line.variant_id, line.batch_id, line.product_name, line.sku,
      line.quantity, line.unit_price_cents, line.line_total_cents
    from public.product_variants variant where variant.id = line.variant_id;
    insert into public.order_inventory_reservations(
      tenant_id, order_id, order_item_id, batch_id, quantity, status, expires_at
    ) values (
      quote.client_tenant_id, order_id, item_id, line.batch_id,
      line.quantity, 'allocated', 'infinity'
    );
    insert into public.pos_sale_lines(
      sale_id, order_item_id, variant_id, batch_id,
      quantity, unit_price_cents, line_total_cents
    ) values (
      sale.id, item_id, line.variant_id, line.batch_id,
      line.quantity, line.unit_price_cents, line.line_total_cents
    );
  end loop;
  update public.pos_quotes
  set status = 'consumed', version = version + 1, updated_at = now()
  where id = quote.id;
  return sale;
end
$$;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql


create or replace function public.close_pos_register_session(p_session uuid,p_expected_version integer,p_actual_cash integer,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();session public.pos_register_sessions;expected integer;difference integer;payload jsonb;replay jsonb;result jsonb;begin
 select * into session from public.pos_register_sessions where id=p_session for update;if session.id is null or session.status<>'open' or session.version<>p_expected_version or p_actual_cash<0 or not app_private.can_operate_pos_register(actor,session.register_id) then raise exception 'pos_session_changed' using errcode='40001';end if;
 select session.opening_cash_cents+coalesce(sum(event.amount_cents) filter(where event.event_type in('sale','change','correction','refund')),0)::integer into expected from public.pos_cash_events event where event.session_id=session.id;difference:=p_actual_cash-expected;
 if difference<>0 and not app_private.has_fulfillment_client_capability(actor,session.client_tenant_id,'client.pos.manage') then raise exception 'pos_close_discrepancy_manager_required' using errcode='42501';end if;
 payload:=jsonb_build_object('session',p_session,'version',p_expected_version,'actual_cash',p_actual_cash);replay:=app_private.begin_fulfillment_access_request(actor,p_request,'close_pos_session',payload);if replay is not null then return replay;end if;
 update public.pos_register_sessions set status='closed',expected_closing_cash_cents=expected,actual_closing_cash_cents=p_actual_cash,discrepancy_cents=difference,closed_at=now(),version=version+1 where id=session.id returning * into session;
 insert into public.pos_cash_events(session_id,event_type,amount_cents,actor_user_id,request_id,evidence) values(session.id,'closing',p_actual_cash,actor,p_request,jsonb_build_object('expected_cash_cents',expected,'discrepancy_cents',difference));
 result:=jsonb_build_object('session_id',session.id,'status',session.status,'version',session.version,'expected_cash_cents',expected,'actual_cash_cents',p_actual_cash,'discrepancy_cents',difference);return app_private.finish_fulfillment_access_request(actor,p_request,'close_pos_session',payload,result);end$$;
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql


create or replace function public.dispatch_fulfillment_transfer(p_transfer uuid,p_expected_version integer,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare actor uuid:=app_private.require_fulfillment_actor(); transfer public.fulfillment_transfers; source public.fulfillment_locations;
 line public.fulfillment_transfer_lines; balance public.fulfillment_stock_balances; payload jsonb; replay jsonb; result jsonb;
begin
 select * into transfer from public.fulfillment_transfers where id=p_transfer for update;
 if not found or transfer.status<>'requested' or transfer.version is distinct from p_expected_version then raise exception 'fulfillment_transfer_changed' using errcode='40001'; end if;
 if not app_private.can_work_fulfillment_location(actor,transfer.source_location_id,array['manager','operator']) then raise exception 'fulfillment_transfer_dispatch_required' using errcode='42501'; end if;
 payload:=jsonb_build_object('transfer_id',p_transfer,'expected_version',p_expected_version);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'dispatch_transfer',payload); if replay is not null then return replay; end if;
 select * into source from public.fulfillment_locations where id=transfer.source_location_id;
 for line in select * from public.fulfillment_transfer_lines where transfer_id=transfer.id order by batch_id for update loop
   select * into balance from public.fulfillment_stock_balances where stock_owner_tenant_id=transfer.stock_owner_tenant_id
     and location_id=source.id and batch_id=line.batch_id for update;
   if not found or balance.quantity_on_hand<line.quantity_sent then raise exception 'fulfillment_stock_unavailable' using errcode='23514'; end if;
   update public.batches set quantity_available=quantity_available-line.quantity_sent,updated_at=now()
     where id=line.batch_id and tenant_id=transfer.stock_owner_tenant_id and quantity_available>=line.quantity_sent and deleted_at is null;
   if not found then raise exception 'fulfillment_transfer_available_stock_required' using errcode='23514'; end if;
   perform app_private.apply_fulfillment_stock_delta(transfer.stock_owner_tenant_id,balance.custodian_provider_id,
     source.id,line.batch_id,-line.quantity_sent,'transfer_dispatch','transfer',transfer.id,p_request,actor);
 end loop;
 update public.fulfillment_transfers set status='dispatched',version=version+1,dispatched_by=actor,dispatched_at=now(),updated_at=now()
   where id=transfer.id returning * into transfer;
 insert into public.fulfillment_transfer_events(transfer_id,event_type,from_status,to_status,from_version,to_version,actor_user_id,request_id)
 values(transfer.id,'dispatched','requested','dispatched',p_expected_version,transfer.version,actor,p_request);
 result:=jsonb_build_object('transfer_id',transfer.id,'status',transfer.status,'version',transfer.version);
 return app_private.finish_fulfillment_access_request(actor,p_request,'dispatch_transfer',payload,result);
end $$;
-- source: supabase/migrations/20260915115828_fulfillment_access_management.sql


create or replace function public.invite_fulfillment_staff_v2(
  p_scope_kind text, p_provider uuid, p_client_tenant uuid, p_email text, p_role text, p_request uuid
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare result jsonb; invitation_id uuid; event_id uuid; event_tenant uuid;
begin
  result := public.invite_fulfillment_staff(
    p_scope_kind, p_provider, p_client_tenant, p_email, p_role,
    now() + interval '30 days', p_request
  );
  invitation_id := (result ->> 'invitation_id')::uuid;
  if p_scope_kind = 'provider' then
    select operator_tenant_id into event_tenant
    from public.fulfillment_provider_accounts where id = p_provider;
  else
    event_tenant := p_client_tenant;
  end if;
  insert into public.email_events(
    tenant_id, provider, event_type, status, to_email, subject_snapshot,
    body_text_snapshot, metadata, provider_idempotency_key
  ) values (
    event_tenant, 'resend', 'fulfillment_staff_invitation', 'queued', lower(btrim(p_email)),
    'Your Strada Fulfillment invitation',
    'You have been invited to a Strada Fulfillment workspace. Sign in at https://stradasuite.com/fulfillment/invitations to review and accept it. This invitation expires in 30 days.',
    jsonb_build_object('invitation_id', invitation_id, 'scope_kind', p_scope_kind, 'role', p_role),
    'fulfillment-invitation-' || invitation_id::text
  )
  on conflict (provider, provider_idempotency_key) do nothing
  returning id into event_id;
  if event_id is null then
    select id into event_id from public.email_events
    where provider = 'resend' and provider_idempotency_key = 'fulfillment-invitation-' || invitation_id::text;
  end if;
  update public.fulfillment_staff_invitations
  set email_event_id = event_id, updated_at = now()
  where id = invitation_id and email_event_id is distinct from event_id;
  return result || jsonb_build_object('delivery_status', 'queued', 'email_event_id', event_id);
end
$$;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql


create or replace function public.open_pos_register_session(p_register uuid,p_opening_cash integer,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();register public.pos_registers;row public.pos_register_sessions;payload jsonb;replay jsonb;result jsonb;begin
 select * into register from public.pos_registers where id=p_register;
 if register.id is null or not register.accepts_cash or p_opening_cash<0 or not app_private.can_operate_pos_register(actor,p_register) then raise exception 'pos_register_open_denied' using errcode='42501';end if;
 payload:=jsonb_build_object('register',p_register,'opening_cash',p_opening_cash);replay:=app_private.begin_fulfillment_access_request(actor,p_request,'open_pos_session',payload);if replay is not null then return replay;end if;
 insert into public.pos_register_sessions(register_id,client_tenant_id,actor_user_id,opening_cash_cents) values(p_register,register.client_tenant_id,actor,p_opening_cash) returning * into row;
 insert into public.pos_cash_events(session_id,event_type,amount_cents,actor_user_id,request_id) values(row.id,'opening',p_opening_cash,actor,p_request);
 result:=jsonb_build_object('session_id',row.id,'status',row.status,'version',row.version);return app_private.finish_fulfillment_access_request(actor,p_request,'open_pos_session',payload,result);end$$;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql


create or replace function public.pos_quote_v1(p_client uuid,p_register uuid,p_location uuid,p_method text,p_country text,p_region text,p_lines jsonb,p_discount integer,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();tenant public.tenants;entry jsonb;variant public.product_variants;batch public.batches;product_name text;subtotal integer:=0;taxable integer;tax integer;total integer;quote public.pos_quotes;payload jsonb;replay jsonb;result jsonb;begin
 if not app_private.can_operate_pos_register(actor,p_register) or not exists(select 1 from public.pos_registers where id=p_register and client_tenant_id=p_client and location_id=p_location)
  or p_method not in('local_handover','shipment') or p_country<>'US' or p_region!~'^[A-Z]{2}$' or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 or coalesce(p_discount,-1)<0 then raise exception 'pos_quote_invalid' using errcode='22023';end if;
 select * into tenant from public.tenants where id=p_client and deleted_at is null;
 if tenant.id is null or not tenant.sales_tax_enabled or not exists(select 1 from public.pos_tax_coverages where client_tenant_id=p_client and country_code='US' and region=p_region and status='active') then raise exception 'pos_tax_coverage_required' using errcode='23514';end if;
 if p_discount>0 and not app_private.has_fulfillment_client_capability(actor,p_client,'client.pos.manage') then raise exception 'pos_discount_manager_required' using errcode='42501';end if;
 for entry in select value from jsonb_array_elements(p_lines) loop
  select * into variant from public.product_variants where id=(entry->>'variant_id')::uuid and tenant_id=p_client and status='active' and currency='USD' and deleted_at is null;
  select * into batch from public.batches where id=(entry->>'batch_id')::uuid and tenant_id=p_client and variant_id=variant.id and status='available' and deleted_at is null;
  if variant.id is null or batch.id is null or (entry->>'quantity')::integer<=0 or batch.quantity_available<(entry->>'quantity')::integer
   or not exists(select 1 from public.fulfillment_stock_balances where stock_owner_tenant_id=p_client and location_id=p_location and batch_id=batch.id and quantity_on_hand>=(entry->>'quantity')::integer)
  then raise exception 'pos_stock_unavailable' using errcode='23514';end if;subtotal:=subtotal+variant.price_cents*(entry->>'quantity')::integer;
 end loop;
 if p_discount>subtotal then raise exception 'pos_discount_invalid' using errcode='22023';end if;taxable:=subtotal-p_discount;
 tax:=((taxable::bigint*tenant.sales_tax_rate_millionths::bigint+500000)/1000000)::integer;total:=taxable+tax;
 payload:=jsonb_build_object('client',p_client,'register',p_register,'location',p_location,'method',p_method,'country',p_country,'region',p_region,'lines',p_lines,'discount',p_discount);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'pos_quote_v1',payload);if replay is not null then return replay;end if;
 insert into public.pos_quotes(client_tenant_id,location_id,register_id,actor_user_id,fulfillment_method,country_code,region,subtotal_cents,discount_cents,taxable_amount_cents,tax_rate_millionths,tax_cents,total_cents,expires_at,request_id)
 values(p_client,p_location,p_register,actor,p_method,p_country,p_region,subtotal,p_discount,taxable,tenant.sales_tax_rate_millionths,tax,total,now()+interval '30 minutes',p_request) returning * into quote;
 for entry in select value from jsonb_array_elements(p_lines) loop select * into variant from public.product_variants where id=(entry->>'variant_id')::uuid;select * into batch from public.batches where id=(entry->>'batch_id')::uuid;select name into product_name from public.products where id=variant.product_id;
  insert into public.pos_quote_lines(quote_id,variant_id,batch_id,product_name,sku,quantity,unit_price_cents,line_total_cents) values(quote.id,variant.id,batch.id,product_name,variant.sku,(entry->>'quantity')::integer,variant.price_cents,variant.price_cents*(entry->>'quantity')::integer);end loop;
 result:=jsonb_build_object('quote_id',quote.id,'version',quote.version,'expires_at',quote.expires_at,'currency','USD','subtotal_cents',subtotal,'discount_cents',p_discount,'tax_cents',tax,'total_cents',total);
 return app_private.finish_fulfillment_access_request(actor,p_request,'pos_quote_v1',payload,result);end$$;
-- source: supabase/migrations/20260915170000_fulfillment_pos_seller_ordering.sql


create or replace function public.pos_quote_v2(
  p_client uuid,
  p_register uuid,
  p_location uuid,
  p_method text,
  p_country text,
  p_region text,
  p_lines jsonb,
  p_discount integer,
  p_customer jsonb,
  p_request uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := app_private.require_fulfillment_actor();
  tenant public.tenants;
  entry jsonb;
  variant public.product_variants;
  batch public.batches;
  product_name text;
  subtotal integer := 0;
  taxable integer;
  tax integer;
  total integer;
  quote public.pos_quotes;
  payload jsonb;
  replay jsonb;
  result jsonb;
  customer_name text := nullif(pg_catalog.btrim(p_customer ->> 'name'), '');
  customer_email text := nullif(pg_catalog.lower(pg_catalog.btrim(p_customer ->> 'email')), '');
  customer_phone text := nullif(pg_catalog.btrim(p_customer ->> 'phone'), '');
  address jsonb := coalesce(p_customer -> 'address', '{}'::jsonb);
begin
  if not app_private.can_operate_pos_register(actor, p_register)
    or not exists (
      select 1
      from public.pos_registers register
      where register.id = p_register
        and register.client_tenant_id = p_client
        and register.location_id = p_location
        and register.status = 'active'
    )
    or p_method not in ('local_handover', 'shipment')
    or p_country <> 'US'
    or p_region !~ '^[A-Z]{2}$'
    or jsonb_typeof(p_lines) <> 'array'
    or jsonb_array_length(p_lines) = 0
    or coalesce(p_discount, -1) < 0
    or jsonb_typeof(p_customer) <> 'object'
    or customer_name is null
    or pg_catalog.length(customer_name) > 200
    or pg_catalog.length(coalesce(customer_phone, '')) > 50
    or (customer_email is not null and customer_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
  then
    raise exception 'pos_quote_invalid' using errcode = '22023';
  end if;

  if p_method = 'shipment' and (
    customer_email is null
    or jsonb_typeof(address) <> 'object'
    or nullif(pg_catalog.btrim(address ->> 'line1'), '') is null
    or nullif(pg_catalog.btrim(address ->> 'city'), '') is null
    or pg_catalog.upper(pg_catalog.btrim(address ->> 'region')) <> p_region
    or nullif(pg_catalog.btrim(address ->> 'postal_code'), '') is null
    or pg_catalog.upper(coalesce(nullif(pg_catalog.btrim(address ->> 'country'), ''), 'US')) <> 'US'
  ) then
    raise exception 'pos_shipping_customer_required' using errcode = '22023';
  end if;

  select * into tenant
  from public.tenants
  where id = p_client and deleted_at is null;

  if tenant.id is null
    or not tenant.sales_tax_enabled
    or not exists (
      select 1
      from public.pos_tax_coverages coverage
      where coverage.client_tenant_id = p_client
        and coverage.country_code = 'US'
        and coverage.region = p_region
        and coverage.status = 'active'
    )
  then
    raise exception 'pos_tax_coverage_required' using errcode = '23514';
  end if;

  if p_discount > 0
    and not app_private.has_fulfillment_client_capability(actor, p_client, 'client.pos.manage')
  then
    raise exception 'pos_discount_manager_required' using errcode = '42501';
  end if;

  for entry in select value from jsonb_array_elements(p_lines)
  loop
    select * into variant
    from public.product_variants
    where id = (entry ->> 'variant_id')::uuid
      and tenant_id = p_client
      and status = 'active'
      and currency = 'USD'
      and deleted_at is null;

    select * into batch
    from public.batches
    where id = (entry ->> 'batch_id')::uuid
      and tenant_id = p_client
      and variant_id = variant.id
      and status = 'available'
      and deleted_at is null;

    if variant.id is null
      or batch.id is null
      or (entry ->> 'quantity')::integer <= 0
      or batch.quantity_available < (entry ->> 'quantity')::integer
      or not exists (
        select 1
        from public.fulfillment_stock_balances balance
        where balance.stock_owner_tenant_id = p_client
          and balance.location_id = p_location
          and balance.batch_id = batch.id
          and balance.quantity_on_hand >= (entry ->> 'quantity')::integer
      )
    then
      raise exception 'pos_stock_unavailable' using errcode = '23514';
    end if;

    subtotal := subtotal + variant.price_cents * (entry ->> 'quantity')::integer;
  end loop;

  if p_discount > subtotal then
    raise exception 'pos_discount_invalid' using errcode = '22023';
  end if;

  taxable := subtotal - p_discount;
  tax := ((taxable::bigint * tenant.sales_tax_rate_millionths::bigint + 500000) / 1000000)::integer;
  total := taxable + tax;
  p_customer := jsonb_build_object(
    'name', customer_name,
    'email', customer_email,
    'phone', customer_phone,
    'address', case when p_method = 'shipment' then jsonb_build_object(
      'name', coalesce(nullif(pg_catalog.btrim(address ->> 'name'), ''), customer_name),
      'line1', pg_catalog.btrim(address ->> 'line1'),
      'line2', nullif(pg_catalog.btrim(address ->> 'line2'), ''),
      'city', pg_catalog.btrim(address ->> 'city'),
      'region', p_region,
      'postal_code', pg_catalog.btrim(address ->> 'postal_code'),
      'country', 'US',
      'fulfillment_method', 'shipment'
    ) else jsonb_build_object(
      'name', customer_name,
      'fulfillment_method', 'local_handover'
    ) end
  );
  payload := jsonb_build_object(
    'client', p_client,
    'register', p_register,
    'location', p_location,
    'method', p_method,
    'country', p_country,
    'region', p_region,
    'lines', p_lines,
    'discount', p_discount,
    'customer', p_customer
  );
  replay := app_private.begin_fulfillment_access_request(actor, p_request, 'pos_quote_v2', payload);
  if replay is not null then return replay; end if;

  insert into public.pos_quotes(
    client_tenant_id, location_id, register_id, actor_user_id,
    fulfillment_method, country_code, region, currency,
    subtotal_cents, discount_cents, taxable_amount_cents,
    tax_rate_millionths, tax_cents, total_cents,
    customer_snapshot, expires_at, request_id
  ) values (
    p_client, p_location, p_register, actor,
    p_method, p_country, p_region, 'USD',
    subtotal, p_discount, taxable,
    tenant.sales_tax_rate_millionths, tax, total,
    p_customer, now() + interval '30 minutes', p_request
  ) returning * into quote;

  for entry in select value from jsonb_array_elements(p_lines)
  loop
    select * into variant from public.product_variants where id = (entry ->> 'variant_id')::uuid;
    select * into batch from public.batches where id = (entry ->> 'batch_id')::uuid;
    select name into product_name from public.products where id = variant.product_id;
    insert into public.pos_quote_lines(
      quote_id, variant_id, batch_id, product_name, sku,
      quantity, unit_price_cents, line_total_cents
    ) values (
      quote.id, variant.id, batch.id, product_name, variant.sku,
      (entry ->> 'quantity')::integer, variant.price_cents,
      variant.price_cents * (entry ->> 'quantity')::integer
    );
  end loop;

  result := jsonb_build_object(
    'quote_id', quote.id,
    'version', quote.version,
    'expires_at', quote.expires_at,
    'currency', 'USD',
    'subtotal_cents', subtotal,
    'discount_cents', p_discount,
    'tax_cents', tax,
    'total_cents', total
  );
  return app_private.finish_fulfillment_access_request(actor, p_request, 'pos_quote_v2', payload, result);
end
$$;
-- source: supabase/migrations/20260915170000_fulfillment_pos_seller_ordering.sql


create or replace function public.pos_quote_v3(
  p_client uuid,
  p_register uuid,
  p_location uuid,
  p_method text,
  p_country text,
  p_region text,
  p_lines jsonb,
  p_discount integer,
  p_customer jsonb,
  p_organization uuid,
  p_request uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := app_private.require_fulfillment_actor();
  tenant public.tenants;
  organization public.bulk_buyer_accounts;
  entry jsonb;
  requested record;
  variant public.product_variants;
  batch public.batches;
  tier_price public.pos_organization_tier_prices;
  product_name text;
  line_quantity integer;
  selected_individual integer;
  selected_kit integer;
  priced_total integer;
  remaining_quantity integer;
  remaining_total integer;
  allocated_total integer;
  subtotal integer := 0;
  taxable integer;
  tax integer;
  total integer;
  quote public.pos_quotes;
  payload jsonb;
  replay jsonb;
  result jsonb;
  customer_name text := nullif(pg_catalog.btrim(p_customer ->> 'name'), '');
  customer_email text := nullif(pg_catalog.lower(pg_catalog.btrim(p_customer ->> 'email')), '');
  customer_phone text := nullif(pg_catalog.btrim(p_customer ->> 'phone'), '');
  address jsonb := coalesce(p_customer -> 'address', '{}'::jsonb);
begin
  if not app_private.can_operate_pos_register(actor, p_register)
    or not exists(
      select 1 from public.pos_registers register
      where register.id = p_register
        and register.client_tenant_id = p_client
        and register.location_id = p_location
        and register.status = 'active'
    )
    or p_method not in ('local_handover', 'shipment')
    or p_country <> 'US'
    or p_region !~ '^[A-Z]{2}$'
    or jsonb_typeof(p_lines) <> 'array'
    or jsonb_array_length(p_lines) = 0
    or jsonb_array_length(p_lines) > 100
    or coalesce(p_discount, -1) < 0
    or jsonb_typeof(p_customer) <> 'object'
    or customer_name is null
    or pg_catalog.length(customer_name) > 200
    or pg_catalog.length(coalesce(customer_phone, '')) > 50
    or (customer_email is not null and customer_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
  then
    raise exception 'pos_quote_invalid' using errcode = '22023';
  end if;
  if exists(
    select 1
    from jsonb_array_elements(p_lines) line
    group by line ->> 'variant_id', line ->> 'batch_id'
    having count(*) > 1
  ) then
    raise exception 'pos_quote_invalid' using errcode = '22023';
  end if;
  if p_method = 'shipment' and (
    customer_email is null
    or jsonb_typeof(address) <> 'object'
    or nullif(pg_catalog.btrim(address ->> 'line1'), '') is null
    or nullif(pg_catalog.btrim(address ->> 'city'), '') is null
    or pg_catalog.upper(pg_catalog.btrim(address ->> 'region')) <> p_region
    or nullif(pg_catalog.btrim(address ->> 'postal_code'), '') is null
    or pg_catalog.upper(coalesce(nullif(pg_catalog.btrim(address ->> 'country'), ''), 'US')) <> 'US'
  ) then
    raise exception 'pos_shipping_customer_required' using errcode = '22023';
  end if;

  select * into tenant from public.tenants where id = p_client and deleted_at is null;
  if tenant.id is null
    or not tenant.sales_tax_enabled
    or not exists(
      select 1 from public.pos_tax_coverages coverage
      where coverage.client_tenant_id = p_client
        and coverage.country_code = 'US'
        and coverage.region = p_region
        and coverage.status = 'active'
    )
  then
    raise exception 'pos_tax_coverage_required' using errcode = '23514';
  end if;
  if p_discount > 0
    and not app_private.has_fulfillment_client_capability(actor, p_client, 'client.pos.manage')
  then
    raise exception 'pos_discount_manager_required' using errcode = '42501';
  end if;

  if tenant.slug = 'strada-vitality' then
    select * into organization
    from public.bulk_buyer_accounts account
    where account.id = p_organization
      and account.tenant_id = p_client
      and account.active
      and account.pricing_tier in ('tier_2', 'tier_3')
    for share;
    if organization.id is null then
      raise exception 'pos_organization_tier_required' using errcode = '23514';
    end if;
  elsif p_organization is not null then
    raise exception 'pos_organization_not_supported' using errcode = '22023';
  end if;

  for entry in select value from jsonb_array_elements(p_lines)
  loop
    if jsonb_typeof(entry -> 'quantity') <> 'number'
      or (entry ->> 'quantity') !~ '^[0-9]+$'
    then
      raise exception 'pos_quote_invalid' using errcode = '22023';
    end if;
    line_quantity := (entry ->> 'quantity')::integer;
    select * into variant
    from public.product_variants
    where id = (entry ->> 'variant_id')::uuid
      and tenant_id = p_client
      and status = 'active'
      and currency = 'USD'
      and deleted_at is null;
    select * into batch
    from public.batches
    where id = (entry ->> 'batch_id')::uuid
      and tenant_id = p_client
      and variant_id = variant.id
      and status = 'available'
      and deleted_at is null;
    if variant.id is null
      or batch.id is null
      or line_quantity <= 0
      or batch.quantity_available < line_quantity
      or not exists(
        select 1 from public.fulfillment_stock_balances balance
        where balance.stock_owner_tenant_id = p_client
          and balance.location_id = p_location
          and balance.batch_id = batch.id
          and balance.quantity_on_hand >= line_quantity
      )
    then
      raise exception 'pos_stock_unavailable' using errcode = '23514';
    end if;
  end loop;

  for requested in
    select (line.value ->> 'variant_id')::uuid as variant_id,
      sum((line.value ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_lines) line(value)
    group by (line.value ->> 'variant_id')::uuid
  loop
    select * into variant from public.product_variants where id = requested.variant_id;
    if tenant.slug = 'strada-vitality' then
      tier_price := null;
      select * into tier_price
      from public.pos_organization_tier_prices price
      where price.tenant_id = p_client and price.sku = variant.sku;
      if tier_price.sku is null then
        raise exception 'pos_tier_price_unavailable' using errcode = '23514';
      end if;
      if organization.pricing_tier = 'tier_2' then
        selected_individual := tier_price.tier_2_individual_cents;
        selected_kit := tier_price.tier_2_kit_cents;
      else
        selected_individual := tier_price.tier_3_individual_cents;
        selected_kit := tier_price.tier_3_kit_cents;
      end if;
      priced_total := app_private.pos_tier_line_total(
        selected_individual, selected_kit, requested.quantity
      );
    else
      selected_individual := variant.price_cents;
      selected_kit := variant.price_cents * 10;
      priced_total := variant.price_cents * requested.quantity;
    end if;
    if priced_total is null or subtotal::bigint + priced_total > 2000000000 then
      raise exception 'pos_quote_invalid' using errcode = '22023';
    end if;
    subtotal := subtotal + priced_total;
  end loop;
  if p_discount > subtotal then raise exception 'pos_discount_invalid' using errcode = '22023'; end if;

  taxable := subtotal - p_discount;
  tax := ((taxable::bigint * tenant.sales_tax_rate_millionths::bigint + 500000) / 1000000)::integer;
  total := taxable + tax;
  p_customer := jsonb_build_object(
    'name', customer_name,
    'email', customer_email,
    'phone', customer_phone,
    'organization', case when organization.id is null then null else jsonb_build_object(
      'id', organization.id,
      'name', organization.name,
      'pricing_tier', organization.pricing_tier,
      'commercial_version', organization.commercial_version
    ) end,
    'address', case when p_method = 'shipment' then jsonb_build_object(
      'name', coalesce(nullif(pg_catalog.btrim(address ->> 'name'), ''), customer_name),
      'line1', pg_catalog.btrim(address ->> 'line1'),
      'line2', nullif(pg_catalog.btrim(address ->> 'line2'), ''),
      'city', pg_catalog.btrim(address ->> 'city'),
      'region', p_region,
      'postal_code', pg_catalog.btrim(address ->> 'postal_code'),
      'country', 'US',
      'fulfillment_method', 'shipment'
    ) else jsonb_build_object(
      'name', customer_name,
      'fulfillment_method', 'local_handover'
    ) end
  );
  payload := jsonb_build_object(
    'client', p_client, 'register', p_register, 'location', p_location,
    'method', p_method, 'country', p_country, 'region', p_region,
    'lines', p_lines, 'discount', p_discount,
    'organization', p_organization, 'customer', p_customer
  );
  replay := app_private.begin_fulfillment_access_request(actor, p_request, 'pos_quote_v3', payload);
  if replay is not null then return replay; end if;

  insert into public.pos_quotes(
    client_tenant_id, location_id, register_id, actor_user_id,
    fulfillment_method, country_code, region, currency,
    subtotal_cents, discount_cents, taxable_amount_cents,
    tax_rate_millionths, tax_cents, total_cents, customer_snapshot,
    organization_account_id, organization_pricing_tier,
    organization_commercial_version, expires_at, request_id
  ) values (
    p_client, p_location, p_register, actor,
    p_method, p_country, p_region, 'USD', subtotal, p_discount, taxable,
    tenant.sales_tax_rate_millionths, tax, total, p_customer,
    organization.id, organization.pricing_tier, organization.commercial_version,
    now() + interval '30 minutes', p_request
  ) returning * into quote;

  for requested in
    select (line.value ->> 'variant_id')::uuid as variant_id,
      sum((line.value ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_lines) line(value)
    group by (line.value ->> 'variant_id')::uuid
  loop
    select * into variant from public.product_variants where id = requested.variant_id;
    if tenant.slug = 'strada-vitality' then
      tier_price := null;
      select * into tier_price
      from public.pos_organization_tier_prices price
      where price.tenant_id = p_client and price.sku = variant.sku;
      if organization.pricing_tier = 'tier_2' then
        selected_individual := tier_price.tier_2_individual_cents;
        selected_kit := tier_price.tier_2_kit_cents;
      else
        selected_individual := tier_price.tier_3_individual_cents;
        selected_kit := tier_price.tier_3_kit_cents;
      end if;
      priced_total := app_private.pos_tier_line_total(
        selected_individual, selected_kit, requested.quantity
      );
    else
      selected_individual := variant.price_cents;
      priced_total := variant.price_cents * requested.quantity;
    end if;
    remaining_quantity := requested.quantity;
    remaining_total := priced_total;
    select name into product_name from public.products where id = variant.product_id;
    for entry in
      select line.value
      from jsonb_array_elements(p_lines) line(value)
      where (line.value ->> 'variant_id')::uuid = requested.variant_id
      order by line.value ->> 'batch_id'
    loop
      line_quantity := (entry ->> 'quantity')::integer;
      allocated_total := case
        when line_quantity = remaining_quantity then remaining_total
        else (remaining_total::bigint * line_quantity / remaining_quantity)::integer
      end;
      insert into public.pos_quote_lines(
        quote_id, variant_id, batch_id, product_name, sku,
        quantity, unit_price_cents, line_total_cents
      ) values (
        quote.id, variant.id, (entry ->> 'batch_id')::uuid,
        product_name, variant.sku, line_quantity,
        selected_individual, allocated_total
      );
      remaining_quantity := remaining_quantity - line_quantity;
      remaining_total := remaining_total - allocated_total;
    end loop;
  end loop;

  result := jsonb_build_object(
    'quote_id', quote.id,
    'version', quote.version,
    'expires_at', quote.expires_at,
    'currency', 'USD',
    'organization_account_id', organization.id,
    'organization_pricing_tier', organization.pricing_tier,
    'subtotal_cents', subtotal,
    'discount_cents', p_discount,
    'tax_cents', tax,
    'total_cents', total
  );
  return app_private.finish_fulfillment_access_request(
    actor, p_request, 'pos_quote_v3', payload, result
  );
end
$$;
-- source: supabase/migrations/20260915170000_fulfillment_pos_seller_ordering.sql


create or replace function public.read_fulfillment_operations(p_tenant uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare workspace jsonb;
begin
  workspace := app_private.require_fulfillment_workspace(p_tenant);
  return jsonb_build_object(
    'workspace', workspace,
    'pos_enabled', exists (
      select 1
      from public.fulfillment_client_relationships relationship
      join public.fulfillment_client_entitlements entitlement
        on entitlement.client_tenant_id = relationship.client_tenant_id
        and entitlement.status = 'active'
      where relationship.client_tenant_id = p_tenant
        and relationship.status = 'active'
    ),
    'metrics', jsonb_build_object(
      'open_orders', (
        select count(*) from public.orders orders
        where orders.tenant_id = p_tenant
          and orders.deleted_at is null
          and orders.status not in ('cancelled', 'shipped', 'delivered')
          and (
            exists (select 1 from public.bulk_buyer_orders bulk where bulk.tenant_id = p_tenant and bulk.order_id = orders.id)
            or exists (select 1 from public.pos_sales sale where sale.client_tenant_id = p_tenant and sale.order_id = orders.id)
          )
      ),
      'awaiting_fulfillment', (
        select count(*) from public.orders orders
        where orders.tenant_id = p_tenant
          and orders.deleted_at is null
          and orders.payment_status = 'paid'
          and orders.status in ('paid', 'processing')
          and not orders.compliance_hold
          and (
            exists (select 1 from public.bulk_buyer_orders bulk where bulk.tenant_id = p_tenant and bulk.order_id = orders.id)
            or exists (select 1 from public.pos_sales sale where sale.client_tenant_id = p_tenant and sale.order_id = orders.id)
          )
      ),
      'inventory_batches', (select count(*) from public.batches batch where batch.tenant_id = p_tenant and batch.deleted_at is null),
      'shipments_today', (
        select count(*) from public.shipments shipment
        where shipment.tenant_id = p_tenant
          and shipment.deleted_at is null
          and shipment.shipped_at >= date_trunc('day', now())
          and (
            exists (select 1 from public.bulk_buyer_orders bulk where bulk.tenant_id = p_tenant and bulk.order_id = shipment.order_id)
            or exists (select 1 from public.pos_sales sale where sale.client_tenant_id = p_tenant and sale.order_id = shipment.order_id)
          )
      )
    ),
    'orders', coalesce((
      select jsonb_agg(to_jsonb(item) order by item.created_at desc)
      from (
        select orders.id, orders.order_number, orders.status, orders.created_at,
          orders.payment_status = 'paid' and not orders.compliance_hold as released,
          case when orders.payment_status = 'paid' and not orders.compliance_hold then orders.shipping_address else null end as shipping_address,
          coalesce((
            select jsonb_agg(jsonb_build_object('name', line.product_name, 'sku', line.sku, 'quantity', line.quantity))
            from public.order_items line where line.order_id = orders.id and line.tenant_id = p_tenant
          ), '[]'::jsonb) as items,
          exists (
            select 1 from public.tenant_managed_fulfillment_work_orders managed
            where managed.order_id = orders.id and managed.tenant_id = p_tenant
          ) as managed,
          case when exists (
            select 1 from public.pos_sales sale
            where sale.client_tenant_id = p_tenant and sale.order_id = orders.id
          ) then 'pos' else 'bulk' end as source
        from public.orders orders
        where orders.tenant_id = p_tenant
          and orders.deleted_at is null
          and (
            exists (select 1 from public.bulk_buyer_orders bulk where bulk.tenant_id = p_tenant and bulk.order_id = orders.id)
            or exists (select 1 from public.pos_sales sale where sale.client_tenant_id = p_tenant and sale.order_id = orders.id)
          )
        order by orders.created_at desc
        limit 100
      ) item
    ), '[]'::jsonb),
    'inventory', coalesce((
      select jsonb_agg(to_jsonb(item))
      from (
        select batch.id, batch.lot_number, batch.status, batch.quantity_available,
          product.name, variant.sku
        from public.batches batch
        join public.products product on product.id = batch.product_id and product.tenant_id = batch.tenant_id
        left join public.product_variants variant on variant.id = batch.variant_id and variant.tenant_id = batch.tenant_id
        where batch.tenant_id = p_tenant
          and batch.deleted_at is null
          and product.deleted_at is null
        order by batch.lot_number, batch.id
        limit 200
      ) item
    ), '[]'::jsonb),
    'shipments', coalesce((
      select jsonb_agg(to_jsonb(item))
      from (
        select shipment.id, orders.order_number, shipment.status,
          shipment.carrier, shipment.tracking_number, shipment.shipped_at
        from public.shipments shipment
        join public.orders orders on orders.id = shipment.order_id and orders.tenant_id = shipment.tenant_id
        where shipment.tenant_id = p_tenant
          and shipment.deleted_at is null
          and orders.deleted_at is null
          and (
            exists (select 1 from public.bulk_buyer_orders bulk where bulk.tenant_id = p_tenant and bulk.order_id = shipment.order_id)
            or exists (select 1 from public.pos_sales sale where sale.client_tenant_id = p_tenant and sale.order_id = shipment.order_id)
          )
        order by shipment.created_at desc
        limit 100
      ) item
    ), '[]'::jsonb)
  );
end
$$;
-- source: supabase/migrations/20260916031000_fulfillment_order_attribution.sql
-- Include immutable individual attribution in the existing scoped order projection.
-- Add date-aware stock review and a 30-day expiry queue; preserve existing access guards.
-- Read-only dashboard projections. Existing mobile/legacy RPCs stay unchanged.
create or replace function public.read_fulfillment_operations_v2(p_tenant uuid, p_view text default 'dashboard', p_filter text default 'all', p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare workspace jsonb;
begin
  workspace := app_private.require_fulfillment_workspace(p_tenant);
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
      'filter',p_filter,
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
end $$;
-- source: supabase/migrations/20260916032000_fulfillment_packing_sheet.sql
-- Client-scoped packing worksheet; reading it does not verify or dispatch stock.
create or replace function public.read_fulfillment_packing_sheet(p_tenant uuid,p_order uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare workspace jsonb; item public.orders;
begin
  workspace := app_private.require_fulfillment_workspace(p_tenant);
  select o.* into item from public.orders o where o.id=p_order and o.tenant_id=p_tenant and o.deleted_at is null
    and (exists(select 1 from public.bulk_buyer_orders b where b.order_id=o.id and b.tenant_id=p_tenant)
      or exists(select 1 from public.pos_sales s where s.order_id=o.id and s.client_tenant_id=p_tenant));
  if item.id is null then raise exception 'fulfillment_order_not_found' using errcode='42501'; end if;
  if item.payment_status <> 'paid' or item.compliance_hold or item.status in ('cancelled','refunded') then
    raise exception 'fulfillment_order_not_released' using errcode='23514';
  end if;
  return jsonb_build_object(
    'workspace',workspace,'order_id',item.id,'order_number',item.order_number,'created_at',item.created_at,
    'status',item.status,'shipping_address',item.shipping_address,
    'submitted_by_code',(select code from public.fulfillment_user_codes where user_id=coalesce(
      (select requested_by from public.bulk_buyer_orders where order_id=p_order and tenant_id=p_tenant),
      (select actor_user_id from public.pos_sales where order_id=p_order and client_tenant_id=p_tenant))),
    'items',coalesce((select jsonb_agg(jsonb_build_object(
      'id',i.id,'name',i.product_name,'sku',i.sku,'quantity',i.quantity,
      'lots',coalesce((select jsonb_agg(jsonb_build_object('lot_number',b.lot_number,'quantity',r.quantity,
        'status',b.status,'expires_at',b.expires_at,'needs_review',b.status <> 'available' or coalesce(b.expires_at < (now() at time zone 'UTC')::date,false)) order by b.expires_at nulls last,b.id)
        from public.order_inventory_reservations r join public.batches b on b.id=r.batch_id and b.tenant_id=p_tenant
        where r.tenant_id=p_tenant and r.order_id=p_order and r.order_item_id=i.id and r.status in ('reserved','allocated') and b.deleted_at is null),'[]'::jsonb)
    ) order by i.created_at,i.id) from public.order_items i where i.order_id=p_order and i.tenant_id=p_tenant),'[]'::jsonb),
    'shipments',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'carrier',s.carrier,'tracking_number',s.tracking_number,'status',s.status,'shipped_at',s.shipped_at) order by s.created_at,s.id)
      from public.shipments s where s.order_id=p_order and s.tenant_id=p_tenant and s.deleted_at is null),'[]'::jsonb)
  );
end $$;
-- source: supabase/migrations/20260915220000_fulfillment_workspace_settings.sql


create or replace function public.read_fulfillment_workspace_profile(p_tenant uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor();
begin
  perform app_private.require_fulfillment_workspace(p_tenant);
  return (select jsonb_build_object(
    'name', tenant.name, 'support_email', tenant.support_email, 'updated_at', tenant.updated_at,
    'can_manage', app_private.has_fulfillment_client_capability(actor, p_tenant, 'client.settings.manage')
  ) from public.tenants tenant where tenant.id = p_tenant and tenant.status = 'active' and tenant.deleted_at is null);
end
$$;
-- source: supabase/migrations/20260915153000_fulfillment_payment_hardware.sql


create or replace function public.read_pos_hardware_workspace(p_client uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();begin if not (app_private.has_fulfillment_client_capability(actor,p_client,'client.pos.manage') or app_private.has_fulfillment_client_capability(actor,p_client,'client.pos.checkout')) then raise exception 'pos_hardware_access_required' using errcode='42501';end if;
 return jsonb_build_object('capabilities',coalesce((select jsonb_agg(to_jsonb(c) order by c.capability) from(select cap.id,cap.payment_provider_id,cap.capability,cap.country_code,cap.model,cap.status,cap.version from public.pos_hardware_capabilities cap where cap.client_tenant_id=p_client)c),'[]'::jsonb),
 'readers',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at) from(select reader.id,reader.payment_provider_id,reader.capability_id,reader.location_id,reader.register_id,reader.model,reader.status,reader.version,reader.created_at from public.pos_reader_registrations reader where reader.client_tenant_id=p_client and (app_private.has_fulfillment_client_capability(actor,p_client,'client.pos.manage') or reader.register_id is null or app_private.can_operate_pos_register(actor,reader.register_id)))r),'[]'::jsonb),
 'attempts',coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at desc) from(select attempt.id,attempt.sale_id,attempt.reader_registration_id,attempt.provider_type,attempt.status,attempt.amount_cents,attempt.currency,attempt.version,attempt.created_at from public.pos_hardware_payment_attempts attempt join public.pos_sales sale on sale.id=attempt.sale_id where attempt.client_tenant_id=p_client and (sale.actor_user_id=actor or app_private.has_fulfillment_client_capability(actor,p_client,'client.pos.manage')) limit 50)a),'[]'::jsonb));end$$;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql


create or replace function public.read_pos_workspace(p_client uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();begin
 if not (app_private.has_fulfillment_client_capability(actor,p_client,'client.pos.manage') or app_private.has_fulfillment_client_capability(actor,p_client,'client.pos.checkout')) then raise exception 'pos_access_required' using errcode='42501';end if;
 return jsonb_build_object(
  'registers',coalesce((select jsonb_agg(to_jsonb(r) order by r.name) from(select register.id,register.location_id,location.name location_name,register.code,register.name,register.status,register.accepts_cash,register.version from public.pos_registers register join public.fulfillment_locations location on location.id=register.location_id where register.client_tenant_id=p_client and (app_private.has_fulfillment_client_capability(actor,p_client,'client.pos.manage') or app_private.can_operate_pos_register(actor,register.id)))r),'[]'::jsonb),
  'sellable_stock',coalesce((select jsonb_agg(to_jsonb(i) order by i.product_name,i.sku,i.lot_number) from(select balance.location_id,balance.batch_id,batch.variant_id,product.name product_name,variant.sku,batch.lot_number,variant.price_cents,balance.quantity_on_hand
    from public.fulfillment_stock_balances balance join public.batches batch on batch.id=balance.batch_id join public.product_variants variant on variant.id=batch.variant_id join public.products product on product.id=variant.product_id
    where balance.stock_owner_tenant_id=p_client and balance.quantity_on_hand>0 and batch.status='available' and batch.deleted_at is null and variant.status='active' and variant.deleted_at is null
      and exists(select 1 from public.pos_registers register where register.client_tenant_id=p_client and register.location_id=balance.location_id and register.status='active' and (app_private.has_fulfillment_client_capability(actor,p_client,'client.pos.manage') or app_private.can_operate_pos_register(actor,register.id))))i),'[]'::jsonb),
  'payment_providers',coalesce((select jsonb_agg(to_jsonb(p) order by p.display_name) from(select provider.id,provider.provider_type,provider.display_name from public.payment_providers provider where provider.tenant_id=p_client and provider.is_default and provider.status='active' and provider.onboarding_status='connected' and provider.health_status='healthy' and provider.deleted_at is null and provider.provider_type in('square','stripe_connect','stripe_direct'))p),'[]'::jsonb),
  'open_sessions',coalesce((select jsonb_agg(to_jsonb(s) order by s.opened_at desc) from(select session.id,session.register_id,session.actor_user_id,session.opening_cash_cents,session.opened_at,session.version from public.pos_register_sessions session where session.client_tenant_id=p_client and session.status='open' and (session.actor_user_id=actor or app_private.has_fulfillment_client_capability(actor,p_client,'client.pos.manage')))s),'[]'::jsonb),
  'quotes',coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc) from(select quote.id,quote.register_id,quote.location_id,quote.fulfillment_method,quote.subtotal_cents,quote.discount_cents,quote.tax_cents,quote.total_cents,quote.status,quote.expires_at,quote.version,quote.created_at from public.pos_quotes quote where quote.client_tenant_id=p_client and quote.actor_user_id=actor and quote.status='open' and quote.expires_at>now() limit 20)q),'[]'::jsonb),
  'sales',coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at desc) from(select sale.id,sale.order_id,orders.order_number,sale.register_id,sale.actor_user_id,sale.payment_method,sale.status,sale.net_sales_cents,sale.created_at from public.pos_sales sale join public.orders orders on orders.id=sale.order_id where sale.client_tenant_id=p_client and (sale.actor_user_id=actor or app_private.has_fulfillment_client_capability(actor,p_client,'client.pos.manage')) limit 100)s),'[]'::jsonb)
 );end$$;
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql


create or replace function public.receive_fulfillment_return(p_link uuid,p_location uuid,p_lines jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare actor uuid:=app_private.require_fulfillment_actor();link public.fulfillment_linked_orders;retail public.orders;location public.fulfillment_locations;
 entry jsonb;item public.order_items;batch public.batches;returned integer;return_row public.fulfillment_returns;payload jsonb;replay jsonb;result jsonb;prior_status text;prior_version integer;
begin
 select * into link from public.fulfillment_linked_orders where id=p_link;
 select * into location from public.fulfillment_locations where id=p_location and client_tenant_id=link.client_tenant_id and status='active';
 select * into retail from public.orders where id=link.retail_order_id;
 if link.id is null or location.id is null or retail.status not in('shipped','delivered','refunded') or jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then raise exception 'fulfillment_return_invalid' using errcode='23514';end if;
 if not app_private.has_fulfillment_client_capability(actor,link.client_tenant_id,'client.orders.refund')
  or not app_private.can_work_fulfillment_location(actor,p_location,array['manager','receiver']) then raise exception 'fulfillment_return_receive_required' using errcode='42501';end if;
 for entry in select value from jsonb_array_elements(p_lines) loop
  select * into item from public.order_items where id=(entry->>'order_item_id')::uuid and order_id=retail.id and tenant_id=link.client_tenant_id;
  select * into batch from public.batches where id=(entry->>'destination_batch_id')::uuid and tenant_id=link.client_tenant_id
    and variant_id=item.variant_id and status='quarantined' and deleted_at is null;
  select coalesce(sum(return_line.quantity),0)::integer into returned from public.fulfillment_return_lines return_line
    join public.fulfillment_returns prior on prior.id=return_line.return_id where prior.linked_order_id=link.id and return_line.order_item_id=item.id;
  if item.id is null or batch.id is null or (entry->>'quantity')::integer<=0 or returned+(entry->>'quantity')::integer>item.quantity then raise exception 'fulfillment_return_line_invalid' using errcode='23514';end if;
 end loop;
 payload:=jsonb_build_object('linked_order_id',p_link,'location_id',p_location,'lines',p_lines);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'receive_return',payload);if replay is not null then return replay;end if;
 prior_status:=link.status;prior_version:=link.version;
 insert into public.fulfillment_returns(linked_order_id,client_tenant_id,location_id,received_by,request_id)
 values(link.id,link.client_tenant_id,p_location,actor,p_request) returning * into return_row;
 for entry in select value from jsonb_array_elements(p_lines) loop
  select * into item from public.order_items where id=(entry->>'order_item_id')::uuid;
  select * into batch from public.batches where id=(entry->>'destination_batch_id')::uuid for update;
  update public.batches set quantity_received=quantity_received+(entry->>'quantity')::integer,updated_at=now() where id=batch.id;
  insert into public.fulfillment_return_lines(return_id,order_item_id,destination_batch_id,quantity)
   values(return_row.id,item.id,batch.id,(entry->>'quantity')::integer);
  perform app_private.apply_fulfillment_stock_delta(link.client_tenant_id,null,p_location,batch.id,(entry->>'quantity')::integer,
   'return_receive','return',return_row.id,p_request,actor);
 end loop;
 update public.fulfillment_linked_orders set status='review_required',hold_code='return_review',version=version+1,updated_at=now() where id=link.id returning * into link;
 insert into public.fulfillment_linked_order_events(linked_order_id,event_type,from_status,to_status,from_version,to_version,actor_user_id,request_id,evidence)
 values(link.id,'review_required',prior_status,'review_required',prior_version,link.version,actor,p_request,jsonb_build_object('return_id',return_row.id,'payment_changed',false));
 result:=jsonb_build_object('return_id',return_row.id,'status',return_row.status,'payment_changed',false);
 return app_private.finish_fulfillment_access_request(actor,p_request,'receive_return',payload,result);
end $$;
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql


create or replace function public.receive_fulfillment_transfer(
 p_transfer uuid,p_expected_version integer,p_received_lines jsonb,p_request uuid
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare actor uuid:=app_private.require_fulfillment_actor(); transfer public.fulfillment_transfers; destination public.fulfillment_locations;
 line public.fulfillment_transfer_lines; received integer; discrepancy integer; final_status text:='received'; payload jsonb; replay jsonb; result jsonb;
begin
 select * into transfer from public.fulfillment_transfers where id=p_transfer for update;
 if not found or transfer.status<>'dispatched' or transfer.version is distinct from p_expected_version or jsonb_typeof(p_received_lines)<>'array' then
   raise exception 'fulfillment_transfer_changed' using errcode='40001'; end if;
 if not app_private.can_work_fulfillment_location(actor,transfer.destination_location_id,array['manager','receiver']) then raise exception 'fulfillment_transfer_receive_required' using errcode='42501'; end if;
 payload:=jsonb_build_object('transfer_id',p_transfer,'expected_version',p_expected_version,'received_lines',p_received_lines);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'receive_transfer',payload); if replay is not null then return replay; end if;
 select * into destination from public.fulfillment_locations where id=transfer.destination_location_id;
 for line in select * from public.fulfillment_transfer_lines where transfer_id=transfer.id order by batch_id for update loop
   select (entry->>'quantity_received')::integer into received from jsonb_array_elements(p_received_lines) entry
    where (entry->>'line_id')::uuid=line.id;
   if received is null or received<0 or received>line.quantity_sent then raise exception 'fulfillment_transfer_receipt_invalid' using errcode='22023'; end if;
   discrepancy:=line.quantity_sent-received;
   if discrepancy>0 then final_status:='exception'; end if;
   update public.fulfillment_transfer_lines set quantity_received=received,discrepancy_quantity=discrepancy,version=version+1 where id=line.id;
   if received>0 then
     if transfer.title_transfer then
       update public.batches set quantity_received=quantity_received+received,updated_at=now()
         where id=line.destination_batch_id and tenant_id=transfer.destination_owner_tenant_id and status='quarantined' and deleted_at is null;
       if not found then raise exception 'fulfillment_title_batch_mapping_required' using errcode='23514'; end if;
     else
       update public.batches set quantity_available=quantity_available+received,updated_at=now()
         where id=line.batch_id and tenant_id=transfer.stock_owner_tenant_id and deleted_at is null;
       if not found then raise exception 'fulfillment_batch_invalid' using errcode='23514'; end if;
     end if;
     perform app_private.apply_fulfillment_stock_delta(transfer.destination_owner_tenant_id,destination.provider_id,
       destination.id,case when transfer.title_transfer then line.destination_batch_id else line.batch_id end,received,
       case when transfer.title_transfer then 'title_receive' else 'transfer_receive' end,'transfer',transfer.id,p_request,actor);
   end if;
 end loop;
 update public.fulfillment_transfers set status=final_status,version=version+1,received_by=actor,received_at=now(),updated_at=now()
  where id=transfer.id returning * into transfer;
 insert into public.fulfillment_transfer_events(transfer_id,event_type,from_status,to_status,from_version,to_version,actor_user_id,request_id,evidence)
 values(transfer.id,case when final_status='exception' then 'exception' else 'received' end,'dispatched',final_status,p_expected_version,transfer.version,actor,p_request,
   jsonb_build_object('received_lines',p_received_lines));
 result:=jsonb_build_object('transfer_id',transfer.id,'status',transfer.status,'version',transfer.version);
 return app_private.finish_fulfillment_access_request(actor,p_request,'receive_transfer',payload,result);
end $$;
-- source: supabase/migrations/20260915170000_fulfillment_pos_seller_ordering.sql


create or replace function public.record_fulfillment_tracking(
  p_tenant uuid,
  p_order uuid,
  p_request uuid,
  p_carrier text,
  p_tracking text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  workspace jsonb;
  order_row public.orders;
  existing public.shipments;
  shipment_id uuid;
begin
  workspace := app_private.require_fulfillment_workspace(p_tenant);
  if (workspace ->> 'can_ship')::boolean is not true
    or not (
      exists (
        select 1 from public.bulk_buyer_orders
        where tenant_id = p_tenant and order_id = p_order
      )
      or exists (
        select 1 from public.pos_sales
        where client_tenant_id = p_tenant and order_id = p_order
      )
    )
  then
    raise exception 'fulfillment_access_denied' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.bulk_buyer_orders
    where tenant_id = p_tenant and order_id = p_order
  ) then
    return public.record_bulk_warehouse_shipment(p_order, p_request, p_carrier, p_tracking);
  end if;

  if p_request is null
    or p_carrier is null
    or p_tracking is null
    or char_length(pg_catalog.btrim(p_carrier)) not between 2 and 80
    or char_length(pg_catalog.btrim(p_tracking)) not between 4 and 120
    or p_carrier ~ '[[:cntrl:]]'
    or p_tracking ~ '[[:cntrl:]]'
  then
    raise exception 'fulfillment_invalid_shipment' using errcode = '22023';
  end if;
  select * into order_row
  from public.orders
  where id = p_order and tenant_id = p_tenant
  for update;
  if order_row.id is null
    or order_row.payment_status <> 'paid'
    or order_row.compliance_hold
    or order_row.deleted_at is not null
    or order_row.status not in ('paid', 'processing', 'shipped')
  then
    raise exception 'fulfillment_shipment_not_ready' using errcode = '23514';
  end if;
  select * into existing from public.shipments where id = p_request;
  if found then
    if existing.order_id = order_row.id
      and existing.tenant_id = order_row.tenant_id
      and existing.carrier = pg_catalog.btrim(p_carrier)
      and existing.tracking_number = pg_catalog.btrim(p_tracking)
    then
      return existing.id;
    end if;
    raise exception 'fulfillment_request_conflict' using errcode = '23505';
  end if;
  if exists (select 1 from public.tenant_managed_fulfillment_work_orders where order_id = order_row.id)
    or exists (select 1 from public.shipments where order_id = order_row.id and deleted_at is null)
    or exists (
      select 1 from public.order_items item
      where item.order_id = order_row.id
        and not exists (
          select 1 from public.order_inventory_reservations reservation
          where reservation.order_item_id = item.id
            and reservation.status = 'allocated'
            and reservation.quantity = item.quantity
        )
    )
  then
    raise exception 'fulfillment_shipment_not_ready' using errcode = '23514';
  end if;
  insert into public.shipments(
    id, tenant_id, order_id, carrier, tracking_number, status, shipped_at
  ) values (
    p_request, order_row.tenant_id, order_row.id,
    pg_catalog.btrim(p_carrier), pg_catalog.btrim(p_tracking), 'in_transit', now()
  ) returning id into shipment_id;
  update public.orders set status = 'shipped', updated_at = now() where id = order_row.id;
  insert into public.shipment_events(tenant_id, shipment_id, status, details)
  values(order_row.tenant_id, shipment_id, 'in_transit', 'Manual tracking recorded in Strada Fulfillment.');
  insert into public.order_status_events(
    tenant_id, order_id, status, note, actor_user_id, actor_label
  ) values (
    order_row.tenant_id, order_row.id, 'shipped',
    'Manual tracking recorded; this is not proof of a purchased platform label.',
    auth.uid(), 'Strada Fulfillment'
  );
  return shipment_id;
end
$$;
-- source: supabase/migrations/20260915153000_fulfillment_payment_hardware.sql


create or replace function public.begin_pos_hardware_sale(p_quote uuid,p_expected_version integer,p_reader uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();quote public.pos_quotes;reader public.pos_reader_registrations;provider public.payment_providers;sale public.pos_sales;transaction public.payment_transactions;attempt public.pos_hardware_payment_attempts;payload jsonb;replay jsonb;result jsonb;begin
 select * into quote from public.pos_quotes where id=p_quote;select * into reader from public.pos_reader_registrations where id=p_reader and client_tenant_id=quote.client_tenant_id and location_id=quote.location_id and (register_id is null or register_id=quote.register_id) and status='active';
 select * into provider from public.payment_providers where id=reader.payment_provider_id and tenant_id=quote.client_tenant_id and status='active' and onboarding_status='connected' and health_status='healthy' and deleted_at is null;
 if reader.id is null or provider.id is null or not exists(select 1 from public.pos_hardware_capabilities where id=reader.capability_id and status='enabled') then raise exception 'pos_reader_unavailable' using errcode='23514';end if;
 payload:=jsonb_build_object('quote',p_quote,'version',p_expected_version,'reader',p_reader);replay:=app_private.begin_fulfillment_access_request(actor,p_request,'begin_pos_hardware_sale',payload);if replay is not null then return replay;end if;
 sale:=app_private.consume_pos_quote(actor,p_quote,p_expected_version,'hardware',null);insert into public.payment_transactions(tenant_id,order_id,provider_id,provider_type,status,amount_cents,currency,payment_method,raw_response)
 values(sale.client_tenant_id,sale.order_id,provider.id,provider.provider_type,'pending',quote.total_cents,'USD','card',jsonb_build_object('pos_sale_id',sale.id,'reader_registration_id',reader.id)) returning * into transaction;
 insert into public.pos_hardware_payment_attempts(sale_id,client_tenant_id,payment_provider_id,reader_registration_id,payment_transaction_id,provider_type,amount_cents,request_id)
 values(sale.id,sale.client_tenant_id,provider.id,reader.id,transaction.id,provider.provider_type,quote.total_cents,p_request) returning * into attempt;
 result:=jsonb_build_object('attempt_id',attempt.id,'sale_id',sale.id,'order_id',sale.order_id,'payment_transaction_id',transaction.id,'provider_id',provider.id,'provider_type',provider.provider_type,'reader_device_id',reader.provider_device_id,'reader_model',reader.model,'amount_cents',attempt.amount_cents,'currency',attempt.currency);
 return app_private.finish_fulfillment_access_request(actor,p_request,'begin_pos_hardware_sale',payload,result);end$$;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql


create or replace function public.begin_pos_online_sale(p_quote uuid,p_expected_version integer,p_provider uuid,p_customer_email text,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();quote public.pos_quotes;provider public.payment_providers;sale public.pos_sales;transaction public.payment_transactions;attempt public.pos_payment_attempts;payload jsonb;replay jsonb;result jsonb;begin
 select * into quote from public.pos_quotes where id=p_quote;select * into provider from public.payment_providers where id=p_provider and tenant_id=quote.client_tenant_id and is_default and status='active' and onboarding_status='connected' and health_status='healthy' and deleted_at is null and provider_type in('square','stripe_connect','stripe_direct');
 if provider.id is null then raise exception 'pos_online_provider_required' using errcode='23514';end if;
 if lower(btrim(coalesce(p_customer_email,'')))!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'pos_customer_email_required' using errcode='22023';end if;
 payload:=jsonb_build_object('quote',p_quote,'version',p_expected_version,'provider',p_provider,'customer_email',lower(btrim(p_customer_email)));replay:=app_private.begin_fulfillment_access_request(actor,p_request,'begin_pos_online_sale',payload);if replay is not null then return replay;end if;
 sale:=app_private.consume_pos_quote(actor,p_quote,p_expected_version,'online',p_customer_email);insert into public.payment_transactions(tenant_id,order_id,provider_id,provider_type,status,amount_cents,currency,raw_response)
 values(sale.client_tenant_id,sale.order_id,provider.id,provider.provider_type,'pending',quote.total_cents,'USD',jsonb_build_object('pos_sale_id',sale.id)) returning * into transaction;
 insert into public.pos_payment_attempts(sale_id,client_tenant_id,payment_provider_id,provider_type,payment_transaction_id,amount_cents,expires_at,request_id)
 values(sale.id,sale.client_tenant_id,provider.id,provider.provider_type,transaction.id,quote.total_cents,now()+interval '30 minutes',p_request) returning * into attempt;
 result:=jsonb_build_object('sale_id',sale.id,'order_id',sale.order_id,'payment_attempt_id',attempt.id,'payment_transaction_id',transaction.id,'provider_id',provider.id,'provider_type',provider.provider_type,'amount_cents',attempt.amount_cents,'expires_at',attempt.expires_at);
 return app_private.finish_fulfillment_access_request(actor,p_request,'begin_pos_online_sale',payload,result);end$$;
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql


create or replace function public.complete_pos_cash_sale(p_quote uuid,p_expected_version integer,p_session uuid,p_cash_received integer,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$declare actor uuid:=app_private.require_fulfillment_actor();session public.pos_register_sessions;quote public.pos_quotes;sale public.pos_sales;change integer;payload jsonb;replay jsonb;result jsonb;begin
 select * into session from public.pos_register_sessions where id=p_session and status='open' and actor_user_id=actor;select * into quote from public.pos_quotes where id=p_quote;
 if session.id is null or quote.register_id<>session.register_id or p_cash_received<quote.total_cents then raise exception 'pos_cash_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('quote',p_quote,'version',p_expected_version,'session',p_session,'cash_received',p_cash_received);replay:=app_private.begin_fulfillment_access_request(actor,p_request,'complete_pos_cash_sale',payload);if replay is not null then return replay;end if;
 sale:=app_private.consume_pos_quote(actor,p_quote,p_expected_version,'cash',null);update public.pos_sales set session_id=p_session where id=sale.id returning * into sale;change:=p_cash_received-quote.total_cents;
 insert into public.pos_cash_events(session_id,event_type,amount_cents,actor_user_id,request_id,evidence) values(p_session,'sale',p_cash_received,actor,p_request,jsonb_build_object('sale_id',sale.id)),(p_session,'change',-change,actor,p_request,jsonb_build_object('sale_id',sale.id));
 insert into public.payment_transactions(tenant_id,order_id,provider_type,status,amount_cents,currency,raw_response) values(sale.client_tenant_id,sale.order_id,'cash','paid',quote.total_cents,'USD',jsonb_build_object('pos_sale_id',sale.id,'cash_received_cents',p_cash_received,'change_cents',change));
 result:=jsonb_build_object('sale_id',sale.id,'order_id',sale.order_id,'status','paid','cash_received_cents',p_cash_received,'change_cents',change);return app_private.finish_fulfillment_access_request(actor,p_request,'complete_pos_cash_sale',payload,result);end$$;
-- source: supabase/migrations/20260915170000_fulfillment_pos_seller_ordering.sql


create or replace function public.read_pos_seller_workspace(p_client uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor uuid := app_private.require_fulfillment_actor();
  workspace jsonb;
  organization_pricing boolean;
begin
  workspace := public.read_pos_workspace(p_client);
  select tenant.slug = 'strada-vitality' into organization_pricing
  from public.tenants tenant
  where tenant.id = p_client and tenant.deleted_at is null;
  workspace := jsonb_set(
    workspace,
    '{quotes}',
    coalesce((
      select jsonb_agg(to_jsonb(item) order by item.created_at desc)
      from (
        select quote.id, quote.register_id, quote.location_id,
          quote.fulfillment_method, quote.subtotal_cents,
          quote.discount_cents, quote.tax_cents, quote.total_cents,
          quote.status, quote.expires_at, quote.version, quote.created_at,
          quote.customer_snapshot, quote.organization_account_id,
          quote.organization_pricing_tier,
          coalesce((
            select jsonb_agg(jsonb_build_object(
              'product_name', line.product_name,
              'sku', line.sku,
              'quantity', line.quantity,
              'unit_price_cents', line.unit_price_cents,
              'line_total_cents', line.line_total_cents
            ) order by line.product_name, line.sku, line.id)
            from public.pos_quote_lines line
            where line.quote_id = quote.id
          ), '[]'::jsonb) as lines
        from public.pos_quotes quote
        where quote.client_tenant_id = p_client
          and quote.actor_user_id = actor
          and quote.status = 'open'
          and quote.expires_at > now()
        order by quote.created_at desc
        limit 20
      ) item
    ), '[]'::jsonb),
    true
  );
  return workspace || jsonb_build_object(
    'requires_organization_pricing', coalesce(organization_pricing, false),
    'organizations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', account.id,
        'name', account.name,
        'pricing_tier', account.pricing_tier,
        'commercial_version', account.commercial_version
      ) order by account.name, account.id)
      from public.bulk_buyer_accounts account
      where account.tenant_id = p_client and account.active
    ), '[]'::jsonb),
    'catalog', coalesce((
      select jsonb_agg(to_jsonb(item) order by item.product_name, item.variant_name, item.variant_id)
      from (
        select product.id as product_id, product.name as product_name,
          product.slug, product.short_description,
          category.name as category_name,
          variant.id as variant_id, variant.name as variant_name,
          variant.sku, variant.price_cents, variant.currency,
          tier_price.tier_2_individual_cents,
          tier_price.tier_2_kit_cents,
          tier_price.tier_3_individual_cents,
          tier_price.tier_3_kit_cents,
          tier_price.kit_quantity,
          (
            select image.url
            from public.product_images image
            where image.tenant_id = p_client
              and image.product_id = product.id
              and image.status = 'active'
              and image.deleted_at is null
            order by image.is_primary desc, image.sort_order, image.id
            limit 1
          ) as image_url,
          coalesce((
            select sum(balance.quantity_on_hand)::integer
            from public.fulfillment_stock_balances balance
            join public.batches batch on batch.id = balance.batch_id
            join public.pos_registers register
              on register.client_tenant_id = p_client
              and register.location_id = balance.location_id
              and register.status = 'active'
            where balance.stock_owner_tenant_id = p_client
              and batch.tenant_id = p_client
              and batch.variant_id = variant.id
              and batch.status = 'available'
              and batch.deleted_at is null
              and balance.quantity_on_hand > 0
              and app_private.can_operate_pos_register(actor, register.id)
          ), 0) as available_quantity,
          coalesce((
            select jsonb_agg(jsonb_build_object(
              'location_id', stock.location_id,
              'batch_id', stock.batch_id,
              'lot_number', stock.lot_number,
              'quantity_on_hand', stock.quantity_on_hand
            ) order by stock.expires_at nulls last, stock.created_at, stock.batch_id)
            from (
              select distinct balance.location_id, balance.batch_id,
                batch.lot_number, balance.quantity_on_hand,
                batch.expires_at, batch.created_at
              from public.fulfillment_stock_balances balance
              join public.batches batch on batch.id = balance.batch_id
              join public.pos_registers register
                on register.client_tenant_id = p_client
                and register.location_id = balance.location_id
                and register.status = 'active'
              where balance.stock_owner_tenant_id = p_client
                and batch.tenant_id = p_client
                and batch.variant_id = variant.id
                and batch.status = 'available'
                and batch.deleted_at is null
                and balance.quantity_on_hand > 0
                and app_private.can_operate_pos_register(actor, register.id)
            ) stock
          ), '[]'::jsonb) as batches
        from public.products product
        join public.product_variants variant
          on variant.product_id = product.id
          and variant.tenant_id = product.tenant_id
          and variant.status = 'active'
          and variant.deleted_at is null
        left join public.product_categories category on category.id = product.category_id
        left join public.pos_organization_tier_prices tier_price
          on tier_price.tenant_id = variant.tenant_id
          and tier_price.sku = variant.sku
        where product.tenant_id = p_client
          and product.status = 'active'
          and product.deleted_at is null
          and (
            not coalesce(organization_pricing, false)
            or tier_price.sku is not null
          )
      ) item
    ), '[]'::jsonb)
  );
end
$$;
-- source: supabase/migrations/20260915220000_fulfillment_workspace_settings.sql


create or replace function public.update_fulfillment_workspace_profile(
  p_tenant uuid, p_name text, p_support_email text, p_expected_updated_at timestamptz
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare actor uuid := app_private.require_fulfillment_actor(); current_tenant public.tenants;
begin
  perform app_private.require_fulfillment_workspace(p_tenant);
  if not app_private.has_fulfillment_client_capability(actor, p_tenant, 'client.settings.manage') then
    raise exception 'fulfillment_workspace_settings_required' using errcode = '42501';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 2 and 120 or p_name ~ '[[:cntrl:]]'
    or p_support_email is null or char_length(p_support_email) > 200
    or p_support_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or p_expected_updated_at is null then
    raise exception 'fulfillment_workspace_profile_invalid' using errcode = '22023';
  end if;
  select * into current_tenant from public.tenants where id = p_tenant for update;
  if current_tenant.updated_at is distinct from p_expected_updated_at then
    raise exception 'fulfillment_workspace_profile_changed' using errcode = '40001';
  end if;
  update public.tenants set name = btrim(p_name), support_email = lower(btrim(p_support_email)),
    public_contact_email = lower(btrim(p_support_email)), updated_at = clock_timestamp()
    where id = p_tenant;
  insert into public.audit_logs(tenant_id, actor_user_id, action, resource_type, resource_id, metadata)
    values(p_tenant, actor, 'Store profile updated', 'tenant', p_tenant,
      jsonb_build_object('source', 'fulfillment_workspace_settings'));
  return public.read_fulfillment_workspace_profile(p_tenant);
end
$$;
-- source: supabase/migrations/20260916010000_fulfillment_dashboard_actions.sql


-- Reuse the authorized catalog/pricing read and report register usability using
-- the same guard as checkout. Management visibility alone does not mean access.
create or replace function public.read_pos_seller_workspace_v2(p_client uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare workspace jsonb; actor uuid := app_private.require_fulfillment_actor();
begin
  workspace := public.read_pos_seller_workspace(p_client);
  return workspace || jsonb_build_object('order_setup',jsonb_build_object(
    'operable_register_ids',coalesce((
      select jsonb_agg(r.id order by r.name,r.id)
      from public.pos_registers r
      join public.fulfillment_locations l on l.id = r.location_id and l.client_tenant_id = p_client and l.status = 'active'
      where r.client_tenant_id = p_client and r.status = 'active' and app_private.can_operate_pos_register(actor,r.id)
    ),'[]'::jsonb),
    'active_location_count',(
      select count(*) from public.fulfillment_locations l
      where l.client_tenant_id = p_client and l.status = 'active'
    )
  ));
end $$;

-- SECTION: stripe-direct-gate
-- Exact source checked gate patch from 20260827010031_support_direct_stripe_native_payment_intents.sql


-- Preserve the current proof-writing implementation while extending its
-- signature-verified provider allowlist to the tenant-owned direct Stripe
-- webhook. Fail closed if the expected predecessor definition is absent.
do $$
declare
  function_definition text;
  expected_gate constant text :=
    'target_provider_type not in (''square'', ''stripe_connect'')';
  applied_gate constant text :=
    'target_provider_type not in (''square'', ''stripe_connect'', ''stripe_direct'')';
begin
  function_definition := pg_catalog.pg_get_functiondef(
    'public.process_verified_payment_webhook(text,text,text,text,text,jsonb,uuid,uuid,uuid,uuid,text,integer,text,text)'::pg_catalog.regprocedure
  );
  if pg_catalog.strpos(function_definition, expected_gate) > 0
    and pg_catalog.strpos(function_definition, applied_gate) = 0 then
    execute pg_catalog.replace(
      function_definition,
      expected_gate,
      applied_gate
    );
  elsif pg_catalog.strpos(function_definition, expected_gate) = 0
    and pg_catalog.strpos(function_definition, applied_gate) > 0 then
    null;
  else
    raise exception 'verified_payment_webhook_provider_gate_unexpected_state';
  end if;
end;
$$;
-- SECTION: triggers


drop trigger if exists set_platform_members_updated_at on public.platform_members;


drop trigger if exists set_payment_provider_secrets_updated_at on public.payment_provider_secrets;

drop trigger if exists set_inventory_automation_settings_updated_at on public.inventory_automation_settings;


drop trigger if exists set_tenant_fulfillment_requests_updated_at on public.tenant_fulfillment_requests;


drop trigger if exists enforce_tenant_member_plan_limit on public.tenant_members;


drop trigger if exists enforce_tenant_product_plan_limit on public.products;


drop trigger if exists enqueue_paid_order_side_effects on public.payment_transactions;


drop trigger if exists protect_email_campaign_lifecycle on public.email_campaigns;


drop trigger if exists protect_order_shippo_lifecycle on public.orders;


drop trigger if exists protect_payment_provider_identity on public.payment_providers;

drop trigger if exists protect_email_event_snapshot on public.email_events;

drop trigger if exists protect_email_campaign_lifecycle on public.email_campaigns;


drop trigger if exists protect_discount_usage_count on public.discount_codes;

drop trigger if exists protect_discount_usage_count on public.discount_codes;

drop trigger if exists sync_order_operations_delivery_status on public.email_events;

drop trigger if exists protect_profile_email_update on public.profiles;


drop trigger if exists protect_discount_usage_count on public.discount_codes;

drop trigger if exists protect_email_event_snapshot on public.email_events;

drop trigger if exists protect_email_campaign_lifecycle on public.email_campaigns;


drop trigger if exists set_tenant_fulfillment_requests_updated_at on public.tenant_fulfillment_requests;


drop trigger if exists enforce_tenant_member_plan_limit on public.tenant_members;


drop trigger if exists enforce_tenant_product_plan_limit on public.products;
-- source: supabase/migrations/20260720180000_fulfillment_usage_ledger_foundation.sql


create trigger reject_fulfillment_reconciliation_proof_update
before update or delete on public.payment_transaction_reconciliation_proofs
for each row execute function app_private.reject_fulfillment_reconciliation_proof_mutation();


drop trigger if exists protect_tenant_launch_approval_fields on public.tenants;


drop trigger if exists enforce_initial_implementation_payment_access on public.tenants;


drop trigger if exists enforce_tenant_member_plan_limit on public.tenant_members;


drop trigger if exists record_platform_acquisition_activation_on_tenant on public.tenants;

drop trigger if exists set_marketing_campaign_html on public.email_campaigns;

drop trigger if exists populate_marketing_email_html_snapshot on public.email_events;


drop trigger if exists protect_email_brand_profile_version on public.tenant_email_brand_profiles;

drop trigger if exists protect_email_template_version on public.email_template_versions;

drop trigger if exists validate_email_template_active_version on public.email_templates;

drop trigger if exists validate_customer_email_event_contract on public.email_events;

drop trigger if exists a_customer_email_taxonomy_cutover on public.payment_transactions;


drop trigger if exists guard_connection_bound_customer_email_outcome on public.email_events;
-- source: supabase/migrations/20260816145427_order_payment_ledger.sql


create trigger enforce_order_payment_records_append_only
before update or delete on public.order_payment_records
for each row execute function app_private.reject_order_payment_record_mutation();

drop trigger if exists guard_shipment_tracking_email_hold on public.email_events;
-- source: supabase/migrations/20260816145427_order_payment_ledger.sql

create trigger guard_shipment_tracking_email_hold
before insert on public.email_events
for each row execute function app_private.guard_shipment_tracking_email_hold();


drop trigger if exists sync_customer_sms_consent on public.customers;


drop trigger if exists enqueue_strada_vitality_paid_sms on public.orders;


drop trigger if exists enqueue_strada_vitality_shipment_sms on public.shipments;


drop trigger if exists sync_customer_marketing_sms_consent on public.customers;

drop trigger if exists guard_govx_verified_discount_code on public.discount_codes;

drop trigger if exists redact_govx_order_email_metadata on public.email_events;
-- source: supabase/migrations/20260915014854_fulfillment_provider_client_access.sql


create trigger enforce_fulfillment_client_staff_limit
before insert or update of client_tenant_id, status on public.fulfillment_client_members
for each row execute function app_private.enforce_fulfillment_client_staff_limit();
-- source: supabase/migrations/20260915115828_fulfillment_access_management.sql


create trigger disable_revoked_fulfillment_purchasing_link
after update of status on public.fulfillment_client_relationships
for each row execute function app_private.disable_revoked_fulfillment_purchasing_link();
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql

create trigger protect_fulfillment_stock_ledger before update or delete on public.fulfillment_stock_ledger
  for each row execute function app_private.reject_fulfillment_immutable_change();
-- source: supabase/migrations/20260915123605_fulfillment_stock_ledger_and_transfers.sql

create trigger protect_fulfillment_transfer_events before update or delete on public.fulfillment_transfer_events
  for each row execute function app_private.reject_fulfillment_immutable_change();
-- source: supabase/migrations/20260915124306_fulfillment_linked_orders_and_returns.sql

create trigger protect_fulfillment_linked_order_events before update or delete on public.fulfillment_linked_order_events
 for each row execute function app_private.reject_fulfillment_immutable_change();
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

create trigger protect_pos_cash_events before update or delete on public.pos_cash_events for each row execute function app_private.reject_fulfillment_immutable_change();
-- source: supabase/migrations/20260915131500_fulfillment_online_pos.sql

create trigger protect_pos_payment_events before update or delete on public.pos_payment_events for each row execute function app_private.reject_fulfillment_immutable_change();
-- source: supabase/migrations/20260915170000_fulfillment_pos_seller_ordering.sql

create trigger enforce_pos_organization_pricing
before insert on public.pos_quotes
for each row execute function app_private.enforce_pos_organization_pricing();
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql

create trigger protect_fulfillment_user_codes before update or delete on public.fulfillment_user_codes
for each row execute function app_private.reject_fulfillment_immutable_change();
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql

create trigger assign_provider_member_code after insert on public.fulfillment_provider_members for each row execute function app_private.assign_fulfillment_user_code('user_id');
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql

create trigger assign_client_member_code after insert on public.fulfillment_client_members for each row execute function app_private.assign_fulfillment_user_code('user_id');
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql

create trigger assign_platform_member_code after insert on public.platform_members for each row execute function app_private.assign_fulfillment_user_code('user_id');
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql

create trigger assign_bulk_member_code after insert on public.bulk_buyer_members for each row execute function app_private.assign_fulfillment_user_code('user_id');
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql

create trigger assign_bulk_operator_code after insert on public.bulk_warehouse_members for each row execute function app_private.assign_fulfillment_user_code('user_id');
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql

create trigger assign_bulk_order_actor_code after insert on public.bulk_buyer_orders for each row execute function app_private.assign_fulfillment_user_code('requested_by');
-- source: supabase/migrations/20260916030000_fulfillment_user_codes.sql

create trigger assign_pos_order_actor_code after insert on public.pos_sales for each row execute function app_private.assign_fulfillment_user_code('actor_user_id');

-- SECTION: security
grant usage on schema public to authenticated,service_role;
alter table public.audit_logs enable row level security;
revoke all on public.audit_logs from public,anon,authenticated,service_role;
alter table public.batches enable row level security;
revoke all on public.batches from public,anon,authenticated,service_role;
alter table public.bulk_buyer_accounts enable row level security;
revoke all on public.bulk_buyer_accounts from public,anon,authenticated,service_role;
alter table public.bulk_buyer_audit enable row level security;
revoke all on public.bulk_buyer_audit from public,anon,authenticated,service_role;
alter table public.bulk_buyer_catalog enable row level security;
revoke all on public.bulk_buyer_catalog from public,anon,authenticated,service_role;
alter table public.bulk_buyer_members enable row level security;
revoke all on public.bulk_buyer_members from public,anon,authenticated,service_role;
alter table public.bulk_buyer_orders enable row level security;
revoke all on public.bulk_buyer_orders from public,anon,authenticated,service_role;
alter table public.bulk_buyer_portals enable row level security;
revoke all on public.bulk_buyer_portals from public,anon,authenticated,service_role;
alter table public.bulk_warehouse_members enable row level security;
revoke all on public.bulk_warehouse_members from public,anon,authenticated,service_role;
alter table public.customer_addresses enable row level security;
revoke all on public.customer_addresses from public,anon,authenticated,service_role;
alter table public.customers enable row level security;
revoke all on public.customers from public,anon,authenticated,service_role;
alter table public.discount_codes enable row level security;
revoke all on public.discount_codes from public,anon,authenticated,service_role;
alter table public.email_campaigns enable row level security;
revoke all on public.email_campaigns from public,anon,authenticated,service_role;
alter table public.email_events enable row level security;
revoke all on public.email_events from public,anon,authenticated,service_role;
alter table public.email_segments enable row level security;
revoke all on public.email_segments from public,anon,authenticated,service_role;
alter table public.email_template_versions enable row level security;
revoke all on public.email_template_versions from public,anon,authenticated,service_role;
alter table public.email_templates enable row level security;
revoke all on public.email_templates from public,anon,authenticated,service_role;
alter table public.fulfillment_access_audit enable row level security;
revoke all on public.fulfillment_access_audit from public,anon,authenticated,service_role;
alter table public.fulfillment_access_request_receipts enable row level security;
revoke all on public.fulfillment_access_request_receipts from public,anon,authenticated,service_role;
alter table public.fulfillment_client_entitlements enable row level security;
revoke all on public.fulfillment_client_entitlements from public,anon,authenticated,service_role;
alter table public.fulfillment_client_members enable row level security;
revoke all on public.fulfillment_client_members from public,anon,authenticated,service_role;
alter table public.fulfillment_client_purchasing_links enable row level security;
revoke all on public.fulfillment_client_purchasing_links from public,anon,authenticated,service_role;
alter table public.fulfillment_client_relationships enable row level security;
revoke all on public.fulfillment_client_relationships from public,anon,authenticated,service_role;
alter table public.fulfillment_client_services enable row level security;
revoke all on public.fulfillment_client_services from public,anon,authenticated,service_role;
alter table public.fulfillment_linked_order_events enable row level security;
revoke all on public.fulfillment_linked_order_events from public,anon,authenticated,service_role;
alter table public.fulfillment_linked_orders enable row level security;
revoke all on public.fulfillment_linked_orders from public,anon,authenticated,service_role;
alter table public.fulfillment_location_addresses enable row level security;
revoke all on public.fulfillment_location_addresses from public,anon,authenticated,service_role;
alter table public.fulfillment_location_assignments enable row level security;
revoke all on public.fulfillment_location_assignments from public,anon,authenticated,service_role;
alter table public.fulfillment_locations enable row level security;
revoke all on public.fulfillment_locations from public,anon,authenticated,service_role;
alter table public.fulfillment_order_obligations enable row level security;
revoke all on public.fulfillment_order_obligations from public,anon,authenticated,service_role;
alter table public.fulfillment_order_split_groups enable row level security;
revoke all on public.fulfillment_order_split_groups from public,anon,authenticated,service_role;
alter table public.fulfillment_order_split_members enable row level security;
revoke all on public.fulfillment_order_split_members from public,anon,authenticated,service_role;
alter table public.fulfillment_provider_accounts enable row level security;
revoke all on public.fulfillment_provider_accounts from public,anon,authenticated,service_role;
alter table public.fulfillment_provider_export_requests enable row level security;
revoke all on public.fulfillment_provider_export_requests from public,anon,authenticated,service_role;
alter table public.fulfillment_provider_members enable row level security;
revoke all on public.fulfillment_provider_members from public,anon,authenticated,service_role;
alter table public.fulfillment_provider_onboarding enable row level security;
revoke all on public.fulfillment_provider_onboarding from public,anon,authenticated,service_role;
alter table public.fulfillment_provider_profiles enable row level security;
revoke all on public.fulfillment_provider_profiles from public,anon,authenticated,service_role;
alter table public.fulfillment_provider_recovery_events enable row level security;
revoke all on public.fulfillment_provider_recovery_events from public,anon,authenticated,service_role;
alter table public.fulfillment_provider_services enable row level security;
revoke all on public.fulfillment_provider_services from public,anon,authenticated,service_role;
alter table public.fulfillment_provider_software_entitlements enable row level security;
revoke all on public.fulfillment_provider_software_entitlements from public,anon,authenticated,service_role;
alter table public.fulfillment_provider_support_cases enable row level security;
revoke all on public.fulfillment_provider_support_cases from public,anon,authenticated,service_role;
alter table public.fulfillment_return_lines enable row level security;
revoke all on public.fulfillment_return_lines from public,anon,authenticated,service_role;
alter table public.fulfillment_returns enable row level security;
revoke all on public.fulfillment_returns from public,anon,authenticated,service_role;
alter table public.fulfillment_sku_mappings enable row level security;
revoke all on public.fulfillment_sku_mappings from public,anon,authenticated,service_role;
alter table public.fulfillment_staff_invitations enable row level security;
revoke all on public.fulfillment_staff_invitations from public,anon,authenticated,service_role;
alter table public.fulfillment_stock_balances enable row level security;
revoke all on public.fulfillment_stock_balances from public,anon,authenticated,service_role;
alter table public.fulfillment_stock_ledger enable row level security;
revoke all on public.fulfillment_stock_ledger from public,anon,authenticated,service_role;
alter table public.fulfillment_transfer_events enable row level security;
revoke all on public.fulfillment_transfer_events from public,anon,authenticated,service_role;
alter table public.fulfillment_transfer_lines enable row level security;
revoke all on public.fulfillment_transfer_lines from public,anon,authenticated,service_role;
alter table public.fulfillment_transfers enable row level security;
revoke all on public.fulfillment_transfers from public,anon,authenticated,service_role;
alter table public.fulfillment_user_codes enable row level security;
revoke all on public.fulfillment_user_codes from public,anon,authenticated,service_role;
alter table public.inventory_automation_settings enable row level security;
revoke all on public.inventory_automation_settings from public,anon,authenticated,service_role;
alter table public.marketing_templates enable row level security;
revoke all on public.marketing_templates from public,anon,authenticated,service_role;
alter table public.order_inventory_reservations enable row level security;
revoke all on public.order_inventory_reservations from public,anon,authenticated,service_role;
alter table public.order_items enable row level security;
revoke all on public.order_items from public,anon,authenticated,service_role;
alter table public.order_payment_records enable row level security;
revoke all on public.order_payment_records from public,anon,authenticated,service_role;
alter table public.order_payment_review_holds enable row level security;
revoke all on public.order_payment_review_holds from public,anon,authenticated,service_role;
alter table public.order_status_events enable row level security;
revoke all on public.order_status_events from public,anon,authenticated,service_role;
alter table public.orders enable row level security;
revoke all on public.orders from public,anon,authenticated,service_role;
alter table public.payment_provider_secrets enable row level security;
revoke all on public.payment_provider_secrets from public,anon,authenticated,service_role;
alter table public.payment_providers enable row level security;
revoke all on public.payment_providers from public,anon,authenticated,service_role;
alter table public.payment_transaction_reconciliation_proofs enable row level security;
revoke all on public.payment_transaction_reconciliation_proofs from public,anon,authenticated,service_role;
alter table public.payment_transactions enable row level security;
revoke all on public.payment_transactions from public,anon,authenticated,service_role;
alter table public.platform_managed_fulfillment_documents enable row level security;
revoke all on public.platform_managed_fulfillment_documents from public,anon,authenticated,service_role;
alter table public.platform_members enable row level security;
revoke all on public.platform_members from public,anon,authenticated,service_role;
alter table public.pos_cash_events enable row level security;
revoke all on public.pos_cash_events from public,anon,authenticated,service_role;
alter table public.pos_hardware_capabilities enable row level security;
revoke all on public.pos_hardware_capabilities from public,anon,authenticated,service_role;
alter table public.pos_hardware_payment_attempts enable row level security;
revoke all on public.pos_hardware_payment_attempts from public,anon,authenticated,service_role;
alter table public.pos_hardware_payment_events enable row level security;
revoke all on public.pos_hardware_payment_events from public,anon,authenticated,service_role;
alter table public.pos_organization_tier_prices enable row level security;
revoke all on public.pos_organization_tier_prices from public,anon,authenticated,service_role;
alter table public.pos_payment_attempts enable row level security;
revoke all on public.pos_payment_attempts from public,anon,authenticated,service_role;
alter table public.pos_payment_events enable row level security;
revoke all on public.pos_payment_events from public,anon,authenticated,service_role;
alter table public.pos_payment_links enable row level security;
revoke all on public.pos_payment_links from public,anon,authenticated,service_role;
alter table public.pos_quote_lines enable row level security;
revoke all on public.pos_quote_lines from public,anon,authenticated,service_role;
alter table public.pos_quotes enable row level security;
revoke all on public.pos_quotes from public,anon,authenticated,service_role;
alter table public.pos_reader_registrations enable row level security;
revoke all on public.pos_reader_registrations from public,anon,authenticated,service_role;
alter table public.pos_refund_attempts enable row level security;
revoke all on public.pos_refund_attempts from public,anon,authenticated,service_role;
alter table public.pos_register_assignments enable row level security;
revoke all on public.pos_register_assignments from public,anon,authenticated,service_role;
alter table public.pos_register_sessions enable row level security;
revoke all on public.pos_register_sessions from public,anon,authenticated,service_role;
alter table public.pos_registers enable row level security;
revoke all on public.pos_registers from public,anon,authenticated,service_role;
alter table public.pos_returns enable row level security;
revoke all on public.pos_returns from public,anon,authenticated,service_role;
alter table public.pos_sale_lines enable row level security;
revoke all on public.pos_sale_lines from public,anon,authenticated,service_role;
alter table public.pos_sales enable row level security;
revoke all on public.pos_sales from public,anon,authenticated,service_role;
alter table public.pos_tax_coverages enable row level security;
revoke all on public.pos_tax_coverages from public,anon,authenticated,service_role;
alter table public.product_categories enable row level security;
revoke all on public.product_categories from public,anon,authenticated,service_role;
alter table public.product_images enable row level security;
revoke all on public.product_images from public,anon,authenticated,service_role;
alter table public.product_variants enable row level security;
revoke all on public.product_variants from public,anon,authenticated,service_role;
alter table public.products enable row level security;
revoke all on public.products from public,anon,authenticated,service_role;
alter table public.profiles enable row level security;
revoke all on public.profiles from public,anon,authenticated,service_role;
alter table public.shipment_events enable row level security;
revoke all on public.shipment_events from public,anon,authenticated,service_role;
alter table public.shipments enable row level security;
revoke all on public.shipments from public,anon,authenticated,service_role;
alter table public.stripe_financial_events enable row level security;
revoke all on public.stripe_financial_events from public,anon,authenticated,service_role;
alter table public.tenant_email_brand_profiles enable row level security;
revoke all on public.tenant_email_brand_profiles from public,anon,authenticated,service_role;
alter table public.tenant_email_provider_connections enable row level security;
revoke all on public.tenant_email_provider_connections from public,anon,authenticated,service_role;
alter table public.tenant_fulfillment_rate_cards enable row level security;
revoke all on public.tenant_fulfillment_rate_cards from public,anon,authenticated,service_role;
alter table public.tenant_fulfillment_requests enable row level security;
revoke all on public.tenant_fulfillment_requests from public,anon,authenticated,service_role;
alter table public.tenant_managed_fulfillment_addenda enable row level security;
revoke all on public.tenant_managed_fulfillment_addenda from public,anon,authenticated,service_role;
alter table public.tenant_managed_fulfillment_programs enable row level security;
revoke all on public.tenant_managed_fulfillment_programs from public,anon,authenticated,service_role;
alter table public.tenant_managed_fulfillment_work_orders enable row level security;
revoke all on public.tenant_managed_fulfillment_work_orders from public,anon,authenticated,service_role;
alter table public.tenant_members enable row level security;
revoke all on public.tenant_members from public,anon,authenticated,service_role;
alter table public.tenant_package_presets enable row level security;
revoke all on public.tenant_package_presets from public,anon,authenticated,service_role;
alter table public.tenant_service_agreements enable row level security;
revoke all on public.tenant_service_agreements from public,anon,authenticated,service_role;
alter table public.tenants enable row level security;
revoke all on public.tenants from public,anon,authenticated,service_role;
alter table public.webhook_events enable row level security;
revoke all on public.webhook_events from public,anon,authenticated,service_role;
revoke all on schema app_private from public,anon,authenticated,service_role;
do $acl$ declare signature text;routine oid;begin
 foreach signature in array ARRAY['app_private.apply_fulfillment_stock_delta(uuid,uuid,uuid,uuid,integer,text,text,uuid,uuid,uuid)','app_private.assign_fulfillment_user_code()','app_private.begin_fulfillment_access_request(uuid,uuid,text,jsonb)','app_private.can_manage_fulfillment_client_staff(uuid,uuid,text)','app_private.can_operate_pos_register(uuid,uuid)','app_private.can_work_fulfillment_location(uuid,uuid,text[])','app_private.consume_pos_quote(uuid,uuid,integer,text,text)','app_private.disable_revoked_fulfillment_purchasing_link()','app_private.enforce_fulfillment_client_staff_limit()','app_private.enforce_pos_organization_pricing()','app_private.ensure_fulfillment_user_code(uuid)','app_private.finish_fulfillment_access_request(uuid,uuid,text,jsonb,jsonb)','app_private.fulfillment_role_capabilities(text)','app_private.fulfillment_source_matches_order(uuid,uuid)','app_private.fulfillment_usage_evidence_is_allowed(jsonb)','app_private.guard_shipment_tracking_email_hold()','app_private.has_fulfillment_client_capability(uuid,uuid,text)','app_private.has_fulfillment_provider_capability(uuid,uuid,text)','app_private.is_direct_tenant_owner(uuid,uuid)','app_private.is_fulfillment_client_manager(uuid,uuid)','app_private.is_fulfillment_platform_admin(uuid)','app_private.is_fulfillment_provider_manager(uuid,uuid)','app_private.is_valid_timezone_name(text)','app_private.lock_payment_oauth_v2(uuid)','app_private.normalize_customer_profile_phone(text)','app_private.normalize_merch_partner_identity(text)','app_private.normalize_sms_phone(text)','app_private.pos_tier_line_total(integer,integer,integer)','app_private.reject_fulfillment_immutable_change()','app_private.reject_fulfillment_reconciliation_proof_mutation()','app_private.reject_order_payment_record_mutation()','app_private.require_active_fulfillment_relationship(uuid,uuid,uuid,text)','app_private.require_bulk_seller(uuid)','app_private.require_fulfillment_actor()','app_private.require_fulfillment_workspace(uuid)','app_private.valid_bulk_price_tiers(jsonb)','app_private.validate_customer_profile_source_url(text)','app_private.validate_fulfillment_stock_location(uuid,uuid,uuid)','public.accept_fulfillment_client_relationship(uuid,integer,uuid)','public.accept_fulfillment_staff_invitation(uuid,integer,uuid)','public.activate_pos_reader_registration(uuid,uuid,uuid,uuid,uuid,text,text,uuid,jsonb)','public.assign_pos_register(uuid,uuid,text,text,integer,uuid)','public.attach_pos_hardware_checkout(uuid,text,jsonb)','public.attach_pos_payment_link(uuid,text,text,text)','public.begin_pos_hardware_sale(uuid,integer,uuid,uuid)','public.begin_pos_online_sale(uuid,integer,uuid,text,uuid)','public.close_pos_register_session(uuid,integer,integer,uuid)','public.complete_fulfillment_provider_export(uuid,text,text,jsonb,timestamptz)','public.complete_pos_cash_sale(uuid,integer,uuid,integer,uuid)','public.configure_fulfillment_provider_profile(uuid,text,text,text,text,integer,uuid)','public.configure_pos_hardware_capability(uuid,uuid,text,text,integer,uuid)','public.configure_pos_tax_coverage(uuid,text,text,integer,uuid)','public.create_fulfillment_location(text,uuid,uuid,text,text,text,text,jsonb,uuid)','public.create_pos_register(uuid,uuid,text,text,boolean,uuid)','public.decide_fulfillment_sku_mapping(uuid,text,integer,uuid)','public.dispatch_fulfillment_transfer(uuid,integer,uuid)','public.initialize_fulfillment_batch_stock(uuid,uuid,uuid,uuid,uuid)','public.invite_fulfillment_staff(text,uuid,uuid,text,text,timestamptz,uuid)','public.invite_fulfillment_staff_v2(text,uuid,uuid,text,text,uuid)','public.is_fulfillment_invitation_email_eligible(uuid)','public.link_fulfillment_order_workflow(uuid,uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,uuid)','public.link_fulfillment_purchasing_account(uuid,uuid,uuid)','public.list_fulfillment_access_contexts()','public.list_fulfillment_admin_overview()','public.list_fulfillment_pending_invitations()','public.list_fulfillment_pending_relationships()','public.list_fulfillment_workspaces()','public.manage_bulk_buyer(uuid,text,jsonb)','public.open_fulfillment_provider_support_case(uuid,uuid,text,text,text,uuid)','public.open_pos_register_session(uuid,integer,uuid)','public.pos_quote_v1(uuid,uuid,uuid,text,text,text,jsonb,integer,uuid)','public.pos_quote_v2(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid)','public.pos_quote_v3(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid,uuid)','public.process_payment_webhook(text,text,text,text,text,jsonb,uuid,uuid,uuid,uuid,text,integer,text)','public.process_stripe_financial_event(uuid,uuid,text,text,uuid,uuid,text,text,text,integer,text,integer,text,text,text,text,timestamptz,text)','public.process_verified_payment_webhook(text,text,text,text,text,jsonb,uuid,uuid,uuid,uuid,text,integer,text,text)','public.propose_fulfillment_sku_mapping(uuid,uuid,uuid,uuid)','public.read_fulfillment_access_management(uuid,uuid)','public.read_fulfillment_inventory_configuration(uuid,uuid)','public.read_fulfillment_linked_orders(uuid)','public.read_fulfillment_operations(uuid)','public.read_fulfillment_operations_v2(uuid,text,text,integer)','public.read_fulfillment_packing_sheet(uuid,uuid)','public.read_fulfillment_provider_readiness(uuid)','public.read_fulfillment_stock_workspace(uuid,uuid)','public.read_fulfillment_workspace_profile(uuid)','public.read_my_fulfillment_user_code()','public.read_pos_hardware_workspace(uuid)','public.read_pos_seller_workspace(uuid)','public.read_pos_seller_workspace_v2(uuid)','public.read_pos_workspace(uuid)','public.receive_fulfillment_return(uuid,uuid,jsonb,uuid)','public.receive_fulfillment_transfer(uuid,integer,jsonb,uuid)','public.reconcile_pos_hardware_attempt(uuid,text,timestamptz,text,jsonb)','public.reconcile_pos_payment_attempt(uuid,text,timestamptz,text,jsonb)','public.record_bulk_warehouse_shipment(uuid,uuid,text,text)','public.record_fulfillment_link_cancellation(uuid,integer,uuid)','public.record_fulfillment_provider_recovery_event(uuid,text,text,jsonb,uuid)','public.record_fulfillment_tracking(uuid,uuid,uuid,text,text)','public.register_fulfillment_order_split(uuid,jsonb,uuid)','public.register_fulfillment_provider(uuid,text,text[],uuid)','public.release_order_inventory_reservations(uuid)','public.request_fulfillment_client_relationship(uuid,uuid,text[],uuid)','public.request_fulfillment_provider_export(uuid,text,text,uuid)','public.request_fulfillment_transfer(uuid,uuid,boolean,jsonb,uuid)','public.request_pos_refund(uuid,integer,text,uuid)','public.review_fulfillment_provider_readiness(uuid,text,text,text,jsonb,boolean,integer,uuid)','public.revoke_fulfillment_client_relationship(uuid,integer,uuid)','public.revoke_fulfillment_staff_invitation(uuid,integer,uuid)','public.revoke_oauth_payment_provider(text,text,text,text,text,timestamptz)','public.set_fulfillment_location_assignment(uuid,text,uuid,text,text,integer,uuid)','public.set_fulfillment_provider_software_entitlement(uuid,text,integer,uuid)','public.set_fulfillment_provider_status(uuid,text,integer,uuid)','public.set_fulfillment_staff_status(uuid,text,text,integer,uuid)','public.transfer_fulfillment_client_ownership(uuid,uuid,integer,integer,uuid)','public.update_fulfillment_workspace_profile(uuid,text,text,timestamptz)']::text[] loop
 routine:=to_regprocedure(signature);
 if routine is null then raise exception 'standalone_required_routine_missing: %',signature;end if;
 if exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=routine and d.deptype='e') then raise exception 'standalone_extension_routine_collision: %',signature;end if;
 execute format('revoke all on function %s from public,anon,authenticated,service_role',routine::regprocedure);
 end loop;end $acl$;


grant execute on function public.process_payment_webhook(
  text, text, text, text, text, jsonb, uuid, uuid, uuid, uuid, text, integer, text
)
to service_role;

grant execute on function public.release_order_inventory_reservations(uuid) to service_role;

grant execute on function app_private.lock_payment_oauth_v2(uuid)
to service_role;

grant execute on function app_private.lock_payment_oauth_v2(uuid)
to service_role;

grant execute on function public.revoke_oauth_payment_provider(
  text, text, text, text, text, timestamptz
) to service_role;

grant execute on function public.process_verified_payment_webhook(
  text, text, text, text, text, jsonb, uuid, uuid, uuid, uuid, text, integer, text, text
) to service_role;

grant execute on function public.process_payment_webhook(
  text, text, text, text, text, jsonb, uuid, uuid, uuid, uuid, text, integer, text
) to service_role;

grant execute on function public.process_payment_webhook(
  text, text, text, text, text, jsonb,
  uuid, uuid, uuid, uuid, text, integer, text
)
to service_role;


grant execute on function app_private.normalize_customer_profile_phone(text)
  to service_role;

grant execute on function app_private.normalize_sms_phone(text)
  to service_role;

grant execute on function public.process_stripe_financial_event(uuid,uuid,text,text,uuid,uuid,text,text,text,integer,text,integer,text,text,text,text,timestamptz,text) to service_role;

grant execute on function public.record_bulk_warehouse_shipment(uuid,uuid,text,text) to authenticated;

grant execute on function public.list_fulfillment_workspaces() to authenticated;

grant execute on function public.record_fulfillment_tracking(uuid,uuid,uuid,text,text) to authenticated;

grant execute on function public.read_fulfillment_operations(uuid) to authenticated;

grant execute on function public.register_fulfillment_provider(uuid,text,text[],uuid) to authenticated;

grant execute on function public.request_fulfillment_client_relationship(uuid,uuid,text[],uuid) to authenticated;

grant execute on function public.accept_fulfillment_client_relationship(uuid,integer,uuid) to authenticated;

grant execute on function public.revoke_fulfillment_client_relationship(uuid,integer,uuid) to authenticated;

grant execute on function public.link_fulfillment_purchasing_account(uuid,uuid,uuid) to authenticated;

grant execute on function public.invite_fulfillment_staff(text,uuid,uuid,text,text,timestamptz,uuid) to authenticated;

grant execute on function public.accept_fulfillment_staff_invitation(uuid,integer,uuid) to authenticated;

grant execute on function public.revoke_fulfillment_staff_invitation(uuid,integer,uuid) to authenticated;

grant execute on function public.set_fulfillment_staff_status(uuid,text,text,integer,uuid) to authenticated;

grant execute on function public.list_fulfillment_access_contexts() to authenticated;

grant execute on function public.invite_fulfillment_staff_v2(text,uuid,uuid,text,text,uuid) to authenticated;

grant execute on function public.set_fulfillment_provider_status(uuid,text,integer,uuid) to authenticated;

grant execute on function public.transfer_fulfillment_client_ownership(uuid,uuid,integer,integer,uuid) to authenticated;

grant execute on function public.list_fulfillment_pending_invitations() to authenticated;

grant execute on function public.list_fulfillment_pending_relationships() to authenticated;

grant execute on function public.is_fulfillment_invitation_email_eligible(uuid) to service_role;

grant execute on function public.list_fulfillment_admin_overview() to authenticated;

grant execute on function public.read_fulfillment_access_management(uuid,uuid) to authenticated;

grant execute on function public.create_fulfillment_location(text,uuid,uuid,text,text,text,text,jsonb,uuid) to authenticated;

grant execute on function public.set_fulfillment_location_assignment(uuid,text,uuid,text,text,integer,uuid) to authenticated;

grant execute on function public.propose_fulfillment_sku_mapping(uuid,uuid,uuid,uuid) to authenticated;

grant execute on function public.decide_fulfillment_sku_mapping(uuid,text,integer,uuid) to authenticated;

grant execute on function public.read_fulfillment_inventory_configuration(uuid,uuid) to authenticated;

grant execute on function public.initialize_fulfillment_batch_stock(uuid,uuid,uuid,uuid,uuid) to authenticated;

grant execute on function public.request_fulfillment_transfer(uuid,uuid,boolean,jsonb,uuid) to authenticated;

grant execute on function public.dispatch_fulfillment_transfer(uuid,integer,uuid) to authenticated;

grant execute on function public.receive_fulfillment_transfer(uuid,integer,jsonb,uuid) to authenticated;

grant execute on function public.read_fulfillment_stock_workspace(uuid,uuid) to authenticated;

grant execute on function public.register_fulfillment_order_split(uuid,jsonb,uuid) to authenticated;

grant execute on function public.link_fulfillment_order_workflow(uuid,uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,uuid) to authenticated;

grant execute on function public.record_fulfillment_link_cancellation(uuid,integer,uuid) to authenticated;

grant execute on function public.receive_fulfillment_return(uuid,uuid,jsonb,uuid) to authenticated;

grant execute on function public.read_fulfillment_linked_orders(uuid) to authenticated;

grant execute on function public.configure_pos_tax_coverage(uuid,text,text,integer,uuid),public.create_pos_register(uuid,uuid,text,text,boolean,uuid),
 public.assign_pos_register(uuid,uuid,text,text,integer,uuid),public.open_pos_register_session(uuid,integer,uuid),
 public.pos_quote_v1(uuid,uuid,uuid,text,text,text,jsonb,integer,uuid),public.complete_pos_cash_sale(uuid,integer,uuid,integer,uuid),
 public.begin_pos_online_sale(uuid,integer,uuid,text,uuid),public.close_pos_register_session(uuid,integer,integer,uuid),
 public.request_pos_refund(uuid,integer,text,uuid),public.read_pos_workspace(uuid) to authenticated;

grant execute on function public.attach_pos_payment_link(uuid,text,text,text),public.reconcile_pos_payment_attempt(uuid,text,timestamptz,text,jsonb) to service_role;

grant execute on function public.configure_pos_hardware_capability(uuid,uuid,text,text,integer,uuid),public.begin_pos_hardware_sale(uuid,integer,uuid,uuid),public.read_pos_hardware_workspace(uuid) to authenticated;

grant execute on function public.activate_pos_reader_registration(uuid,uuid,uuid,uuid,uuid,text,text,uuid,jsonb),public.attach_pos_hardware_checkout(uuid,text,jsonb),public.reconcile_pos_hardware_attempt(uuid,text,timestamptz,text,jsonb) to service_role;

grant execute on function public.configure_fulfillment_provider_profile(uuid,text,text,text,text,integer,uuid),public.review_fulfillment_provider_readiness(uuid,text,text,text,jsonb,boolean,integer,uuid),public.set_fulfillment_provider_software_entitlement(uuid,text,integer,uuid),public.open_fulfillment_provider_support_case(uuid,uuid,text,text,text,uuid),public.request_fulfillment_provider_export(uuid,text,text,uuid),public.record_fulfillment_provider_recovery_event(uuid,text,text,jsonb,uuid),public.read_fulfillment_provider_readiness(uuid) to authenticated;
grant execute on function public.complete_fulfillment_provider_export(uuid,text,text,jsonb,timestamptz) to service_role;

grant execute on function public.list_fulfillment_access_contexts() to authenticated;

grant execute on function public.list_fulfillment_workspaces() to authenticated;

grant execute on function public.pos_quote_v2(uuid, uuid, uuid, text, text, text, jsonb, integer, jsonb, uuid) to authenticated;

grant execute on function public.read_pos_seller_workspace(uuid) to authenticated;

grant execute on function public.pos_quote_v3(
  uuid, uuid, uuid, text, text, text, jsonb, integer, jsonb, uuid, uuid
) to authenticated;

grant execute on function public.list_fulfillment_access_contexts() to authenticated;

grant execute on function public.list_fulfillment_workspaces() to authenticated;

grant execute on function public.read_fulfillment_workspace_profile(uuid),
  public.update_fulfillment_workspace_profile(uuid,text,text,timestamptz) to authenticated;

grant execute on function public.read_fulfillment_operations_v2(uuid,text,text,integer) to authenticated;

grant execute on function public.read_pos_seller_workspace_v2(uuid) to authenticated;

grant execute on function public.read_my_fulfillment_user_code() to authenticated;

grant execute on function public.read_fulfillment_packing_sheet(uuid,uuid) to authenticated;

-- SECTION: standalone-boundaries
-- Explicit installation authority, independent of Suite global platform membership.
-- No default account, grant, user or tenant is inserted by this bundle.
create table app_private.installation_administrators (
 user_id uuid primary key references auth.users(id) on delete restrict,
 status text not null check(status in('active','disabled')),
 role text not null default 'owner' check(role in('owner','admin','support')),
 approved_by uuid references auth.users(id) on delete restrict,
 approval_reference text not null check(length(btrim(approval_reference))>0),
 created_at timestamptz not null default now()
);
alter table app_private.installation_administrators enable row level security;
revoke all on app_private.installation_administrators from public,anon,authenticated,service_role;
create or replace function app_private.is_fulfillment_platform_admin(p_actor uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from app_private.installation_administrators m
 join auth.users u on u.id=m.user_id where m.user_id=p_actor and m.status='active' and m.role in('owner','admin')
 and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()))
$$;
revoke all on function app_private.is_fulfillment_platform_admin(uuid) from public,anon,authenticated,service_role;
-- The legacy shape is retained only for source compatibility, never read for authority.
-- Authenticated users cannot insert/read it or bootstrap themselves.
-- Independent installations must never send invitations to shared Suite URLs.
-- Preserve the guarded invitation/receipt operation; delivery is explicitly manual.
create or replace function public.invite_fulfillment_staff_v2(
 p_scope_kind text,p_provider uuid,p_client_tenant uuid,p_email text,p_role text,p_request uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;begin
 result:=public.invite_fulfillment_staff(p_scope_kind,p_provider,p_client_tenant,p_email,p_role,now()+interval '30 days',p_request);
 return result||jsonb_build_object('delivery_status','manual_delivery_required');
end$$;
revoke all on function public.invite_fulfillment_staff_v2(text,uuid,uuid,text,text,uuid) from public,anon,service_role;
grant execute on function public.invite_fulfillment_staff_v2(text,uuid,uuid,text,text,uuid) to authenticated;
-- Browser provider inspection is scoped and excludes all secret-reference columns.
create function public.can_inspect_fulfillment_payment_provider(p_tenant uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and not coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
 and exists(select 1 from auth.users u where u.id=auth.uid() and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()))
 and (app_private.has_fulfillment_client_capability(auth.uid(),p_tenant,'client.pos.manage')
 or app_private.has_fulfillment_client_capability(auth.uid(),p_tenant,'client.pos.checkout')
 or app_private.has_fulfillment_client_capability(auth.uid(),p_tenant,'client.orders.create'))
$$;
revoke all on function public.can_inspect_fulfillment_payment_provider(uuid) from public,anon,service_role;
grant execute on function public.can_inspect_fulfillment_payment_provider(uuid) to authenticated;
grant select(display_name,id,tenant_id,external_account_id,provider_type,environment,status,onboarding_status,health_status,deleted_at) on public.payment_providers to authenticated;
create policy standalone_provider_safe_read on public.payment_providers for select to authenticated
using (deleted_at is null and public.can_inspect_fulfillment_payment_provider(tenant_id));
-- Only the verified server webhook/opaque payment-link lanes need these records.
-- This does not grant EXECUTE on actor operations or direct stock/order writes.
grant select(display_name,id,tenant_id,external_account_id,provider_type,environment,status,onboarding_status,health_status,deleted_at) on public.payment_providers to service_role;
grant select(id,status,client_tenant_id,payment_provider_id,payment_transaction_id,amount_cents,expires_at) on public.pos_payment_attempts to service_role;
grant select(attempt_id,checkout_url,expires_at,token_sha256) on public.pos_payment_links to service_role;
grant select(id,tenant_id,provider_id,provider_type,order_id,external_id,amount_cents,currency,status) on public.payment_transactions to service_role;
-- Explicit pricing contract replaces Suite-brand slug inference. Missing setup
-- fails closed rather than switching a business onto another price basis.
create table app_private.organization_pricing_settings(
 tenant_id uuid primary key references public.tenants(id) on delete restrict,
 mode text not null check(mode in('standard','organization_tier')),
 approved_by uuid not null references auth.users(id) on delete restrict,
 approval_reference text not null check(length(btrim(approval_reference))>0),
 created_at timestamptz not null default now()
);
alter table app_private.organization_pricing_settings enable row level security;
revoke all on app_private.organization_pricing_settings from public,anon,authenticated,service_role;
create function app_private.organization_pricing_enabled(p_tenant uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare pricing text;begin
 select mode into pricing from app_private.organization_pricing_settings where tenant_id=p_tenant;
 if pricing is null then raise exception 'pos_pricing_setup_required' using errcode='23514';end if;
 return pricing='organization_tier';
end$$;
revoke all on function app_private.organization_pricing_enabled(uuid) from public,anon,authenticated,service_role;
do $pricing_adapter$
declare item record;definition text;count integer;old_gate text:='tenant.slug = ''strada-vitality''';new_gate text:='app_private.organization_pricing_enabled(tenant.id)';begin
 for item in select * from (values
 ('app_private.enforce_pos_organization_pricing()',1),
 ('public.manage_bulk_buyer(uuid,text,jsonb)',1),
 ('public.pos_quote_v3(uuid,uuid,uuid,text,text,text,jsonb,integer,jsonb,uuid,uuid)',3),
 ('public.read_pos_seller_workspace(uuid)',1)) targets(signature,expected) loop
 definition:=pg_get_functiondef(item.signature::regprocedure);
 count:=(length(definition)-length(replace(definition,old_gate,'')))/length(old_gate);
 if count<>item.expected then raise exception 'standalone_pricing_adapter_source_changed: %',item.signature;end if;
 execute replace(definition,old_gate,new_gate);
 end loop;
end $pricing_adapter$;
-- All operator RPCs recheck target Auth existence and current deletion/ban state.
-- A previously issued JWT cannot preserve fulfillment rights after suspension.
create or replace function app_private.require_fulfillment_actor()
returns uuid language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid();begin
 if actor is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
 or not exists(select 1 from auth.users u where u.id=actor and u.deleted_at is null
 and (u.banned_until is null or u.banned_until<=now())) then
 raise exception 'fulfillment_access_denied' using errcode='42501';end if;
 return actor;
end$$;
revoke all on function app_private.require_fulfillment_actor() from public,anon,authenticated,service_role;

-- The compatibility shipment entrypoint also needs the current actor check,
-- even when called directly rather than through record_fulfillment_tracking.
do $tracking_actor$
declare definition text;expected text:='declare o public.orders; shipment uuid; existing public.shipments; begin';begin
 definition:=pg_get_functiondef('public.record_bulk_warehouse_shipment(uuid,uuid,text,text)'::regprocedure);
 if strpos(definition,expected)=0 then raise exception 'standalone_tracking_actor_source_changed';end if;
 execute replace(definition,expected,expected||' perform app_private.require_fulfillment_actor();');
end $tracking_actor$;
create or replace function app_private.require_bulk_seller(p_tenant uuid)
returns void language plpgsql security definer set search_path='' as $$begin
 perform app_private.require_fulfillment_actor();
 if auth.role()<>'authenticated' or not exists(select 1 from public.tenant_members m
 join public.tenants t on t.id=m.tenant_id where m.tenant_id=p_tenant and m.user_id=auth.uid()
 and m.status='active' and m.access_origin='tenant' and m.role in('owner','admin')
 and t.status='active' and t.deleted_at is null) then
 raise exception 'bulk_seller_access_denied' using errcode='42501';end if;
end$$;
revoke all on function app_private.require_bulk_seller(uuid) from public,anon,authenticated,service_role;
