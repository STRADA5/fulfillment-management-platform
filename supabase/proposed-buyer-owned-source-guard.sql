begin;
do $guard$begin if md5(pg_get_functiondef('app_private.require_buyer_commerce_account(public.bulk_buyer_accounts)'::regprocedure))<>'f8d46b60dc5892bb6495e1711f71ffc8'then raise exception 'buyer_owned_source_predecessor_changed';end if;end$guard$;
create or replace function app_private.require_buyer_commerce_account(p_expected public.bulk_buyer_accounts)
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
  if provider.operator_tenant_id is distinct from account_row.tenant_id then
   perform app_private.require_active_fulfillment_relationship(relationship.id,location.provider_id,account_row.tenant_id,'fulfillment');
  end if;
 end if;
 perform app_private.require_customer_portal_actor();
exception when lock_not_available then raise exception 'bulk_buyer_eligibility_busy' using errcode='40001';
end $$;

revoke all on function app_private.require_buyer_commerce_account(public.bulk_buyer_accounts) from public,anon,authenticated,service_role;
commit;