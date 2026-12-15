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
