-- Read-only inspection of the approved standalone target. No fixture data,
-- customer details, credentials, DDL or authorization changes are returned.
begin read only;

select 'database' as check_name, jsonb_build_object(
  'server_version', current_setting('server_version'),
  'checked_at', current_timestamp,
  'standalone_authority_present', to_regclass('app_private.installation_administrators') is not null,
  'actor_guard_present', to_regprocedure('app_private.require_fulfillment_actor()') is not null,
  'base_tables_present', to_regclass('public.bulk_buyer_accounts') is not null
    and to_regclass('public.fulfillment_stock_ledger') is not null,
  'customer_requests_present', to_regclass('public.bulk_buyer_access_requests') is not null,
  'customer_source_present', exists(select 1 from information_schema.columns
    where table_schema='public' and table_name='bulk_buyer_accounts' and column_name='fulfillment_location_id'),
  'customer_checkout_present', to_regprocedure('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)') is not null
) as evidence
union all
select 'record_counts', jsonb_build_object(
  'auth_users', (select count(*) from auth.users),
  'businesses', (select count(*) from public.tenants),
  'latest_auth_created', (select max(created_at) from auth.users),
  'latest_business_created', (select max(created_at) from public.tenants),
  'orders', (select count(*) from public.orders),
  'payment_transactions', (select count(*) from public.payment_transactions),
  'stock_ledger_entries', (select count(*) from public.fulfillment_stock_ledger),
  'storage_objects', (select count(*) from storage.objects)
)
union all
select 'stock_constraints', coalesce(jsonb_object_agg(conname,pg_get_constraintdef(oid)),'{}'::jsonb)
from pg_constraint where conrelid=to_regclass('public.fulfillment_stock_ledger')
  and conname in ('fulfillment_stock_ledger_event_type_check','fulfillment_stock_ledger_source_type_check');

rollback;
