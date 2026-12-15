-- LOCAL ONLY. New exact hosted approval, compatibility/ACL and recovery review.
-- New commerce eligibility is separate from historical replay and cancellation.
begin;
create function app_private.require_buyer_account_access(p_expected public.bulk_buyer_accounts)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor(); account_row public.bulk_buyer_accounts;
begin
 select * into account_row from public.bulk_buyer_accounts where id=p_expected.id and tenant_id=p_expected.tenant_id for share nowait;
 if account_row.id is null or not account_row.active then raise exception 'bulk_buyer_access_pending' using errcode='42501';end if;
 if account_row is distinct from p_expected then raise exception 'bulk_buyer_account_changed' using errcode='40001';end if;
 perform 1 from public.bulk_buyer_members where account_id=account_row.id and user_id=actor and active for share nowait;
 if not found then raise exception 'bulk_buyer_access_pending' using errcode='42501';end if;
 perform 1 from public.tenants where id=account_row.tenant_id and status='active' and deleted_at is null for share nowait;
 if not found then raise exception 'bulk_buyer_business_unavailable' using errcode='23514';end if;
 perform 1 from public.bulk_buyer_portals where tenant_id=account_row.tenant_id and enabled for share nowait;
 if not found then raise exception 'bulk_buyer_portal_unavailable' using errcode='23514';end if;
 perform app_private.require_customer_portal_actor();
exception when lock_not_available then raise exception 'bulk_buyer_eligibility_busy' using errcode='40001';
end $$;
revoke all on function app_private.require_buyer_account_access(public.bulk_buyer_accounts) from public,anon,authenticated,service_role;

create function app_private.require_buyer_commerce_account(p_expected public.bulk_buyer_accounts)
returns void language plpgsql security definer set search_path='' as $$
declare account_row public.bulk_buyer_accounts:=p_expected;
 customer public.customers; address public.customer_addresses; location public.fulfillment_locations;
 provider public.fulfillment_provider_accounts; relationship public.fulfillment_client_relationships;
begin
 perform app_private.require_buyer_account_access(account_row);
 if account_row.currency<>'USD' then raise exception 'bulk_buyer_currency_unavailable' using errcode='23514';end if;
 select * into customer from public.customers where id=account_row.customer_id and tenant_id=account_row.tenant_id for share nowait;
 if customer.id is null or customer.status<>'active' or customer.deleted_at is not null then
  raise exception 'bulk_buyer_customer_unavailable' using errcode='23514';end if;
 select * into address from public.customer_addresses where id=account_row.address_id and tenant_id=account_row.tenant_id
  and customer_id=account_row.customer_id for share nowait;
 if address.id is null or address.deleted_at is not null or address.country<>'US' then
  raise exception 'bulk_buyer_address_unavailable' using errcode='23514';end if;
 select * into location from public.fulfillment_locations where id=account_row.fulfillment_location_id and status='active' for share nowait;
 if location.id is null then raise exception 'bulk_buyer_source_required' using errcode='23514';end if;
 perform app_private.validate_fulfillment_stock_location(account_row.tenant_id,location.provider_id,location.id);
 if location.provider_id is not null then
  select * into provider from public.fulfillment_provider_accounts where id=location.provider_id for share nowait;
  perform 1 from public.tenants where id=provider.operator_tenant_id for share nowait;
  select * into relationship from public.fulfillment_client_relationships where provider_id=location.provider_id
   and client_tenant_id=account_row.tenant_id and status='active' for share nowait;
  perform 1 from public.fulfillment_client_services where relationship_id=relationship.id and service_key='fulfillment' for share nowait;
  -- Reuse checkout's exact existing custody/title/relationship/service policy.
  -- Do not invent another provider-service or automatic entitlement rule.
  perform app_private.validate_fulfillment_stock_location(account_row.tenant_id,location.provider_id,location.id);
  perform app_private.require_active_fulfillment_relationship(relationship.id,location.provider_id,account_row.tenant_id,'fulfillment');
 end if;
 perform app_private.require_customer_portal_actor();
exception when lock_not_available then raise exception 'bulk_buyer_eligibility_busy' using errcode='40001';
end $$;
revoke all on function app_private.require_buyer_commerce_account(public.bulk_buyer_accounts) from public,anon,authenticated,service_role;

create function app_private.buyer_commerce_account_visible(p_expected public.bulk_buyer_accounts)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform app_private.require_buyer_commerce_account(p_expected);return true;
exception
 when check_violation then
  if sqlerrm in ('bulk_buyer_customer_unavailable','bulk_buyer_address_unavailable',
   'bulk_buyer_source_required','fulfillment_location_unavailable','fulfillment_provider_unavailable','fulfillment_stock_scope_invalid') then return false;end if;
  raise;
 when insufficient_privilege then
  if sqlerrm='fulfillment_relationship_required' then return false;end if;
  raise;
 when serialization_failure then
  if sqlerrm in ('bulk_buyer_eligibility_busy','bulk_buyer_account_changed') then return false;end if;
  raise;
end $$;
revoke all on function app_private.buyer_commerce_account_visible(public.bulk_buyer_accounts) from public,anon,authenticated,service_role;

do $eligibility_adapters$
declare definition text; target record; occurrences integer;
begin
 for target in select * from (values
  ('public.read_bulk_buyer_portal(text,uuid)',
   '  uses_organization_pricing boolean;',
   '  uses_organization_pricing boolean; account_ordering_eligible boolean;'),
  ('public.read_bulk_buyer_portal(text,uuid)',
   '  uses_organization_pricing := app_private.organization_pricing_enabled(account.tenant_id);',
   '  account_ordering_eligible := app_private.buyer_commerce_account_visible(account);
  uses_organization_pricing := app_private.organization_pricing_enabled(account.tenant_id);'),
  ('public.read_bulk_buyer_portal(text,uuid)',
   'where catalog.account_id = account.id and catalog.tenant_id = portal.tenant_id and catalog.active',
   'where catalog.account_id = account.id and catalog.tenant_id = portal.tenant_id and catalog.active and account_ordering_eligible'),
  ('public.read_bulk_buyer_portal(text,uuid)',
   'and case when catalog.account_id=account.id and catalog.tenant_id=portal.tenant_id and catalog.active',
   'and case when account_ordering_eligible and catalog.account_id=account.id and catalog.tenant_id=portal.tenant_id and catalog.active'),
  ('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)',
   '  if account.currency <> ''USD'' then raise exception ''bulk_buyer_currency_unavailable'' using errcode = ''23514''; end if;',
   '  -- Recheck access after the blocking account lock, including historical replay.
  perform app_private.require_buyer_account_access(account);
  if account.currency <> ''USD'' then raise exception ''bulk_buyer_currency_unavailable'' using errcode = ''23514''; end if;'),
  ('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)',
   '  select * into source_location from public.fulfillment_locations where id = account.fulfillment_location_id and status = ''active'' for share;',
   '  -- Existing-order replay above remains historical and creates no new allocation.
  perform app_private.require_buyer_commerce_account(account);
  select * into source_location from public.fulfillment_locations where id = account.fulfillment_location_id and status = ''active'' for share;')
 ) changes(signature,needle,replacement) loop
  definition:=pg_get_functiondef(target.signature::regprocedure);
  occurrences:=(length(definition)-length(replace(definition,target.needle,'')))/length(target.needle);
  if occurrences<>1 then raise exception 'fulfillment_buyer_eligibility_source_changed: %',target.signature;end if;
  execute replace(definition,target.needle,target.replacement);
 end loop;
end $eligibility_adapters$;
commit;
