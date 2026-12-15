-- Authorized supplier-plan choices; no existing assignment is repriced at installation.
begin;
do $guard$ begin
if md5(pg_get_functiondef('public.set_client_selling_price(uuid,uuid,text,integer,uuid)'::regprocedure))<>'e00fa85b06c9657f8e529d53e6ba95fa' then raise exception 'client_price_source_definition_changed';end if;
if md5(pg_get_functiondef('public.read_my_supplier_price_sheet(uuid,uuid)'::regprocedure))<>'c955dd15993eae1d2b9bcf53c388568f' then raise exception 'client_price_source_definition_changed';end if;
if md5(pg_get_functiondef('public.create_fulfillment_client_with_prices(uuid,jsonb,text,uuid)'::regprocedure))<>'758460782a34c4bdc379f3a6bd23d8b0' then raise exception 'client_price_source_definition_changed';end if;
end $guard$;

create table app_private.fulfillment_provider_price_sources(provider_id uuid primary key references public.fulfillment_provider_accounts(id),source_tenant_id uuid not null references public.tenants(id),approval_reference text not null,created_at timestamptz not null default now());
alter table app_private.fulfillment_provider_price_sources enable row level security;
revoke all on app_private.fulfillment_provider_price_sources from public,anon,authenticated,service_role;
create trigger protect_provider_price_source before update or delete on app_private.fulfillment_provider_price_sources for each row execute function app_private.reject_fulfillment_immutable_change();
do $source$ declare n integer;begin
 insert into app_private.fulfillment_provider_price_sources(provider_id,source_tenant_id,approval_reference)
 select p.id,v.id,'Owner approved current Vitality Retail/Tier 2 and Vitality Top Tier as client purchasing plan choices; retire Tier 3 from new assignments.'
 from public.fulfillment_provider_accounts p join public.tenants t on t.id=p.operator_tenant_id and t.slug='strada-fulfillment' and t.deleted_at is null and t.status='active'
 cross join public.tenants v where p.status='active' and v.slug='strada-vitality' and v.deleted_at is null and v.status='active'
 and exists(select 1 from app_private.fulfillment_named_price_sheets s where s.owner_tenant_id=v.id and s.plan_key='top-tier');
 get diagnostics n=row_count;if n<>1 then raise exception 'approved_client_price_source_missing_or_ambiguous';end if;
end $source$;
alter table app_private.fulfillment_client_selling_prices drop constraint fulfillment_client_selling_prices_price_mode_check;
alter table app_private.fulfillment_client_selling_prices add constraint fulfillment_client_selling_prices_price_mode_check check(price_mode in('retail','tier_2','tier_3','top_tier'));
alter table app_private.fulfillment_client_selling_prices add column named_sheet_owner_id uuid,add column named_plan_key text,add column named_sheet_version integer;
alter table app_private.fulfillment_client_selling_prices add constraint client_named_sheet_reference foreign key(named_sheet_owner_id,named_plan_key,named_sheet_version) references app_private.fulfillment_named_price_sheets(owner_tenant_id,plan_key,version),add constraint client_named_sheet_shape check(case when price_mode='top_tier' then named_sheet_owner_id is not null and named_plan_key is not null and named_sheet_version is not null and named_plan_key='top-tier' and named_sheet_version>0 else named_sheet_owner_id is null and named_plan_key is null and named_sheet_version is null end);
create function app_private.client_named_price_rows(p_owner uuid,p_version integer) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('source_code',r.value->>'source_code','name',r.value->>'name','specification',r.value->>'specification','prices',r.value->'prices') order by r.ordinality),'[]'::jsonb)
 from app_private.fulfillment_named_price_sheets sheet cross join lateral jsonb_array_elements(sheet.rows) with ordinality r
 where sheet.owner_tenant_id=p_owner and sheet.plan_key='top-tier' and sheet.version=p_version and not exists(
 select 1 from app_private.fulfillment_selling_price_sellers b join app_private.fulfillment_selling_price_books book on book.id=b.book_id cross join lateral jsonb_array_elements(book.wholesale_rows) old
 where b.seller_tenant_id=p_owner and b.status='active' and old->>'catalog_status'='removed' and old->>'source_code'=r.value->>'source_code' and old->>'specification'=r.value->>'specification');
