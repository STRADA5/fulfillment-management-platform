-- Company-owned approved price books. No identity, stock or payment grants.
-- Quote integration and explicit source imports are separate verified steps.
begin;
create table app_private.fulfillment_selling_price_books(
 id uuid primary key,owner_tenant_id uuid not null references public.tenants(id),
 version integer not null check(version>0),currency text not null default 'USD' check(currency='USD'),
 retail_rows jsonb not null check(jsonb_typeof(retail_rows)='array' and jsonb_array_length(retail_rows)<=1000),
 wholesale_rows jsonb not null check(jsonb_typeof(wholesale_rows)='array' and jsonb_array_length(wholesale_rows)<=1000),
 cost_references jsonb not null check(jsonb_typeof(cost_references)='array' and jsonb_array_length(cost_references)<=1000),
 source_sha256 text not null check(source_sha256 ~ '^[a-f0-9]{64}$'),
 approval_reference text not null check(length(approval_reference) between 1 and 500),
 approved_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 unique(owner_tenant_id,version),unique(id,owner_tenant_id)
);
create table app_private.fulfillment_selling_price_sellers(
 seller_tenant_id uuid primary key references public.tenants(id),
 owner_tenant_id uuid not null references public.tenants(id),book_id uuid not null,
 status text not null check(status in('active','disabled')),version integer not null default 1 check(version>0),
 approval_reference text not null,foreign key(book_id,owner_tenant_id) references app_private.fulfillment_selling_price_books(id,owner_tenant_id)
);
create table app_private.fulfillment_selling_price_variants(
 variant_id uuid primary key references public.product_variants(id),seller_tenant_id uuid not null references public.tenants(id),
 book_id uuid not null references app_private.fulfillment_selling_price_books(id),
 retail_index integer check(retail_index between 0 and 999),wholesale_index integer check(wholesale_index between 0 and 999),
 pack_count integer not null check(pack_count in(1,6,10,12)),version integer not null default 1 check(version>0),
 approval_reference text not null,check(retail_index is not null or wholesale_index is not null)
);
create table app_private.fulfillment_client_selling_prices(
 provider_id uuid not null references public.fulfillment_provider_accounts(id),
 client_tenant_id uuid not null references public.tenants(id),book_id uuid not null references app_private.fulfillment_selling_price_books(id),
 price_mode text not null check(price_mode in('retail','tier_2','tier_3')),version integer not null default 1 check(version>0),
 updated_by uuid not null references auth.users(id),updated_at timestamptz not null default now(),
 primary key(provider_id,client_tenant_id)
);
create table app_private.fulfillment_selling_price_events(
 id uuid primary key default gen_random_uuid(),actor_user_id uuid not null references auth.users(id),request_id uuid not null,
 owner_tenant_id uuid not null references public.tenants(id),event_kind text not null,payload jsonb not null,result jsonb not null,
 created_at timestamptz not null default now(),unique(actor_user_id,request_id)
);
alter table app_private.fulfillment_selling_price_books enable row level security;
alter table app_private.fulfillment_selling_price_sellers enable row level security;
alter table app_private.fulfillment_selling_price_variants enable row level security;
alter table app_private.fulfillment_client_selling_prices enable row level security;
alter table app_private.fulfillment_selling_price_events enable row level security;
revoke all on app_private.fulfillment_selling_price_books,app_private.fulfillment_selling_price_sellers,
 app_private.fulfillment_selling_price_variants,app_private.fulfillment_client_selling_prices,
 app_private.fulfillment_selling_price_events from public,anon,authenticated,service_role;
