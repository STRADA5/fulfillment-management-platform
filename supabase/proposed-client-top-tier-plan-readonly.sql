-- Correct the read-only availability RPC; pricing writes keep their original locks.
begin;
do $guard$ begin if md5(pg_get_functiondef('public.read_client_price_plan_options(uuid)'::regprocedure))<>'5be670ee4321c12e8beb9a531867adf9' then raise exception 'client_plan_reader_source_changed';end if;end $guard$;
create or replace function public.read_client_price_plan_options(p_provider uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();owner_id uuid;source_id uuid;b app_private.fulfillment_selling_price_sellers;available boolean:=false;begin
 select p.operator_tenant_id into owner_id from public.fulfillment_provider_accounts p join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled' where p.id=p_provider and p.status='active';
 -- Read-only availability checks retain every manager condition without row locks.
 if not exists(select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()))
 or not exists(select 1 from public.fulfillment_provider_accounts p join public.tenants t on t.id=p.operator_tenant_id and t.status='active' and t.deleted_at is null
 join public.fulfillment_provider_members m on m.provider_id=p.id and m.user_id=actor and m.role='provider_manager' and m.status='active'
 join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled'
 where p.id=p_provider and p.operator_tenant_id=owner_id and p.status='active') then raise exception 'pricing_worksheet_manager_required' using errcode='42501';end if;
 select source_tenant_id into source_id from app_private.fulfillment_provider_price_sources where provider_id=p_provider;
 select * into b from app_private.fulfillment_selling_price_sellers where seller_tenant_id=coalesce(source_id,owner_id) and owner_tenant_id=coalesce(source_id,owner_id) and status='active';
 if b.book_id is null then raise exception 'approved_selling_price_book_required' using errcode='23514';end if;
 available:=source_id is not null and exists(select 1 from app_private.fulfillment_named_price_sheets where owner_tenant_id=source_id and plan_key='top-tier');
 return jsonb_build_object('provider_id',p_provider,'top_tier_available',available,'current_source_book_id',b.book_id);
end$$;
commit;
