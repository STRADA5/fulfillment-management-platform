-- Authenticated manager access to prepared owner-supplied counts. No stock writes.
begin;
create table app_private.fulfillment_prepared_opening_sources(
 owner_tenant_id uuid not null references public.tenants(id),
 source_sha256 text not null check(source_sha256~'^[a-f0-9]{64}$'),
 source_payload jsonb not null check(jsonb_typeof(source_payload)='object' and source_payload ?& array['version','owner','lines'] and source_payload->>'version' is not distinct from '1' and source_payload->>'owner' is not distinct from owner_tenant_id::text and jsonb_typeof(source_payload->'lines') is not distinct from 'array' and jsonb_array_length(source_payload->'lines') between 1 and 500),
 provenance text not null check(length(provenance) between 1 and 2000),
 prepared_at timestamptz not null default clock_timestamp(),
 primary key(owner_tenant_id,source_sha256)
);
alter table app_private.fulfillment_prepared_opening_sources enable row level security;
revoke all on app_private.fulfillment_prepared_opening_sources from public,anon,authenticated,service_role;
create trigger immutable_prepared_opening_source before update or delete on app_private.fulfillment_prepared_opening_sources for each row execute function app_private.reject_fulfillment_immutable_change();
create function public.read_prepared_opening_inventory_source(p_owner uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare payload jsonb;
begin
 perform app_private.require_company_product_manager(p_owner,false);
 select s.source_payload into payload from app_private.fulfillment_prepared_opening_sources s where s.owner_tenant_id=p_owner order by s.prepared_at desc,s.source_sha256 limit 1;
 return jsonb_build_object('owner_tenant_id',p_owner,'source',payload,'stock_changed',false);
end$$;
revoke all on function public.read_prepared_opening_inventory_source(uuid) from public,anon,service_role;
grant execute on function public.read_prepared_opening_inventory_source(uuid) to authenticated;
commit;
