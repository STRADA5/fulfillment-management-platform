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