create trigger protect_fulfillment_selling_price_book before update or delete on app_private.fulfillment_selling_price_books
 for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger protect_fulfillment_selling_price_event before update or delete on app_private.fulfillment_selling_price_events
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.require_selling_price_staff(p_seller uuid,p_lock boolean default false) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();binding app_private.fulfillment_selling_price_sellers;
begin
 if not exists(select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null and u.deleted_at is null
  and (u.banned_until is null or u.banned_until<=now())) then raise exception 'selling_price_access_denied' using errcode='42501';end if;
 if p_lock then select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_seller for share nowait;
 else select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_seller;end if;
 if binding.status is distinct from 'active' or not exists(select 1 from public.tenants t where t.id=p_seller and t.status='active' and t.deleted_at is null)
  or not exists(select 1 from public.tenants t where t.id=binding.owner_tenant_id and t.status='active' and t.deleted_at is null) then
  raise exception 'selling_price_access_denied' using errcode='42501';end if;
 if p_lock then
  perform 1 from auth.users where id=actor for share nowait;
  perform 1 from public.tenants where id in(p_seller,binding.owner_tenant_id) order by id for share nowait;
  perform 1 from public.fulfillment_client_members where client_tenant_id=p_seller and user_id=actor for share nowait;
  perform 1 from public.fulfillment_client_entitlements where client_tenant_id=p_seller for share nowait;
  perform 1 from public.tenant_members where tenant_id=p_seller and user_id=actor for share nowait;
  perform 1 from public.platform_members where user_id=actor for share nowait;
  perform 1 from public.fulfillment_provider_accounts p where p.operator_tenant_id=binding.owner_tenant_id for share nowait;
  perform 1 from public.fulfillment_provider_services s join public.fulfillment_provider_accounts p on p.id=s.provider_id
   where p.operator_tenant_id=binding.owner_tenant_id for share of s nowait;
 end if;
 if binding.owner_tenant_id<>p_seller and not exists(select 1 from public.fulfillment_provider_accounts p
  join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled'
  where p.operator_tenant_id=binding.owner_tenant_id and p.status='active') then
  raise exception 'selling_price_access_denied' using errcode='42501';end if;
 if p_seller=binding.owner_tenant_id and exists(select 1 from public.fulfillment_provider_accounts p
  where p.operator_tenant_id=p_seller and p.status='active' and app_private.is_fulfillment_provider_manager(actor,p.id)) then
  perform app_private.require_pricing_cost_manager(p_seller);return actor;end if;
 if not(app_private.has_fulfillment_client_capability(actor,p_seller,'client.sales.create') or
  app_private.has_fulfillment_client_capability(actor,p_seller,'client.pos.checkout') or
  app_private.has_fulfillment_client_capability(actor,p_seller,'client.pricing.manage')) then
  raise exception 'selling_price_access_denied' using errcode='42501';end if;
 return actor;
exception when lock_not_available then raise exception 'selling_price_changed' using errcode='40001';
end$$;
revoke all on function app_private.require_selling_price_staff(uuid,boolean) from public,anon,authenticated,service_role;