$$;
revoke all on function app_private.client_named_price_rows(uuid,integer) from public,anon,authenticated,service_role;
create function public.read_client_price_plan_options(p_provider uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare owner_id uuid;source_id uuid;b app_private.fulfillment_selling_price_sellers;available boolean:=false;begin
 select p.operator_tenant_id into owner_id from public.fulfillment_provider_accounts p join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled' where p.id=p_provider and p.status='active';
 perform app_private.require_pricing_cost_manager(owner_id);
 select source_tenant_id into source_id from app_private.fulfillment_provider_price_sources where provider_id=p_provider;
 select * into b from app_private.fulfillment_selling_price_sellers where seller_tenant_id=coalesce(source_id,owner_id) and owner_tenant_id=coalesce(source_id,owner_id) and status='active';
 if b.book_id is null then raise exception 'approved_selling_price_book_required' using errcode='23514';end if;
 available:=source_id is not null and exists(select 1 from app_private.fulfillment_named_price_sheets where owner_tenant_id=source_id and plan_key='top-tier');
 return jsonb_build_object('provider_id',p_provider,'top_tier_available',available,'current_source_book_id',b.book_id);
end$$;
revoke all on function public.read_client_price_plan_options(uuid) from public,anon,service_role;grant execute on function public.read_client_price_plan_options(uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.set_client_selling_price(p_provider uuid, p_client uuid, p_mode text, p_expected_version integer, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare owner_id uuid;actor uuid;current_row app_private.fulfillment_client_selling_prices;
 source_owner uuid;named_version integer;binding app_private.fulfillment_selling_price_sellers;payload jsonb;replay jsonb;result jsonb;
begin
 select operator_tenant_id into owner_id from public.fulfillment_provider_accounts where id=p_provider and status='active';
 actor:=app_private.require_pricing_cost_manager(owner_id);
 if p_mode is null or p_mode not in('retail','tier_2','tier_3','top_tier') or p_expected_version is null or p_expected_version not between 0 and 2147483646 or p_request is null then
  raise exception 'selling_price_assignment_invalid' using errcode='22023';end if;
 perform 1 from public.fulfillment_client_relationships r join public.tenants t on t.id=r.client_tenant_id and t.status='active' and t.deleted_at is null
  where r.provider_id=p_provider and r.client_tenant_id=p_client and r.status in('pending_client_acceptance','active') for share of r,t nowait;
 if not found then raise exception 'selling_price_assignment_denied' using errcode='42501';end if;
 select source_tenant_id into source_owner from app_private.fulfillment_provider_price_sources where provider_id=p_provider;
 if source_owner is not null and not exists(select 1 from public.tenants where id=source_owner and status='active' and deleted_at is null) then raise exception 'approved_selling_price_book_required' using errcode='23514';end if;
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=coalesce(source_owner,owner_id) and owner_tenant_id=coalesce(source_owner,owner_id) and status='active' for share nowait;
 if p_mode='top_tier' then
  if source_owner is null then raise exception 'top_tier_plan_unavailable' using errcode='23514';end if;
  select version into named_version from app_private.fulfillment_named_price_sheets where owner_tenant_id=source_owner and plan_key='top-tier' order by version desc limit 1 for share nowait;
  if named_version is null then raise exception 'top_tier_plan_unavailable' using errcode='23514';end if;
 end if;
 if binding.book_id is null then raise exception 'approved_selling_price_book_required' using errcode='23514';end if;
 payload:=jsonb_build_object('provider',p_provider,'client',p_client,'mode',p_mode,'expected_version',p_expected_version,'book_id',binding.book_id);
 if p_mode='top_tier' then payload:=payload||jsonb_build_object('named_sheet_owner',source_owner,'named_sheet_version',named_version);end if;
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'set_client_selling_price',payload);
 perform app_private.require_pricing_cost_manager(owner_id);
 if replay is not null then return replay;end if;
 if p_mode='tier_3' then raise exception 'retired_client_price_plan' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('client_selling_price:'||p_provider::text||':'||p_client::text,0));
 perform app_private.require_pricing_cost_manager(owner_id);
 select * into current_row from app_private.fulfillment_client_selling_prices where provider_id=p_provider and client_tenant_id=p_client for update;
 if coalesce(current_row.version,0)<>p_expected_version then raise exception 'selling_price_assignment_changed' using errcode='40001';end if;
 if current_row.provider_id is null then
  insert into app_private.fulfillment_client_selling_prices(provider_id,client_tenant_id,book_id,price_mode,updated_by,named_sheet_owner_id,named_plan_key,named_sheet_version)
   values(p_provider,p_client,binding.book_id,p_mode,actor,case when p_mode='top_tier' then source_owner end,case when p_mode='top_tier' then 'top-tier' end,named_version) returning * into current_row;
 else update app_private.fulfillment_client_selling_prices set book_id=binding.book_id,price_mode=p_mode,named_sheet_owner_id=case when p_mode='top_tier' then source_owner end,named_plan_key=case when p_mode='top_tier' then 'top-tier' end,named_sheet_version=named_version,version=version+1,updated_by=actor,updated_at=clock_timestamp()
  where provider_id=p_provider and client_tenant_id=p_client returning * into current_row;end if;
 result:=jsonb_build_object('provider_id',p_provider,'client_tenant_id',p_client,'price_mode',p_mode,'version',current_row.version,
  'book_id',binding.book_id,'request_id',p_request,'actor_user_id',actor,'access_granted',false);
 insert into app_private.fulfillment_selling_price_events(actor_user_id,request_id,owner_tenant_id,event_kind,payload,result)
 values(actor,p_request,owner_id,'client_price_assigned',payload,result);
 return app_private.finish_fulfillment_access_request(actor,p_request,'set_client_selling_price',payload,result);
exception when lock_not_available then raise exception 'selling_price_assignment_changed' using errcode='40001';
end$function$
;
CREATE OR REPLACE FUNCTION public.create_fulfillment_client_with_prices(p_provider uuid, p_details jsonb, p_mode text, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_fulfillment_actor();owner_id uuid;payload jsonb;replay jsonb;workspace jsonb;prices jsonb;result jsonb;
begin
 select operator_tenant_id into owner_id from public.fulfillment_provider_accounts where id=p_provider and status='active';
 perform app_private.require_pricing_cost_manager(owner_id);
 perform app_private.require_client_onboarding_manager(p_provider);
 if p_mode is null or p_mode not in('retail','tier_2','tier_3','top_tier') or p_request is null then raise exception 'selling_price_assignment_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('provider',p_provider,'details',p_details,'price_mode',p_mode);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'create_client_with_prices',payload);
 perform app_private.require_pricing_cost_manager(owner_id);
 if replay is not null then return replay;end if;
 if p_mode='tier_3' then raise exception 'retired_client_price_plan' using errcode='22023';end if;
 workspace:=public.create_fulfillment_client_workspace(p_provider,p_details,(md5(p_request::text||':workspace'))::uuid);
 prices:=public.set_client_selling_price(p_provider,(workspace->>'client_tenant_id')::uuid,p_mode,0,(md5(p_request::text||':supplier-prices'))::uuid);
 result:=jsonb_build_object('workspace',workspace,'supplier_pricing',prices,'request_id',p_request,'actor_user_id',actor,'provider_id',p_provider);
 return app_private.finish_fulfillment_access_request(actor,p_request,'create_client_with_prices',payload,result);
end$function$
;
CREATE OR REPLACE FUNCTION public.read_my_supplier_price_sheet(p_provider uuid, p_client uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_fulfillment_actor();assignment app_private.fulfillment_client_selling_prices;
 book app_private.fulfillment_selling_price_books;
begin
 if not(app_private.has_fulfillment_client_capability(actor,p_client,'client.wholesale.purchase') or
  app_private.has_fulfillment_client_capability(actor,p_client,'client.orders.create')) then
  raise exception 'supplier_price_access_denied' using errcode='42501';end if;
 if not exists(select 1 from public.fulfillment_client_relationships r join public.fulfillment_provider_accounts p on p.id=r.provider_id and p.status='active'
  join public.tenants t on t.id=r.client_tenant_id and t.status='active' and t.deleted_at is null
  where r.provider_id=p_provider and r.client_tenant_id=p_client and r.status='active') then
  raise exception 'supplier_price_access_denied' using errcode='42501';end if;
 select * into assignment from app_private.fulfillment_client_selling_prices where provider_id=p_provider and client_tenant_id=p_client;
 if assignment.book_id is null then raise exception 'supplier_price_assignment_required' using errcode='23514';end if;
 select * into book from app_private.fulfillment_selling_price_books where id=assignment.book_id;
 if not exists(select 1 from public.fulfillment_provider_accounts p
  join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled'
  join app_private.fulfillment_selling_price_sellers binding on binding.seller_tenant_id=p.operator_tenant_id
   and binding.owner_tenant_id=p.operator_tenant_id and binding.status='active' and binding.book_id=book.id
  where p.id=p_provider and p.operator_tenant_id=book.owner_tenant_id and p.status='active') and not exists(
 select 1 from app_private.fulfillment_provider_price_sources source join public.fulfillment_provider_accounts p on p.id=source.provider_id and p.status='active'
 join public.fulfillment_provider_services service on service.provider_id=p.id and service.service_key='fulfillment' and service.status='enabled'
 join public.tenants t on t.id=source.source_tenant_id and t.status='active' and t.deleted_at is null
 join app_private.fulfillment_selling_price_sellers b on b.seller_tenant_id=t.id and b.owner_tenant_id=t.id and b.status='active' and b.book_id=book.id
 where source.provider_id=p_provider and source.source_tenant_id=book.owner_tenant_id) then
  raise exception 'supplier_price_assignment_changed' using errcode='40001';end if;
 if assignment.price_mode='top_tier' then
  if not exists(select 1 from app_private.fulfillment_provider_price_sources where provider_id=p_provider and source_tenant_id=assignment.named_sheet_owner_id) then raise exception 'supplier_price_assignment_changed' using errcode='40001';end if;
  return jsonb_build_object('client_tenant_id',p_client,'price_mode','top_tier','version',assignment.version,'currency','USD','rows',app_private.client_named_price_rows(assignment.named_sheet_owner_id,assignment.named_sheet_version));
 end if;
 return jsonb_build_object('client_tenant_id',p_client,'price_mode',assignment.price_mode,'version',assignment.version,'currency','USD',
  'rows',coalesce((select jsonb_agg(jsonb_build_object('source_code',row->>'source_code','name',row->>'name','specification',row->>'specification',
   'prices',case when assignment.price_mode='retail' then row->'prices' else row->assignment.price_mode end))
   from jsonb_array_elements(case when assignment.price_mode='retail' then book.retail_rows else book.wholesale_rows end) row where coalesce(row->>'catalog_status','active')<>'removed'),'[]'::jsonb));
end$function$
;
create function app_private.advance_shared_client_price_sources() returns trigger language plpgsql security definer set search_path='' as $$
declare approver uuid;begin
 if new.book_id=old.book_id or new.status<>'active' or new.seller_tenant_id<>new.owner_tenant_id then return new;end if;
 select approved_by into approver from app_private.fulfillment_selling_price_books where id=new.book_id;
 update app_private.fulfillment_client_selling_prices a set book_id=new.book_id,version=a.version+1,updated_by=approver,updated_at=clock_timestamp()
 where a.book_id=old.book_id and exists(select 1 from app_private.fulfillment_provider_price_sources source where source.provider_id=a.provider_id and source.source_tenant_id=new.seller_tenant_id);
 return new;
end$$;
revoke all on function app_private.advance_shared_client_price_sources() from public,anon,authenticated,service_role;
create trigger advance_shared_client_prices after update of book_id on app_private.fulfillment_selling_price_sellers for each row execute function app_private.advance_shared_client_price_sources();
commit;