create function app_private.approved_selling_variant_price(p_seller uuid,p_variant uuid,p_mode text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare binding app_private.fulfillment_selling_price_sellers;link app_private.fulfillment_selling_price_variants;
 book app_private.fulfillment_selling_price_books;source jsonb;pack_key text;amount bigint;cost jsonb;
begin
 if p_mode is null or p_mode not in('retail','tier_2','tier_3') then raise exception 'selling_price_mode_invalid' using errcode='22023';end if;
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_seller and status='active';
 select * into link from app_private.fulfillment_selling_price_variants where seller_tenant_id=p_seller and variant_id=p_variant;
 if binding.book_id is null or link.book_id is distinct from binding.book_id then return null;end if;
 if not exists(select 1 from public.product_variants v where v.id=p_variant and v.tenant_id=p_seller and v.deleted_at is null) then return null;end if;
 if not exists(select 1 from app_private.fulfillment_variant_packs pack where pack.variant_id=p_variant
  and pack.units_per_pack=link.pack_count and not pack.inventory_only) then return null;end if;
 select * into book from app_private.fulfillment_selling_price_books where id=link.book_id;
 pack_key:=case link.pack_count when 1 then 'single' when 6 then 'six' when 10 then 'ten' when 12 then 'twelve' end;
 if p_mode='retail' then source:=book.retail_rows->link.retail_index;else source:=book.wholesale_rows->link.wholesale_index;end if;
 if source is null then return null;end if;
 if p_mode='retail' then amount:=(source->'prices'->>pack_key)::bigint;
 else amount:=(source->p_mode->>pack_key)::bigint;end if;
 if amount is null or amount not between 1 and 1000000000 then return null;end if;
 return jsonb_build_object('book_id',book.id,'book_version',book.version,'link_version',link.version,
  'price_mode',p_mode,'pack_count',link.pack_count,'unit_price_cents',amount);
end$$;
revoke all on function app_private.approved_selling_variant_price(uuid,uuid,text) from public,anon,authenticated,service_role;

create function public.read_approved_pos_prices(p_seller uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();binding app_private.fulfillment_selling_price_sellers;
 book app_private.fulfillment_selling_price_books;
begin
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_seller;
 if binding.seller_tenant_id is null then
  if not(app_private.has_fulfillment_client_capability(actor,p_seller,'client.sales.create') or
   app_private.has_fulfillment_client_capability(actor,p_seller,'client.pos.checkout') or
   app_private.has_fulfillment_client_capability(actor,p_seller,'client.pricing.manage')) then
   perform app_private.require_pricing_cost_manager(p_seller);
  end if;
  return jsonb_build_object('configured',false,'seller_tenant_id',p_seller);
 end if;
 perform app_private.require_selling_price_staff(p_seller,false);
 select * into book from app_private.fulfillment_selling_price_books where id=binding.book_id;
 return jsonb_build_object('configured',true,'seller_tenant_id',p_seller,'book_id',book.id,'book_version',book.version,'currency',book.currency,
  'retail_rows',book.retail_rows,'wholesale_rows',book.wholesale_rows,'cost_references',book.cost_references,
  'variants',coalesce((select jsonb_agg(jsonb_build_object('variant_id',link.variant_id,'pack_count',link.pack_count,
   'retail',app_private.approved_selling_variant_price(p_seller,link.variant_id,'retail'),
   'tier_2',app_private.approved_selling_variant_price(p_seller,link.variant_id,'tier_2'),
   'tier_3',app_private.approved_selling_variant_price(p_seller,link.variant_id,'tier_3'),
   'actual_cost_ten_cents',case when link.retail_index is null then null else
    book.cost_references->link.retail_index->'actual_cost_ten_cents' end) order by link.variant_id)
   from app_private.fulfillment_selling_price_variants link where link.seller_tenant_id=p_seller and link.book_id=book.id),'[]'::jsonb),
  'reference_cost_is_sellable',false);
end$$;
revoke all on function public.read_approved_pos_prices(uuid) from public,anon,service_role;
grant execute on function public.read_approved_pos_prices(uuid) to authenticated;

create function public.read_client_selling_price_assignments(p_provider uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare owner_id uuid;
begin
 select operator_tenant_id into owner_id from public.fulfillment_provider_accounts where id=p_provider and status='active';
 perform app_private.require_pricing_cost_manager(owner_id);
 return coalesce((select jsonb_agg(jsonb_build_object('client_tenant_id',t.id,'name',t.name,'relationship_status',r.status,
  'price_mode',a.price_mode,'version',coalesce(a.version,0),'book_id',a.book_id) order by t.name,t.id)
  from public.fulfillment_client_relationships r join public.tenants t on t.id=r.client_tenant_id and t.status='active' and t.deleted_at is null
  left join app_private.fulfillment_client_selling_prices a on a.provider_id=r.provider_id and a.client_tenant_id=r.client_tenant_id
  where r.provider_id=p_provider and r.status in('pending_client_acceptance','active')),'[]'::jsonb);
end$$;
revoke all on function public.read_client_selling_price_assignments(uuid) from public,anon,service_role;
grant execute on function public.read_client_selling_price_assignments(uuid) to authenticated;

create function public.set_client_selling_price(p_provider uuid,p_client uuid,p_mode text,p_expected_version integer,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare owner_id uuid;actor uuid;current_row app_private.fulfillment_client_selling_prices;
 binding app_private.fulfillment_selling_price_sellers;payload jsonb;replay jsonb;result jsonb;
begin
 select operator_tenant_id into owner_id from public.fulfillment_provider_accounts where id=p_provider and status='active';
 actor:=app_private.require_pricing_cost_manager(owner_id);
 if p_mode is null or p_mode not in('retail','tier_2','tier_3') or p_expected_version is null or p_expected_version not between 0 and 2147483646 or p_request is null then
  raise exception 'selling_price_assignment_invalid' using errcode='22023';end if;
 perform 1 from public.fulfillment_client_relationships r join public.tenants t on t.id=r.client_tenant_id and t.status='active' and t.deleted_at is null
  where r.provider_id=p_provider and r.client_tenant_id=p_client and r.status in('pending_client_acceptance','active') for share of r,t nowait;
 if not found then raise exception 'selling_price_assignment_denied' using errcode='42501';end if;
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=owner_id and owner_tenant_id=owner_id and status='active' for share nowait;
 if binding.book_id is null then raise exception 'approved_selling_price_book_required' using errcode='23514';end if;
 payload:=jsonb_build_object('provider',p_provider,'client',p_client,'mode',p_mode,'expected_version',p_expected_version,'book_id',binding.book_id);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'set_client_selling_price',payload);
 perform app_private.require_pricing_cost_manager(owner_id);
 if replay is not null then return replay;end if;
 perform pg_advisory_xact_lock(hashtextextended('client_selling_price:'||p_provider::text||':'||p_client::text,0));
 perform app_private.require_pricing_cost_manager(owner_id);
 select * into current_row from app_private.fulfillment_client_selling_prices where provider_id=p_provider and client_tenant_id=p_client for update;
 if coalesce(current_row.version,0)<>p_expected_version then raise exception 'selling_price_assignment_changed' using errcode='40001';end if;
 if current_row.provider_id is null then
  insert into app_private.fulfillment_client_selling_prices(provider_id,client_tenant_id,book_id,price_mode,updated_by)
   values(p_provider,p_client,binding.book_id,p_mode,actor) returning * into current_row;
 else update app_private.fulfillment_client_selling_prices set book_id=binding.book_id,price_mode=p_mode,version=version+1,updated_by=actor,updated_at=clock_timestamp()
  where provider_id=p_provider and client_tenant_id=p_client returning * into current_row;end if;
 result:=jsonb_build_object('provider_id',p_provider,'client_tenant_id',p_client,'price_mode',p_mode,'version',current_row.version,
  'book_id',binding.book_id,'request_id',p_request,'actor_user_id',actor,'access_granted',false);
 insert into app_private.fulfillment_selling_price_events(actor_user_id,request_id,owner_tenant_id,event_kind,payload,result)
 values(actor,p_request,owner_id,'client_price_assigned',payload,result);
 return app_private.finish_fulfillment_access_request(actor,p_request,'set_client_selling_price',payload,result);
exception when lock_not_available then raise exception 'selling_price_assignment_changed' using errcode='40001';
end$$;
revoke all on function public.set_client_selling_price(uuid,uuid,text,integer,uuid) from public,anon,service_role;
grant execute on function public.set_client_selling_price(uuid,uuid,text,integer,uuid) to authenticated;

create function public.read_my_supplier_price_sheet(p_provider uuid,p_client uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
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
  where p.id=p_provider and p.operator_tenant_id=book.owner_tenant_id and p.status='active') then
  raise exception 'supplier_price_assignment_changed' using errcode='40001';end if;
 return jsonb_build_object('client_tenant_id',p_client,'price_mode',assignment.price_mode,'version',assignment.version,'currency','USD',
  'rows',coalesce((select jsonb_agg(jsonb_build_object('source_code',row->>'source_code','name',row->>'name','specification',row->>'specification',
   'prices',case when assignment.price_mode='retail' then row->'prices' else row->assignment.price_mode end))
   from jsonb_array_elements(case when assignment.price_mode='retail' then book.retail_rows else book.wholesale_rows end) row),'[]'::jsonb));
end$$;
revoke all on function public.read_my_supplier_price_sheet(uuid,uuid) from public,anon,service_role;
grant execute on function public.read_my_supplier_price_sheet(uuid,uuid) to authenticated;
commit;
