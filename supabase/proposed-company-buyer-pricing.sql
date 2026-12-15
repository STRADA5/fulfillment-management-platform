begin;
do $guard$begin
if md5(pg_get_functiondef('app_private.valid_buyer_account_setup_input(jsonb)'::regprocedure))<>'bb4f1b53a6997d2a1d31e0326b7607d2'then raise exception 'company_buyer_predecessor_changed: valid_buyer_account_setup_input';end if;
if md5(pg_get_functiondef('app_private.buyer_account_setup_context(uuid,uuid)'::regprocedure))<>'a03f3e6c6a0ba50eef99d791117003c1'then raise exception 'company_buyer_predecessor_changed: buyer_account_setup_context';end if;
if md5(pg_get_functiondef('public.register_fulfillment_buyer_setup_intent(uuid,jsonb,jsonb,jsonb,uuid)'::regprocedure))<>'fd85d1bc98158c5c28b4cfc78d67a5f2'then raise exception 'company_buyer_predecessor_changed: register_fulfillment_buyer_setup_intent';end if;
if md5(pg_get_functiondef('app_private.create_reviewed_buyer_account_core(uuid,jsonb,jsonb,jsonb,uuid)'::regprocedure))<>'c32f492e40f2a0baa6885e225db69754'then raise exception 'company_buyer_predecessor_changed: create_reviewed_buyer_account_core';end if;
if md5(pg_get_functiondef('public.manage_bulk_buyer(uuid,text,jsonb)'::regprocedure))<>'9de0a789e90cd731e62b2562cc05ee3f'then raise exception 'company_buyer_predecessor_changed: manage_bulk_buyer';end if;
if md5(pg_get_functiondef('app_private.registered_pack_tier_price(uuid,uuid,text,boolean)'::regprocedure))<>'fc43209ff339591876c829a957bfbc45'then raise exception 'company_buyer_predecessor_changed: registered_pack_tier_price';end if;
if md5(pg_get_functiondef('public.read_bulk_buyer_portal(text,uuid)'::regprocedure))<>'8fee8c142f360f6d261cf21b2ab68e01'then raise exception 'company_buyer_predecessor_changed: read_bulk_buyer_portal';end if;
if md5(pg_get_functiondef('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)'::regprocedure))<>'f3dff55d3866a6b4f4232392dd766fcc'then raise exception 'company_buyer_predecessor_changed: submit_bulk_buyer_order';end if;
if md5(pg_get_functiondef('app_private.require_buyer_commerce_account(bulk_buyer_accounts)'::regprocedure))<>'80a6ba47ba094d11a113ff7f51d2e0b7'then raise exception 'company_buyer_predecessor_changed: require_buyer_commerce_account';end if;
end$guard$;
-- Additive modern buyer pricing. No stock, account, membership, or payment writes.
-- Installed only after exact predecessor guards and disposable database checks.
create table app_private.buyer_company_price_routes(
 id uuid primary key,owner_tenant_id uuid not null references public.tenants(id),
 version bigint not null check(version>0),client_tenant_id uuid not null references public.tenants(id),
 source_location_id uuid not null references public.fulfillment_locations(id),
 ordering_email text not null check(ordering_email=lower(btrim(ordering_email))),
 account_name text not null check(length(account_name) between 2 and 120),
 approved_by uuid not null references auth.users(id),approval_reference text not null,
 category_tax_rates jsonb not null check(jsonb_typeof(category_tax_rates)='object'),
 cost_source_snapshot jsonb not null check(jsonb_typeof(cost_source_snapshot)='object'),
 cost_manifest jsonb not null check(jsonb_typeof(cost_manifest)='array' and jsonb_array_length(cost_manifest)>0),
 created_at timestamptz not null default now(),unique(owner_tenant_id,version),
 check(owner_tenant_id<>client_tenant_id)
);
create table app_private.buyer_company_price_heads(
 owner_tenant_id uuid primary key references public.tenants(id),route_id uuid not null unique references app_private.buyer_company_price_routes(id),
 enabled boolean not null default true
);
create table app_private.buyer_internal_account_bindings(
 account_id uuid primary key references public.bulk_buyer_accounts(id),route_id uuid not null references app_private.buyer_company_price_routes(id),
 client_tenant_id uuid not null references public.tenants(id),created_at timestamptz not null default now(),
 unique(route_id,client_tenant_id)
);
-- A shared identity anchor accepts both original immutable legacy price events
-- and explicitly approved modern company routes. Existing catalog IDs survive.
create table app_private.buyer_pack_price_anchors(
 id uuid primary key,owner_tenant_id uuid not null references public.tenants(id),variant_id uuid not null references public.product_variants(id),
 legacy_event_id uuid unique references app_private.fulfillment_pack_tier_price_events(id),
 route_id uuid references app_private.buyer_company_price_routes(id),snapshot jsonb not null,
 created_at timestamptz not null default now(),
 check((legacy_event_id is not null and route_id is null and id=legacy_event_id) or (legacy_event_id is null and route_id is not null)),
 unique(route_id,variant_id)
);
insert into app_private.buyer_pack_price_anchors(id,owner_tenant_id,variant_id,legacy_event_id,snapshot,created_at)
 select id,owner_tenant_id,variant_id,id,snapshot,created_at from app_private.fulfillment_pack_tier_price_events;
alter table public.bulk_buyer_catalog drop constraint bulk_buyer_catalog_pack_price_event_id_fkey;
alter table public.bulk_buyer_catalog add constraint bulk_buyer_catalog_pack_price_event_id_fkey
 foreign key(pack_price_event_id) references app_private.buyer_pack_price_anchors(id);
create function app_private.retain_legacy_buyer_price_anchor()returns trigger language plpgsql security definer set search_path='' as $$begin
 insert into app_private.buyer_pack_price_anchors(id,owner_tenant_id,variant_id,legacy_event_id,snapshot,created_at)
 values(new.id,new.owner_tenant_id,new.variant_id,new.id,new.snapshot,new.created_at);return new;
end$$;
revoke all on function app_private.retain_legacy_buyer_price_anchor()from public,anon,authenticated,service_role;
create trigger retain_legacy_buyer_price_anchor after insert on app_private.fulfillment_pack_tier_price_events
 for each row execute function app_private.retain_legacy_buyer_price_anchor();
do $$declare t text;begin foreach t in array array['buyer_company_price_routes','buyer_company_price_heads','buyer_internal_account_bindings','buyer_pack_price_anchors']loop
 execute format('alter table app_private.%I enable row level security',t);
 execute format('revoke all on app_private.%I from public,anon,authenticated,service_role',t);
 if t<>'buyer_company_price_heads'then execute format('create trigger protect_%1$I before update or delete on app_private.%1$I for each row execute function app_private.reject_fulfillment_immutable_change()',t);end if;
 end loop;end$$;

create function app_private.buyer_company_route(p_owner uuid,p_lock boolean)
returns app_private.buyer_company_price_routes language plpgsql security definer set search_path='' as $$
declare route app_private.buyer_company_price_routes;head app_private.buyer_company_price_heads;begin
 if p_lock then select * into head from app_private.buyer_company_price_heads where owner_tenant_id=p_owner for share nowait;
 else select * into head from app_private.buyer_company_price_heads where owner_tenant_id=p_owner;end if;
 if not coalesce(head.enabled,false)then return null;end if;
 select * into route from app_private.buyer_company_price_routes where id=head.route_id and owner_tenant_id=p_owner;
 if route.id is null or not exists(select 1 from public.tenants where id=p_owner and status='active' and deleted_at is null)then return null;end if;
 if p_lock then
  perform 1 from public.tenants where id=p_owner for share nowait;
  perform 1 from app_private.organization_pricing_settings where tenant_id=p_owner for share nowait;
 end if;
 if not exists(select 1 from app_private.organization_pricing_settings where tenant_id=p_owner and mode='organization_tier')then return null;end if;
 return route;
exception when lock_not_available then raise exception 'company_buyer_pricing_busy'using errcode='40001';end$$;
revoke all on function app_private.buyer_company_route(uuid,boolean)from public,anon,authenticated,service_role;

create function app_private.can_read_internal_buyer_cost(p_owner uuid,p_lock boolean default false)returns boolean language plpgsql security definer set search_path=''as $$
declare route app_private.buyer_company_price_routes;actor uuid;begin
 actor:=app_private.require_customer_portal_actor();route:=app_private.buyer_company_route(p_owner,false);
 if route.id is null then return false;end if;
 if p_lock then perform 1 from public.tenants where id=route.client_tenant_id for share nowait;end if;
 if not exists(select 1 from public.tenants where id=route.client_tenant_id and status='active'and deleted_at is null)then return false;end if;
 begin perform app_private.require_pricing_cost_manager(p_owner);return true;exception when insufficient_privilege then null;end;
 if p_lock then
  perform 1 from public.fulfillment_client_entitlements where client_tenant_id=route.client_tenant_id for share nowait;
  perform 1 from public.fulfillment_client_members where client_tenant_id=route.client_tenant_id and user_id=actor order by id for share nowait;
 end if;
 return app_private.has_fulfillment_client_capability(actor,route.client_tenant_id,'client.wholesale.purchase');
end$$;
revoke all on function app_private.can_read_internal_buyer_cost(uuid,boolean)from public,anon,authenticated,service_role;

create function app_private.company_buyer_cost_source(p_owner uuid,p_lock boolean)returns jsonb language plpgsql security definer set search_path=''as $$begin
 if p_lock then
  if not pg_try_advisory_xact_lock_shared(hashtextextended('company-buyer-cost-source:'||p_owner::text,0))then raise exception 'company_buyer_cost_source_busy'using errcode='40001';end if;
  perform 1 from app_private.fulfillment_pricing_cost_rows where owner_tenant_id=p_owner order by source_code collate "C" for share nowait;
  perform 1 from app_private.fulfillment_company_cost_profiles where seller_tenant_id=p_owner order by profile_key for share nowait;
 end if;
 return jsonb_build_object('cost_rows',coalesce((select jsonb_agg(jsonb_build_object('source_code',source_code,'actual_cost_cents',actual_cost_cents,'source_pack_count',source_pack_count,'version',version)order by source_code collate "C")from app_private.fulfillment_pricing_cost_rows where owner_tenant_id=p_owner),'[]'::jsonb),
  'profiles',coalesce((select jsonb_agg(jsonb_build_object('retail_index',retail_index,'wholesale_index',wholesale_index,'cost_cents',cost_cents,'version',version)order by retail_index nulls last,wholesale_index nulls last)from app_private.fulfillment_company_cost_profiles where seller_tenant_id=p_owner),'[]'::jsonb));
end$$;
revoke all on function app_private.company_buyer_cost_source(uuid,boolean)from public,anon,authenticated,service_role;
create function app_private.serialize_company_buyer_cost_source()returns trigger language plpgsql security definer set search_path=''as $$
declare owner_id uuid;begin
 if tg_table_name='fulfillment_pricing_cost_rows'then
  owner_id:=case when tg_op='DELETE'then old.owner_tenant_id else new.owner_tenant_id end;
 else owner_id:=case when tg_op='DELETE'then old.seller_tenant_id else new.seller_tenant_id end;end if;
 if exists(select 1 from app_private.buyer_company_price_heads where owner_tenant_id=owner_id)and
  not pg_try_advisory_xact_lock(hashtextextended('company-buyer-cost-source:'||owner_id::text,0))then
  raise exception 'company_buyer_cost_source_busy'using errcode='40001';end if;
 if tg_op='DELETE'then return old;end if;return new;
end$$;
revoke all on function app_private.serialize_company_buyer_cost_source()from public,anon,authenticated,service_role;
create trigger serialize_company_buyer_cost_source before insert or update or delete on app_private.fulfillment_pricing_cost_rows
 for each row execute function app_private.serialize_company_buyer_cost_source();
create trigger serialize_company_buyer_profile_source before insert or update or delete on app_private.fulfillment_company_cost_profiles
 for each row execute function app_private.serialize_company_buyer_cost_source();

create function app_private.company_buyer_pack_identity(p_owner uuid,p_variant uuid,p_lock boolean)returns jsonb language plpgsql security definer set search_path=''as $$
declare product public.products;variant public.product_variants;pack app_private.fulfillment_variant_packs;begin
 select * into pack from app_private.fulfillment_variant_packs where variant_id=p_variant;
 if pack.variant_id is null or pack.inventory_only then return null;end if;
 if p_lock then
  select * into product from public.products where id=pack.product_id and tenant_id=p_owner for share nowait;
  select * into variant from public.product_variants where id=p_variant and tenant_id=p_owner for share nowait;
 else
  select * into product from public.products where id=pack.product_id and tenant_id=p_owner;
  select * into variant from public.product_variants where id=p_variant and tenant_id=p_owner;
 end if;
 if product.id is null or variant.id is null or product.deleted_at is not null or variant.deleted_at is not null
  or product.status not in('draft','active') or variant.status not in('hidden','active') or variant.product_id<>product.id
  or variant.sku is distinct from pack.sku or variant.currency<>'USD'
  or coalesce(variant.option_values->>'fulfillment_offer_kind','standard')<>'standard'then return null;end if;
 return jsonb_build_object('owner_tenant_id',p_owner,'product_id',product.id,'variant_id',variant.id,'sku',pack.sku,
  'product_name',product.name,'variant_name',variant.name,'units_per_pack',pack.units_per_pack,'currency',variant.currency,
  'classification',product.classification,'requires_age_gate',product.requires_age_gate,'compliance_summary',product.compliance_summary);
exception when lock_not_available then raise exception 'company_buyer_pricing_busy'using errcode='40001';end$$;
revoke all on function app_private.company_buyer_pack_identity(uuid,uuid,boolean)from public,anon,authenticated,service_role;

create function app_private.company_buyer_price_evidence(p_owner uuid,p_variant uuid,p_plan text,p_lock boolean)returns jsonb
language plpgsql security definer set search_path=''as $$
declare route app_private.buyer_company_price_routes;anchor app_private.buyer_pack_price_anchors;identity jsonb;basis jsonb;
 selected jsonb;amount bigint;units integer;cost bigint;matches integer;source_owner uuid;begin
 route:=app_private.buyer_company_route(p_owner,p_lock);
 if route.id is null or p_plan is null or p_plan not in('retail','tier_2','top_tier','internal_cost')then return null;end if;
 select * into anchor from app_private.buyer_pack_price_anchors where route_id=route.id and variant_id=p_variant and owner_tenant_id=p_owner;
 if anchor.id is null then return null;end if;
 identity:=app_private.company_buyer_pack_identity(p_owner,p_variant,p_lock);
 if identity is null or identity is distinct from anchor.snapshot then return null;end if;
 if p_lock then
  perform 1 from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_owner for share nowait;
  perform 1 from app_private.fulfillment_selling_price_variants where seller_tenant_id=p_owner and variant_id=p_variant for share nowait;
 end if;
 if not exists(select 1 from app_private.fulfillment_selling_price_sellers b
  join app_private.fulfillment_selling_price_variants v on v.seller_tenant_id=b.seller_tenant_id and v.book_id=b.book_id
  join app_private.fulfillment_selling_price_books bk on bk.id=b.book_id
  where b.seller_tenant_id=p_owner and b.status='active'and b.owner_tenant_id=p_owner and v.variant_id=p_variant
   and v.offer_kind='standard'and v.pack_count=(identity->>'units_per_pack')::integer
   and(bk.wholesale_rows->v.wholesale_index is not null or bk.retail_rows->v.retail_index is not null)
   and coalesce(bk.wholesale_rows->v.wholesale_index->>'catalog_status','active')='active'
   and coalesce(bk.retail_rows->v.retail_index->>'catalog_status','active')='active')then return null;end if;
 units:=(identity->>'units_per_pack')::integer;
 if p_plan='internal_cost'then
  if not app_private.can_read_internal_buyer_cost(p_owner,p_lock)then return null;end if;
  if route.cost_source_snapshot is distinct from app_private.company_buyer_cost_source(p_owner,p_lock)then return null;end if;
  select count(*),jsonb_agg(x)->0 into matches,basis from jsonb_array_elements(route.cost_manifest)x where x->>'product_id'=identity->>'product_id';
  if matches<>1 then return null;end if;
  cost:=(basis->'purchase_basis'->>'purchase_cost_cents')::bigint;
  if cost<1 or (basis->'purchase_basis'->>'purchase_units')::integer<1 then return null;end if;
  -- Round the full physical package once, retaining fractional ampule bases.
  amount:=round(cost::numeric*units/(basis->'purchase_basis'->>'purchase_units')::numeric)::bigint;
  selected:=jsonb_build_object('price_mode',p_plan,'route_id',route.id,'route_version',route.version,
   'product_id',identity->'product_id','pack_count',units,'purchase_basis',basis->'purchase_basis','unit_price_cents',amount);
 else
  if p_lock then
   if p_plan='top_tier'then
    source_owner:=app_private.company_quote_top_tier_source(p_owner);
    if source_owner is null then return null;end if;
    if not pg_try_advisory_xact_lock_shared(hashtextextended('named-price-sheet:'||source_owner::text||':top-tier',0))then
     raise exception 'company_buyer_pricing_busy'using errcode='40001';end if;
   end if;
  end if;
  selected:=app_private.approved_selling_variant_price(p_owner,p_variant,p_plan);
  amount:=(selected->>'unit_price_cents')::bigint;
 end if;
 if selected is null or amount is null or amount not between 1 and 100000000 then return null;end if;
 return jsonb_build_object('anchor_id',anchor.id,'route_id',route.id,'route_version',route.version,'plan',p_plan,'selection',selected,
  'terms',jsonb_build_object('unit_price_cents',amount,'minimum_quantity',1,'quantity_increment',1,'maximum_quantity',100000));
exception when lock_not_available then raise exception 'company_buyer_pricing_busy'using errcode='40001';end$$;
revoke all on function app_private.company_buyer_price_evidence(uuid,uuid,text,boolean)from public,anon,authenticated,service_role;

create function app_private.company_buyer_plan_allowed(p_owner uuid,p_plan text)returns boolean language plpgsql security definer set search_path=''as $$begin
 if exists(select 1 from app_private.buyer_company_price_heads where owner_tenant_id=p_owner)then
  if (app_private.buyer_company_route(p_owner,true)).id is null then return false;end if;
  return p_plan in('retail','tier_2','top_tier') or(p_plan='internal_cost'and app_private.can_read_internal_buyer_cost(p_owner,true));
 end if;
 return p_plan in('tier_2','tier_3');
end$$;
revoke all on function app_private.company_buyer_plan_allowed(uuid,text)from public,anon,authenticated,service_role;

create function app_private.require_internal_buyer_account(p_account public.bulk_buyer_accounts)returns void language plpgsql security definer set search_path=''as $$
declare route app_private.buyer_company_price_routes;original_route app_private.buyer_company_price_routes;binding app_private.buyer_internal_account_bindings;begin
 if p_account.pricing_tier is distinct from 'internal_cost'then return;end if;
 route:=app_private.buyer_company_route(p_account.tenant_id,true);
 select * into binding from app_private.buyer_internal_account_bindings where account_id=p_account.id;
 select * into original_route from app_private.buyer_company_price_routes where id=binding.route_id;
 if route.id is null or original_route.owner_tenant_id is distinct from route.owner_tenant_id or binding.client_tenant_id is distinct from route.client_tenant_id
  or original_route.ordering_email is distinct from route.ordering_email or original_route.source_location_id is distinct from route.source_location_id
  or p_account.fulfillment_location_id is distinct from route.source_location_id
  or not exists(select 1 from public.customers where id=p_account.customer_id and tenant_id=p_account.tenant_id
   and lower(email)=route.ordering_email and status='active'and deleted_at is null)
  or not app_private.can_read_internal_buyer_cost(p_account.tenant_id,true)then
  raise exception 'internal_buyer_account_unavailable'using errcode='42501';end if;
end$$;
revoke all on function app_private.require_internal_buyer_account(public.bulk_buyer_accounts)from public,anon,authenticated,service_role;

-- Merchant-approved category settings, not a certification of tax exemptions.
create function app_private.company_buyer_item_tax(p_owner uuid,p_product uuid,p_amount bigint,p_fallback integer,p_lock boolean)returns jsonb
language plpgsql security definer set search_path=''as $$
declare route app_private.buyer_company_price_routes;settings jsonb;rate integer;begin
 if p_amount<0 or p_amount>2000000000 or p_fallback not between 0 and 10000 then raise exception 'buyer_tax_input_invalid'using errcode='22023';end if;
 if not exists(select 1 from app_private.buyer_company_price_heads where owner_tenant_id=p_owner)then
  return jsonb_build_object('basis_points',p_fallback,'tax_cents',round(p_amount::numeric*p_fallback/10000));
 end if;
 route:=app_private.buyer_company_route(p_owner,p_lock);
 if route.id is null then raise exception 'company_buyer_pricing_unavailable'using errcode='23514';end if;
 if p_lock then perform 1 from public.products where id=p_product and tenant_id=p_owner for share nowait;end if;
 settings:=app_private.inventory_item_settings(p_owner,p_product);
 rate:=(route.category_tax_rates->>(settings->>'category'))::integer;
 if rate is null or rate not between 0 and 10000 then raise exception 'buyer_category_tax_review_required'using errcode='23514';end if;
 return jsonb_build_object('basis_points',rate,'tax_cents',round(p_amount::numeric*rate/10000),'category',settings->>'category',
  'settings_version',settings->'version','route_id',route.id,'route_version',route.version,'approval_reference',route.approval_reference);
exception when lock_not_available then raise exception 'company_buyer_pricing_busy'using errcode='40001';end$$;
revoke all on function app_private.company_buyer_item_tax(uuid,uuid,bigint,integer,boolean)from public,anon,authenticated,service_role;

alter table public.bulk_buyer_accounts drop constraint bulk_buyer_accounts_pricing_tier_check;
alter table public.bulk_buyer_accounts add constraint bulk_buyer_accounts_pricing_tier_check check(pricing_tier in('tier_2','tier_3','retail','top_tier','internal_cost'));
CREATE OR REPLACE FUNCTION app_private.valid_buyer_account_setup_input(value jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$select coalesce(jsonb_typeof(value)='object' and
 value ?& array['name','email','line1','line2','city','region','postal_code','shipping_cents','tax_basis_points','pricing_tier','fulfillment_location_id'] and
 value-array['name','email','line1','line2','city','region','postal_code','shipping_cents','tax_basis_points','pricing_tier','fulfillment_location_id']='{}'::jsonb and
 app_private.buyer_setup_clean_text(value->'name',2,120) and app_private.buyer_setup_clean_text(value->'email',3,254) and
 value->>'email'=lower(value->>'email') and value->>'email' ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' and
 app_private.buyer_setup_clean_text(value->'line1',1,200) and app_private.buyer_setup_clean_text(value->'line2',0,200) and
 app_private.buyer_setup_clean_text(value->'city',1,100) and app_private.buyer_setup_clean_text(value->'postal_code',1,20) and
 jsonb_typeof(value->'region')='string' and value->>'region' ~ '^[A-Z]{2}$' and
 jsonb_typeof(value->'shipping_cents')='number' and value->>'shipping_cents' ~ '^(0|[1-9][0-9]{0,5}|1000000)$' and
 jsonb_typeof(value->'tax_basis_points')='number' and value->>'tax_basis_points' ~ '^(0|[1-9][0-9]{0,3}|10000)$' and
 jsonb_typeof(value->'pricing_tier')='string' and value->>'pricing_tier' in('standard','tier_2','tier_3','retail','top_tier','internal_cost') and
 jsonb_typeof(value->'fulfillment_location_id')='string' and value->>'fulfillment_location_id' ~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$',false)$function$
;
CREATE OR REPLACE FUNCTION app_private.buyer_account_setup_context(p_owner uuid, p_location uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare route app_private.buyer_company_price_routes;answer jsonb;actor uuid;owner_row public.tenants;location public.fulfillment_locations;portal public.bulk_buyer_portals;
 pricing app_private.organization_pricing_settings;provider public.fulfillment_provider_accounts;operator_row public.tenants;
 relationship public.fulfillment_client_relationships;service public.fulfillment_client_services;provider_service public.fulfillment_provider_services;
begin
 actor:=app_private.lock_customer_access_approval_actor(p_owner);
 select * into owner_row from public.tenants where id=p_owner for share nowait;
 select * into pricing from app_private.organization_pricing_settings where tenant_id=p_owner for share nowait;
 select * into portal from public.bulk_buyer_portals where tenant_id=p_owner for share nowait;
 select * into location from public.fulfillment_locations where id=p_location for share nowait;
 if pricing.tenant_id is null or portal.tenant_id is null or location.id is null then
  raise exception 'buyer_setup_context_unavailable' using errcode='23514';end if;
 perform app_private.validate_fulfillment_stock_location(p_owner,location.provider_id,location.id);
 if location.provider_id is not null then
  select * into provider from public.fulfillment_provider_accounts where id=location.provider_id for share nowait;
  select * into operator_row from public.tenants where id=provider.operator_tenant_id for share nowait;
  select * into provider_service from public.fulfillment_provider_services where provider_id=provider.id and service_key='fulfillment' for share nowait;
  if provider.status is distinct from 'active' or operator_row.status is distinct from 'active' or operator_row.deleted_at is not null
   or provider_service.status is distinct from 'enabled' then raise exception 'buyer_setup_source_unavailable' using errcode='23514';end if;
  if provider.operator_tenant_id<>p_owner then
   select * into relationship from public.fulfillment_client_relationships where provider_id=provider.id and client_tenant_id=p_owner for share nowait;
   select * into service from public.fulfillment_client_services where relationship_id=relationship.id and service_key='fulfillment' for share nowait;
   if relationship.status is distinct from 'active' or service.status is distinct from 'enabled' then
    raise exception 'buyer_setup_source_unavailable' using errcode='23514';end if;
  end if;
 end if;
 perform app_private.require_customer_portal_actor();perform app_private.require_bulk_seller(p_owner);
 answer:=jsonb_build_object('owner_tenant_id',p_owner,'reviewing_actor_id',actor,
  'owner',jsonb_build_object('name',owner_row.name,'version',app_private.buyer_setup_context_version('tenants',p_owner::text)),
  'pricing',jsonb_build_object('mode',pricing.mode,'approved_by',pricing.approved_by,'reference',pricing.approval_reference,
   'created_at',to_char(pricing.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
   'version',app_private.buyer_setup_context_version('organization_pricing_settings',p_owner::text)),
  'portal',jsonb_build_object('slug',portal.slug,'name',portal.name,'enabled',portal.enabled,
   'version',app_private.buyer_setup_context_version('bulk_buyer_portals',p_owner::text)),
  'source',jsonb_build_object('id',location.id,'name',location.name,'provider_id',location.provider_id,'operator_tenant_id',provider.operator_tenant_id,
   'relationship_id',relationship.id,
   'versions',jsonb_build_object('location',app_private.buyer_setup_context_version('fulfillment_locations',location.id::text),
    'provider',case when provider.id is not null then app_private.buyer_setup_context_version('fulfillment_provider_accounts',provider.id::text) end,
    'operator',case when provider.id is not null then app_private.buyer_setup_context_version('tenants',provider.operator_tenant_id::text) end,
    'provider_service',case when provider.id is not null then app_private.buyer_setup_context_version('fulfillment_provider_services',provider.id::text||':fulfillment') end,
    'relationship',case when relationship.id is not null then app_private.buyer_setup_context_version('fulfillment_client_relationships',relationship.id::text) end,
    'service',case when relationship.id is not null then app_private.buyer_setup_context_version('fulfillment_client_services',relationship.id::text||':fulfillment') end)));
route:=app_private.buyer_company_route(p_owner,true);
 if route.id is not null then
  answer:=jsonb_set(answer,'{pricing,account_plans}','["retail","tier_2","top_tier"]'::jsonb);
  if location.id=route.source_location_id and app_private.can_read_internal_buyer_cost(p_owner)then
   answer:=jsonb_set(answer,'{pricing,account_plans}','["retail","tier_2","top_tier","internal_cost"]'::jsonb)
    ||jsonb_build_object('internal_purchase',jsonb_build_object('client_tenant_id',route.client_tenant_id,'name',route.account_name,'ordering_email',route.ordering_email,'version',route.version::text));
  end if;
 elsif exists(select 1 from app_private.buyer_company_price_heads where owner_tenant_id=p_owner)then
  raise exception 'company_buyer_pricing_unavailable'using errcode='23514';
 end if;
 return answer;
exception when lock_not_available then raise exception 'buyer_setup_busy' using errcode='40001';
end $function$
;
CREATE OR REPLACE FUNCTION public.register_fulfillment_buyer_setup_intent(p_owner uuid, p_input jsonb, p_context jsonb, p_review jsonb, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_customer_portal_actor();existing app_private.buyer_setup_intents;current_context jsonb;
 intent_id uuid:=gen_random_uuid();audit_id uuid;recorded timestamptz;
begin
 perform app_private.require_bulk_seller(p_owner);
 if p_request is null or not app_private.valid_buyer_account_setup_input(p_input) or not app_private.valid_buyer_account_setup_review(p_review)
  or jsonb_typeof(p_context) is distinct from 'object' then raise exception 'buyer_setup_explicit_review_required' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0));
 perform app_private.lock_customer_access_approval_actor(p_owner);
 select * into existing from app_private.buyer_setup_intents where actor_user_id=actor and request_id=p_request;
 if existing.id is not null then
  if existing.owner_tenant_id is distinct from p_owner or existing.input is distinct from p_input or existing.context is distinct from p_context or existing.review is distinct from p_review then
   raise exception 'buyer_setup_intent_conflict' using errcode='23505';end if;
  return public.read_fulfillment_buyer_setup_intent(p_owner,p_request);
 end if;
 if exists(select 1 from public.fulfillment_access_request_receipts where actor_user_id=actor and request_id=p_request) then
  raise exception 'buyer_setup_intent_key_used' using errcode='23505';end if;
 current_context:=app_private.buyer_account_setup_context(p_owner,(p_input->>'fulfillment_location_id')::uuid);
 if current_context is distinct from p_context then raise exception 'buyer_setup_review_changed' using errcode='40001';end if;
 if (current_context->'pricing'->>'mode'='standard') is distinct from (p_input->>'pricing_tier'='standard') then
  raise exception 'buyer_setup_approved_pricing_required' using errcode='23514';end if;
 
 if current_context->'pricing'->>'mode'='organization_tier'and not app_private.company_buyer_plan_allowed(p_owner,p_input->>'pricing_tier')then
  raise exception 'buyer_setup_approved_pricing_required'using errcode='23514';end if;
 if p_input->>'pricing_tier'='internal_cost'and(current_context->'internal_purchase'->>'ordering_email'is distinct from p_input->>'email'
  or current_context->'internal_purchase'->>'name'is distinct from p_input->>'name')then
  raise exception 'internal_buyer_exact_account_required'using errcode='23514';end if;
recorded:=clock_timestamp();
 insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id,created_at)
  values(p_owner,actor,'account_setup_prepared',intent_id,recorded) returning id into audit_id;
 insert into app_private.buyer_setup_intents(id,owner_tenant_id,actor_user_id,request_id,audit_id,input,context,review,created_at)
  values(intent_id,p_owner,actor,p_request,audit_id,p_input,current_context,p_review,recorded);
 return public.read_fulfillment_buyer_setup_intent(p_owner,p_request);
end $function$
;
CREATE OR REPLACE FUNCTION app_private.create_reviewed_buyer_account_core(p_owner uuid, p_input jsonb, p_context jsonb, p_review jsonb, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_customer_portal_actor();payload jsonb;previous jsonb;current_context jsonb;
 customer_id uuid;address_id uuid;account_id uuid;account public.bulk_buyer_accounts;saved_address public.customer_addresses;saved_email text;
 after_image jsonb;event_id uuid:=gen_random_uuid();
 audit_id uuid;recorded timestamptz;result jsonb;
begin
 perform app_private.require_bulk_seller(p_owner);
 if not app_private.valid_buyer_account_setup_input(p_input) or not app_private.valid_buyer_account_setup_review(p_review)
  or jsonb_typeof(p_context) is distinct from 'object' then raise exception 'buyer_setup_explicit_review_required' using errcode='22023';end if;
 payload:=jsonb_build_object('owner_tenant_id',p_owner,'input',p_input,'context',p_context,'review',p_review);
 previous:=app_private.begin_fulfillment_access_request(actor,p_request,'reviewed_buyer_account_setup',payload);
 perform app_private.lock_customer_access_approval_actor(p_owner);
 if previous is not null then return previous||jsonb_build_object('replayed',true);end if;
 current_context:=app_private.buyer_account_setup_context(p_owner,(p_input->>'fulfillment_location_id')::uuid);
 if current_context is distinct from p_context then raise exception 'buyer_setup_review_changed' using errcode='40001';end if;
 if (current_context->'pricing'->>'mode'='standard' and p_input->>'pricing_tier'<>'standard') or
  (current_context->'pricing'->>'mode'='organization_tier' and not app_private.company_buyer_plan_allowed(p_owner,p_input->>'pricing_tier')) then
  raise exception 'buyer_setup_approved_pricing_required' using errcode='23514';end if;

 if current_context->'pricing'->>'mode'='organization_tier'and not app_private.company_buyer_plan_allowed(p_owner,p_input->>'pricing_tier')then
  raise exception 'buyer_setup_approved_pricing_required'using errcode='23514';end if;
 if p_input->>'pricing_tier'='internal_cost'and(current_context->'internal_purchase'->>'ordering_email'is distinct from p_input->>'email'
  or current_context->'internal_purchase'->>'name'is distinct from p_input->>'name')then
  raise exception 'internal_buyer_exact_account_required'using errcode='23514';end if;
 if p_input->>'pricing_tier'='internal_cost'then
  perform pg_advisory_xact_lock(hashtextextended('internal-buyer-account:'||p_owner::text,0));
  if exists(select 1 from app_private.buyer_internal_account_bindings b join app_private.buyer_company_price_routes r on r.id=b.route_id where r.owner_tenant_id=p_owner and b.client_tenant_id=(current_context->'internal_purchase'->>'client_tenant_id')::uuid)then
   raise exception 'internal_buyer_account_already_exists'using errcode='23505';end if;
 end if;
 select id into customer_id from public.customers where tenant_id=p_owner and lower(email)=p_input->>'email' and status='active' and deleted_at is null
  order by created_at,id limit 1 for share nowait;
 if customer_id is null then
  insert into public.customers(tenant_id,email,first_name) values(p_owner,p_input->>'email',p_input->>'name') returning id into customer_id;
 end if;
 insert into public.customer_addresses(tenant_id,customer_id,name,line1,line2,city,region,postal_code,country)
  values(p_owner,customer_id,p_input->>'name',p_input->>'line1',nullif(p_input->>'line2',''),p_input->>'city',p_input->>'region',p_input->>'postal_code','US') returning id into address_id;
 account_id:=public.manage_bulk_buyer(p_owner,'account',p_input||jsonb_build_object('customer_id',customer_id,'address_id',address_id,'active',true,'currency','USD',
  'pricing_tier',case when p_input->>'pricing_tier'='standard' then null else p_input->>'pricing_tier' end));
 update public.bulk_buyer_accounts set fulfillment_location_id=(p_input->>'fulfillment_location_id')::uuid where id=account_id and tenant_id=p_owner returning * into account;
 if account.name is distinct from p_input->>'name' or account.customer_id is distinct from customer_id or account.address_id is distinct from address_id or
  account.pricing_tier is distinct from (case when p_input->>'pricing_tier'='standard' then null else p_input->>'pricing_tier' end) or
  account.shipping_cents is distinct from (p_input->>'shipping_cents')::integer or account.tax_basis_points is distinct from (p_input->>'tax_basis_points')::integer then
  raise exception 'buyer_setup_after_image_mismatch' using errcode='23514';end if;
 if p_input->>'pricing_tier'='internal_cost'then
  insert into app_private.buyer_internal_account_bindings(account_id,route_id,client_tenant_id)
  select account_id,r.id,r.client_tenant_id from app_private.buyer_company_route(p_owner,true)r;
 end if;
 select a.* into saved_address from public.customer_addresses a where a.id=address_id and a.tenant_id=p_owner and a.customer_id=account.customer_id;
 select lower(c.email) into saved_email from public.customers c where c.id=account.customer_id and c.tenant_id=p_owner and c.status='active' and c.deleted_at is null;
 after_image:=jsonb_build_object('id',account.id,'customer_id',account.customer_id,'address_id',account.address_id,'name',account.name,'customer_email',saved_email,
  'active',account.active,'currency',account.currency,'commercial_version',account.commercial_version,'shipping_cents',account.shipping_cents,
  'tax_basis_points',account.tax_basis_points,'pricing_tier',account.pricing_tier,'fulfillment_location_id',account.fulfillment_location_id,
  'address',jsonb_build_object('line1',saved_address.line1,'line2',saved_address.line2,'city',saved_address.city,'region',saved_address.region,'postal_code',saved_address.postal_code,'country',saved_address.country));
 recorded:=clock_timestamp();
 insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id,created_at)
  values(p_owner,actor,'account_setup_reviewed',account_id,recorded) returning id into audit_id;
 result:=jsonb_build_object('status','buyer_account_setup_saved','owner_tenant_id',p_owner,'account_id',account_id,'actor_user_id',actor,'request_id',p_request,
  'setup_event_id',event_id,'audit_id',audit_id,'recorded_at',to_char(recorded at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'input',p_input,'context',current_context,'review',p_review,'after_image',after_image,'historical',true,'membership_changed',false,
  'inventory_changed',false,'business_pricing_changed',false,'portal_changed',false,'payment_changed',false,'replayed',false);
 insert into app_private.buyer_account_setup_events(id,owner_tenant_id,account_id,actor_user_id,request_id,audit_id,input,context,review,after_image,result,created_at)
  values(event_id,p_owner,account_id,actor,p_request,audit_id,p_input,current_context,p_review,after_image,result,recorded);
 perform app_private.require_customer_portal_actor();perform app_private.require_bulk_seller(p_owner);
 return app_private.finish_fulfillment_access_request(actor,p_request,'reviewed_buyer_account_setup',payload,result);
exception when lock_not_available then raise exception 'buyer_setup_busy' using errcode='40001';
end $function$
;
CREATE OR REPLACE FUNCTION public.manage_bulk_buyer(p_tenant uuid, p_action text, p_input jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  subject uuid;
  account public.bulk_buyer_accounts;
  requested_tier text;
  requires_organization_pricing boolean;
begin
  perform app_private.require_bulk_seller(p_tenant);
  select app_private.organization_pricing_enabled(tenant.id)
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
    if requires_organization_pricing and not app_private.company_buyer_plan_allowed(p_tenant,requested_tier) then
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
    if requested_tier='internal_cost'and not exists(select 1 from app_private.buyer_company_route(p_tenant,true)r join public.customers c on c.id=(p_input->>'customer_id')::uuid and c.tenant_id=p_tenant and lower(c.email)=r.ordering_email where r.account_name=p_input->>'name')then
      raise exception 'internal_buyer_exact_account_required'using errcode='23514';end if;
    if requested_tier='internal_cost'and p_input->>'id'is not null then
      raise exception 'internal_buyer_reviewed_setup_required'using errcode='23514';end if;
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
      perform app_private.require_bulk_seller(p_tenant);
      if coalesce((p_input->>'active')::boolean,false) then
        raise exception 'customer_access_reviewed_approval_required' using errcode='23514';
      end if;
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
      -- Account authority and variant/batch scope were checked above.
      -- The public configure wrapper delegates here; no caller flag bypasses it.
      if exists(select 1 from app_private.fulfillment_variant_packs pack
        join public.product_variants variant on variant.id=pack.variant_id
        where variant.id=(p_input->>'variant_id')::uuid and variant.tenant_id=p_tenant) then
        raise exception 'fulfillment_reviewed_catalog_confirmation_required' using errcode='23514';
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
$function$
;
CREATE OR REPLACE FUNCTION app_private.registered_pack_tier_price(p_owner uuid, p_variant uuid, p_tier text, p_lock boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare settings app_private.organization_pricing_settings; product public.products; variant public.product_variants;
 pack app_private.fulfillment_variant_packs; event app_private.fulfillment_pack_tier_price_events; terms jsonb;evidence jsonb;plan text;all_terms jsonb;
begin
 if exists(select 1 from app_private.buyer_company_price_heads where owner_tenant_id=p_owner)then
  if p_tier is null then
   all_terms:='{}'::jsonb;
   foreach plan in array array['retail','tier_2','top_tier']loop
    evidence:=app_private.company_buyer_price_evidence(p_owner,p_variant,plan,p_lock);
    if evidence is not null then all_terms:=all_terms||jsonb_build_object(plan,evidence->'terms','price_event_id',evidence->'anchor_id');end if;
   end loop;
   return case when all_terms='{}'::jsonb then null else all_terms end;
  end if;
  evidence:=app_private.company_buyer_price_evidence(p_owner,p_variant,p_tier,p_lock);
  if evidence is null then return null;end if;
  return evidence->'terms'||jsonb_build_object('price_event_id',evidence->'anchor_id','pricing_tier',p_tier);
 end if;
 select * into pack from app_private.fulfillment_variant_packs where variant_id=p_variant;
 if pack.variant_id is null or pack.inventory_only then return null;end if;
 if p_lock then
  select * into settings from app_private.organization_pricing_settings where tenant_id=p_owner for share nowait;
  select * into product from public.products where id=pack.product_id and tenant_id=p_owner for share nowait;
  select * into variant from public.product_variants where id=p_variant and tenant_id=p_owner for share nowait;
 else
  select * into settings from app_private.organization_pricing_settings where tenant_id=p_owner;
  select * into product from public.products where id=pack.product_id and tenant_id=p_owner;
  select * into variant from public.product_variants where id=p_variant and tenant_id=p_owner;
 end if;
 select * into event from app_private.fulfillment_pack_tier_price_events where variant_id=p_variant and owner_tenant_id=p_owner;
 if event.id is null or settings.mode is distinct from 'organization_tier' or product.id is null or variant.id is null or
  product.deleted_at is not null or variant.deleted_at is not null or product.status not in('draft','active') or
  variant.status not in('hidden','active') or variant.product_id<>product.id or variant.sku is distinct from pack.sku or
  event.snapshot->>'product_id' is distinct from product.id::text or
  event.snapshot->>'pricing_approved_by' is distinct from settings.approved_by::text or
  event.snapshot->>'pricing_approval_reference' is distinct from settings.approval_reference or
  (event.snapshot->>'pricing_created_at')::timestamptz is distinct from settings.created_at or
  event.snapshot->>'product_name' is distinct from product.name or event.snapshot->>'variant_name' is distinct from variant.name or
  event.snapshot->>'classification' is distinct from product.classification or
  event.snapshot->'requires_age_gate' is distinct from to_jsonb(product.requires_age_gate) or
  event.snapshot->'compliance_summary' is distinct from coalesce(to_jsonb(product.compliance_summary),'null'::jsonb) or
  event.snapshot->>'base_price_cents' is distinct from variant.price_cents::text or variant.currency<>'USD' then return null;end if;
 if p_tier is null then return jsonb_build_object('price_event_id',event.id,'tier_2',event.terms->'tier_2','tier_3',event.terms->'tier_3');end if;
 if p_tier not in('tier_2','tier_3') then return null;end if;
 terms:=event.terms->p_tier;
 if terms is null or terms='null'::jsonb then return null;end if;
 return terms||jsonb_build_object('price_event_id',event.id,'pricing_tier',p_tier);
exception when lock_not_available then raise exception 'fulfillment_pack_tier_busy' using errcode='40001';
end $function$
;
CREATE OR REPLACE FUNCTION public.read_bulk_buyer_portal(p_portal_slug text DEFAULT NULL::text, p_account uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := app_private.require_customer_portal_actor();
  portal public.bulk_buyer_portals;
  account public.bulk_buyer_accounts;
  request_status text;
  uses_organization_pricing boolean; account_ordering_eligible boolean;
begin
  if actor is null or auth.role() <> 'authenticated' then
    raise exception 'bulk_buyer_authentication_required' using errcode = '42501';
  end if;

  if nullif(pg_catalog.btrim(coalesce(p_portal_slug, '')), '') is null then
    select portal_row.* into portal
    from public.bulk_buyer_portals portal_row
    join public.bulk_buyer_accounts account_row on account_row.tenant_id = portal_row.tenant_id
    join public.bulk_buyer_members member on member.account_id = account_row.id
      and member.user_id = actor and member.active
    where portal_row.enabled and account_row.active
      and (p_account is null or account_row.id = p_account)
      and exists(select 1 from public.tenants tenant where tenant.id = portal_row.tenant_id
        and tenant.status = 'active' and tenant.deleted_at is null)
    order by portal_row.name, portal_row.tenant_id
    limit 1;
    if portal.tenant_id is null and p_account is null then
      select portal_row.* into portal from public.bulk_buyer_portals portal_row
      join public.bulk_buyer_access_requests request on request.tenant_id = portal_row.tenant_id and request.user_id = actor
      join public.tenants tenant on tenant.id = portal_row.tenant_id and tenant.status = 'active' and tenant.deleted_at is null
      where portal_row.enabled order by request.updated_at desc limit 1;
    end if;
  else
    select * into portal
    from public.bulk_buyer_portals
    where slug = pg_catalog.lower(pg_catalog.btrim(p_portal_slug))
      and enabled and exists(select 1 from public.tenants tenant where tenant.id = tenant_id
        and tenant.status = 'active' and tenant.deleted_at is null);
  end if;
  if portal.tenant_id is null then
    return jsonb_build_object('status', 'unavailable');
  end if;

  select account_row.* into account
  from public.bulk_buyer_accounts account_row
  join public.bulk_buyer_members member on member.account_id = account_row.id
    and member.user_id = actor and member.active
  where account_row.tenant_id = portal.tenant_id and account_row.active
    and (p_account is null or account_row.id = p_account)
  order by account_row.name, account_row.id limit 1;
  if account.id is null then
    select status into request_status
    from public.bulk_buyer_access_requests
    where tenant_id = portal.tenant_id and user_id = actor
    order by updated_at desc
    limit 1;
    return jsonb_build_object(
      'status', case when request_status = 'pending' then 'pending' else 'needs_request' end,
      'portal', jsonb_build_object('slug', portal.slug, 'name', portal.name)
    );
  end if;

  account_ordering_eligible := app_private.buyer_commerce_account_visible(account);
  perform app_private.require_internal_buyer_account(account);
  uses_organization_pricing := app_private.organization_pricing_enabled(account.tenant_id);
  if uses_organization_pricing and account.pricing_tier is null then
    raise exception 'bulk_buyer_pricing_required' using errcode = '23514';
  end if;

  return jsonb_build_object(
    'status', 'ready',
    'portal', jsonb_build_object('slug', portal.slug, 'name', portal.name),
    'account', jsonb_build_object(
      'id', account.id, 'name', account.name, 'currency', account.currency,
      'shipping_cents', account.shipping_cents, 'tax_basis_points', account.tax_basis_points
    ),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', other.id, 'name', other.name,
      'portal_slug', other_portal.slug) order by other.name, other.id)
      from public.bulk_buyer_accounts other
      join public.bulk_buyer_members member on member.account_id = other.id and member.user_id = actor and member.active
      join public.bulk_buyer_portals other_portal on other_portal.tenant_id = other.tenant_id and other_portal.enabled
      join public.tenants tenant on tenant.id = other.tenant_id and tenant.status = 'active' and tenant.deleted_at is null
      where other.active), '[]'::jsonb),
    'catalog', coalesce((
      select jsonb_agg(to_jsonb(item)||app_private.customer_product_specification_fields(account.tenant_id,item.variant_id)
       order by item.product_name, item.variant_name, item.batch_id)
      from (
        select catalog.id, catalog.variant_id, catalog.batch_id,
          product.name as product_name, variant.name as variant_name,
          variant.sku,
          case when exists(select 1 from app_private.buyer_company_price_heads where owner_tenant_id=account.tenant_id)
            then (app_private.company_buyer_item_tax(account.tenant_id,product.id,0,account.tax_basis_points,false)->>'basis_points')::integer else null end as tax_basis_points,
          case when pack_required then (pack_terms->>'unit_price_cents')::integer else catalog.unit_price_cents end as unit_price_cents,
          case when pack_required then (pack_terms->>'minimum_quantity')::integer else catalog.minimum_quantity end as minimum_quantity,
          case when pack_required then (pack_terms->>'quantity_increment')::integer else catalog.quantity_increment end as quantity_increment,
          case when pack_required then (pack_terms->>'maximum_quantity')::integer else catalog.maximum_quantity end as maximum_quantity,
          case when uses_organization_pricing then '[]'::jsonb else catalog.price_tiers end as price_tiers,
          case when uses_organization_pricing and not pack_required then
            case account.pricing_tier when 'tier_2' then tier_price.tier_2_individual_cents else tier_price.tier_3_individual_cents end
            else null end as individual_cents,
          case when uses_organization_pricing and not pack_required then
            case account.pricing_tier when 'tier_2' then tier_price.tier_2_kit_cents else tier_price.tier_3_kit_cents end
            else null end as kit_cents,
          least(batch.quantity_available, coalesce(balance.quantity_on_hand,0)) as quantity_available,
          (select image.url from public.product_images image
           where image.product_id = product.id and image.tenant_id = portal.tenant_id
             and image.status = 'active' and image.deleted_at is null
           order by image.is_primary desc, image.sort_order, image.id limit 1) as image_url
        from public.bulk_buyer_catalog catalog
        join public.product_variants variant on variant.id = catalog.variant_id
          and variant.tenant_id = catalog.tenant_id and variant.status = 'active'
          and variant.deleted_at is null
        join public.products product on product.id = variant.product_id
          and product.tenant_id = catalog.tenant_id and product.status = 'active'
          and product.public_visible and product.deleted_at is null
        join public.batches batch on batch.id = catalog.batch_id
          and batch.tenant_id = catalog.tenant_id and batch.variant_id = variant.id
          and batch.status = 'available' and batch.deleted_at is null
          and (batch.expires_at is null or batch.expires_at > current_date)
        left join public.fulfillment_stock_balances balance on balance.batch_id = batch.id
          and balance.stock_owner_tenant_id = account.tenant_id and balance.location_id = account.fulfillment_location_id
        left join public.pos_organization_tier_prices tier_price on tier_price.tenant_id = account.tenant_id and tier_price.sku = variant.sku
        cross join lateral (select exists(select 1 from app_private.fulfillment_variant_packs p where p.variant_id=variant.id)
           and (uses_organization_pricing or exists(select 1 from app_private.fulfillment_pack_tier_price_events e where e.variant_id=variant.id)) as pack_required) pack_mode
        cross join lateral (select case when pack_required then app_private.registered_pack_tier_price(account.tenant_id,variant.id,account.pricing_tier,false) else null end as pack_terms) resolved_pack
        where catalog.account_id = account.id and catalog.tenant_id = portal.tenant_id and catalog.active and account_ordering_eligible
          and case when account_ordering_eligible and catalog.account_id=account.id and catalog.tenant_id=portal.tenant_id and catalog.active
            then app_private.buyer_catalog_repack_lot_visible(catalog.batch_id) else false end
          and ((not pack_required and account.pricing_tier not in('retail','top_tier','internal_cost') and (not uses_organization_pricing or tier_price.sku is not null)) or
           (pack_required and uses_organization_pricing and pack_terms is not null
            and catalog.pack_price_event_id=(pack_terms->>'price_event_id')::uuid and catalog.price_tiers='[]'::jsonb
            and (catalog.unit_price_cents,catalog.minimum_quantity,catalog.quantity_increment,catalog.maximum_quantity)=
             ((pack_terms->>'unit_price_cents')::integer,(pack_terms->>'minimum_quantity')::integer,
              (pack_terms->>'quantity_increment')::integer,(pack_terms->>'maximum_quantity')::integer)))
      ) item
    ), '[]'::jsonb),
    'orders', coalesce((
      select jsonb_agg(to_jsonb(item) order by item.created_at desc)
      from (
        select orders.id, orders.order_number, orders.status, orders.payment_status,
          orders.subtotal_cents, orders.shipping_cents, orders.tax_cents,
          orders.total_cents, orders.created_at,
  (select bo.request_id from app_private.supplier_backorders bo where bo.order_id=orders.id) as backorder_request_id,
  exists(select 1 from app_private.supplier_backorders bo where bo.order_id=orders.id and not exists(select 1 from app_private.supplier_backorder_allocations a where a.order_id=orders.id)) as backordered
        from public.bulk_buyer_orders link
        join public.orders orders on orders.id = link.order_id and orders.tenant_id = link.tenant_id
        where link.account_id = account.id and link.tenant_id = portal.tenant_id
          and link.requested_by = actor and orders.deleted_at is null
        order by orders.created_at desc
        limit 50
      ) item
    ), '[]'::jsonb)
  );
end
$function$
;
CREATE OR REPLACE FUNCTION public.submit_bulk_buyer_order(p_request uuid, p_account uuid, p_lines jsonb, p_expected_total integer, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid := app_private.require_customer_portal_actor();
  account public.bulk_buyer_accounts;
  portal public.bulk_buyer_portals;
  entry jsonb;
  line jsonb;
  catalog_row record;
  batch_row public.batches;
  balance_row public.fulfillment_stock_balances;
  existing_order record;
  order_id uuid := gen_random_uuid();
  item_id uuid;
  order_number text := 'WEB-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(gen_random_uuid()::text, '-', ''), 1, 12));
  line_quantity integer;
  line_price integer;
  line_total integer;
  subtotal integer := 0;
  tax integer;category_tax bigint:=0;line_tax jsonb;
  shipping integer;
  total integer;
  order_lines jsonb := '[]'::jsonb;
  line_count integer;
  source_location public.fulfillment_locations;
  source_relationship uuid;
  linked_order_id uuid := gen_random_uuid();
  uses_organization_pricing boolean;
  tier_price public.pos_organization_tier_prices;
  kit_price integer;
  pack_terms jsonb;
  pack_required boolean;
  note text := nullif(pg_catalog.btrim(coalesce(p_notes, '')), '');
begin
  if actor is null or auth.role() <> 'authenticated' then
    raise exception 'bulk_buyer_authentication_required' using errcode = '42501';
  end if;
  if p_request is null or p_account is null or p_expected_total is null or jsonb_typeof(p_lines) is distinct from 'array'
    or jsonb_array_length(p_lines) = 0 or jsonb_array_length(p_lines) > 50
    or (note is not null and pg_catalog.char_length(note) > 500) then
    raise exception 'bulk_buyer_order_invalid' using errcode = '22023';
  end if;

  select account_row.* into account
  from public.bulk_buyer_accounts account_row
  join public.bulk_buyer_members member on member.account_id = account_row.id
    and member.user_id = actor and member.active
  join public.bulk_buyer_portals portal_row on portal_row.tenant_id = account_row.tenant_id
    and portal_row.enabled
  where account_row.id = p_account and account_row.active
    and exists(select 1 from public.tenants tenant where tenant.id = account_row.tenant_id
      and tenant.status = 'active' and tenant.deleted_at is null)
  for update of account_row;
  if account.id is null then
    raise exception 'bulk_buyer_access_pending' using errcode = '42501';
  end if;
  -- Recheck access after the blocking account lock, including historical replay.
  perform app_private.require_buyer_account_access(account);
  if account.currency <> 'USD' then raise exception 'bulk_buyer_currency_unavailable' using errcode = '23514'; end if;
  perform app_private.require_internal_buyer_account(account);
  uses_organization_pricing := app_private.organization_pricing_enabled(account.tenant_id);
  if uses_organization_pricing and account.pricing_tier is null then raise exception 'bulk_buyer_pricing_required' using errcode = '23514'; end if;
  select * into portal from public.bulk_buyer_portals where tenant_id = account.tenant_id and enabled;

  perform app_private.guard_customer_order_intent(account.id,p_request,actor,p_lines,p_expected_total,note);
  select orders.id, orders.order_number, orders.total_cents, orders.payment_status, link.requested_by, link.request_payload
    into existing_order
  from public.bulk_buyer_orders link
  join public.orders orders on orders.id = link.order_id and orders.tenant_id = link.tenant_id
  where link.account_id = account.id and link.request_id = p_request;
  if existing_order.id is not null then
    if existing_order.requested_by <> actor or existing_order.request_payload->'input_lines' is distinct from p_lines
      or existing_order.request_payload->>'notes' is distinct from note
      or (existing_order.request_payload->>'expected_total')::integer is distinct from p_expected_total then
      raise exception 'bulk_buyer_request_conflict' using errcode = '23505';
    end if;
    return jsonb_build_object(
      'status', 'submitted', 'order_id', existing_order.id,
      'order_number', existing_order.order_number, 'total_cents', existing_order.total_cents,
      'payment_status', existing_order.payment_status, 'replayed', true
    );
  end if;

  -- Existing-order replay above remains historical and creates no new allocation.
  perform app_private.require_buyer_commerce_account(account);
  select * into source_location from public.fulfillment_locations where id = account.fulfillment_location_id and status = 'active' for share;
  if source_location.id is null then raise exception 'bulk_buyer_source_required' using errcode = '23514'; end if;
  perform app_private.validate_fulfillment_stock_location(account.tenant_id, source_location.provider_id, source_location.id);
  if source_location.provider_id is not null then
    select relation.id into source_relationship from public.fulfillment_client_relationships relation
    where relation.provider_id = source_location.provider_id and relation.client_tenant_id = account.tenant_id and relation.status = 'active';
    perform app_private.require_active_fulfillment_relationship(source_relationship, source_location.provider_id, account.tenant_id, 'fulfillment');
  end if;

  select count(*) into line_count
  from jsonb_array_elements(p_lines) item
  where item ->> 'variant_id' is not null and item ->> 'batch_id' is not null;
  if line_count <> jsonb_array_length(p_lines) then
    raise exception 'bulk_buyer_order_invalid' using errcode = '22023';
  end if;
  if exists(
    select 1 from jsonb_array_elements(p_lines) item
    group by item ->> 'variant_id'
    having count(*) > 1
  ) then
    raise exception 'bulk_buyer_duplicate_line' using errcode = '22023';
  end if;

  for entry in select value from jsonb_array_elements(p_lines) order by value->>'batch_id', value->>'variant_id'
  loop
    if jsonb_typeof(entry) is distinct from 'object' or (entry ->> 'variant_id') !~ '^[0-9a-fA-F-]{36}$'
      or (entry ->> 'batch_id') !~ '^[0-9a-fA-F-]{36}$'
      or (entry ->> 'quantity') is null or (entry ->> 'quantity') !~ '^[0-9]{1,6}$' then
      raise exception 'bulk_buyer_order_invalid' using errcode = '22023';
    end if;
    line_quantity := (entry ->> 'quantity')::integer;
    select catalog.*, product.name as product_name, variant.name as variant_name,
      variant.sku, variant.product_id
      into catalog_row
    from public.bulk_buyer_catalog catalog
    join public.product_variants variant on variant.id = catalog.variant_id
      and variant.tenant_id = catalog.tenant_id and variant.status = 'active'
      and variant.deleted_at is null
    join public.products product on product.id = variant.product_id
      and product.tenant_id = catalog.tenant_id and product.status = 'active'
      and product.public_visible and product.deleted_at is null
    where catalog.account_id = account.id and catalog.tenant_id = account.tenant_id
      and catalog.variant_id = (entry ->> 'variant_id')::uuid
      and catalog.batch_id = (entry ->> 'batch_id')::uuid and catalog.active
    for update of catalog;
    select * into batch_row from public.batches
    where id = (entry ->> 'batch_id')::uuid and tenant_id = account.tenant_id
      and variant_id = (entry ->> 'variant_id')::uuid and status = 'available'
      and deleted_at is null and (expires_at is null or expires_at > current_date) for update;
    if catalog_row.id is null or batch_row.id is null
      or line_quantity < catalog_row.minimum_quantity
      or line_quantity > catalog_row.maximum_quantity
      or mod(line_quantity - catalog_row.minimum_quantity, catalog_row.quantity_increment) <> 0
      or line_quantity > batch_row.quantity_available then
      raise exception 'bulk_buyer_stock_or_quantity_invalid' using errcode = '23514';
    end if;
    select coalesce((
      select (tier ->> 'unit_price_cents')::integer
      from pg_catalog.jsonb_array_elements(catalog_row.price_tiers) tier
      where (tier ->> 'minimum_quantity')::integer <= line_quantity
      order by (tier ->> 'minimum_quantity')::integer desc
      limit 1
    ), catalog_row.unit_price_cents) into line_price;
    kit_price := null;pack_terms:=null;
    pack_required:=exists(select 1 from app_private.fulfillment_variant_packs where variant_id=catalog_row.variant_id) and
     (uses_organization_pricing or exists(select 1 from app_private.fulfillment_pack_tier_price_events where variant_id=catalog_row.variant_id));
    if pack_required then
      pack_terms:=app_private.registered_pack_tier_price(account.tenant_id,catalog_row.variant_id,account.pricing_tier,true);
      if not uses_organization_pricing or account.pricing_tier is null or pack_terms is null or
       catalog_row.pack_price_event_id is distinct from (pack_terms->>'price_event_id')::uuid or catalog_row.price_tiers<>'[]'::jsonb or
       (catalog_row.unit_price_cents,catalog_row.minimum_quantity,catalog_row.quantity_increment,catalog_row.maximum_quantity) is distinct from
        ((pack_terms->>'unit_price_cents')::integer,(pack_terms->>'minimum_quantity')::integer,
         (pack_terms->>'quantity_increment')::integer,(pack_terms->>'maximum_quantity')::integer) then
        raise exception 'bulk_buyer_pricing_required' using errcode='23514';end if;
      line_price:=(pack_terms->>'unit_price_cents')::integer;
    elsif uses_organization_pricing then
      if account.pricing_tier in('retail','top_tier','internal_cost')then
       raise exception 'company_buyer_registered_pack_required'using errcode='23514';end if;
      select * into tier_price from public.pos_organization_tier_prices where tenant_id = account.tenant_id and sku = catalog_row.sku for share;
      if tier_price.sku is null then raise exception 'bulk_buyer_pricing_required' using errcode = '23514'; end if;
      line_price := case account.pricing_tier when 'tier_2' then tier_price.tier_2_individual_cents else tier_price.tier_3_individual_cents end;
      kit_price := case account.pricing_tier when 'tier_2' then tier_price.tier_2_kit_cents else tier_price.tier_3_kit_cents end;
    end if;
    if line_price::bigint * line_quantity > 2000000000 then
      raise exception 'bulk_buyer_order_invalid' using errcode = '22023';
    end if;
    line_total := case when kit_price is not null then app_private.pos_tier_line_total(line_price, kit_price, line_quantity) else line_price * line_quantity end;
    if line_total < 0 or subtotal::bigint + line_total > 2000000000 then
      raise exception 'bulk_buyer_order_invalid' using errcode = '22023';
    end if;
    subtotal := subtotal + line_total;
    if exists(select 1 from app_private.buyer_company_price_heads where owner_tenant_id=account.tenant_id)then
     line_tax:=app_private.company_buyer_item_tax(account.tenant_id,catalog_row.product_id,line_total,account.tax_basis_points,true);
     category_tax:=category_tax+(line_tax->>'tax_cents')::bigint;
    else line_tax:=null;end if;
    order_lines := order_lines || jsonb_build_array(jsonb_build_object(
      'variant_id', catalog_row.variant_id, 'batch_id', catalog_row.batch_id,
      'product_id', catalog_row.product_id, 'product_name', catalog_row.product_name,
      'variant_name', catalog_row.variant_name, 'sku', catalog_row.sku,
      'quantity', line_quantity, 'unit_price_cents', line_price, 'total_cents', line_total
    )||(case when pack_terms is not null then jsonb_build_object('pricing_basis','registered_pack_tier',
     'pack_price_event_id',pack_terms->>'price_event_id','pricing_tier',account.pricing_tier,'company_price_evidence',app_private.company_buyer_price_evidence(account.tenant_id,catalog_row.variant_id,account.pricing_tier,true),'company_tax_evidence',line_tax) else '{}'::jsonb end)||
      app_private.customer_product_specification_fields(account.tenant_id,catalog_row.variant_id));
  end loop;

  shipping := account.shipping_cents;
  tax := case when exists(select 1 from app_private.buyer_company_price_heads where owner_tenant_id=account.tenant_id)then category_tax::integer else ((subtotal::bigint * account.tax_basis_points + 5000) / 10000)::integer end;
  if subtotal::bigint + tax + shipping > 2000000000 then raise exception 'bulk_buyer_order_invalid' using errcode = '22023'; end if;
  total := subtotal + tax + shipping;
  if total <> p_expected_total then raise exception 'bulk_buyer_price_changed' using errcode = '40001'; end if;
  insert into public.orders(
    id, tenant_id, customer_id, order_number, email, status, payment_status,
    currency, subtotal_cents, discount_cents, taxable_amount_cents,
    tax_cents, shipping_cents, total_cents, sales_tax_rate_millionths,
    shipping_address, notes
  )
  select order_id, account.tenant_id, account.customer_id, order_number,
    lower(auth_user.email), 'awaiting_payment', 'pending', account.currency,
    subtotal, 0, subtotal, tax, shipping, total, account.tax_basis_points * 100,
    jsonb_build_object(
      'name', coalesce(address.name, account.name), 'line1', address.line1,
      'line2', address.line2, 'city', address.city, 'region', address.region,
      'postal_code', address.postal_code, 'country', address.country
    ), note
  from auth.users auth_user
  join public.customer_addresses address on address.id = account.address_id
    and address.customer_id = account.customer_id and address.tenant_id = account.tenant_id
    and address.deleted_at is null
  join public.customers customer on customer.id = account.customer_id and customer.tenant_id = account.tenant_id
    and customer.status = 'active' and customer.deleted_at is null
  where auth_user.id = actor;
  if not found then raise exception 'bulk_buyer_address_unavailable' using errcode = '23514'; end if;

  insert into public.bulk_buyer_orders(order_id, tenant_id, account_id, requested_by, request_id, request_payload)
  values(order_id, account.tenant_id, account.id, actor, p_request,
    jsonb_build_object('lines', order_lines, 'input_lines', p_lines, 'notes', note, 'portal', portal.slug, 'expected_total', p_expected_total));

  for line in select value from jsonb_array_elements(order_lines)
  loop
    select * into batch_row from public.batches
    where id = (line ->> 'batch_id')::uuid and tenant_id = account.tenant_id for update;
    if batch_row.id is null or batch_row.quantity_available < (line ->> 'quantity')::integer then
      raise exception 'bulk_buyer_stock_changed' using errcode = '40001';
    end if;
    select balance.* into balance_row
    from public.fulfillment_stock_balances balance
    join public.fulfillment_locations location on location.id = balance.location_id
      and location.id = source_location.id and location.status = 'active'
    where balance.stock_owner_tenant_id = account.tenant_id
      and balance.batch_id = batch_row.id and balance.custodian_provider_id is not distinct from source_location.provider_id
      and balance.quantity_on_hand >= (line ->> 'quantity')::integer
    order by balance.quantity_on_hand desc, balance.id
    limit 1 for update of balance;
    if balance_row.id is null then
      raise exception 'bulk_buyer_stock_unavailable' using errcode = '23514';
    end if;
    update public.batches
    set quantity_available = quantity_available - (line ->> 'quantity')::integer, updated_at = now()
    where id = batch_row.id and quantity_available >= (line ->> 'quantity')::integer;
    if not found then raise exception 'bulk_buyer_stock_changed' using errcode = '40001'; end if;
    perform app_private.apply_fulfillment_stock_delta(
      account.tenant_id, balance_row.custodian_provider_id, balance_row.location_id,
      batch_row.id, -((line ->> 'quantity')::integer), 'bulk_order_reserve',
      'bulk_buyer_order', order_id, p_request, actor
    );
    item_id := gen_random_uuid();
    insert into public.order_items(
      id, tenant_id, order_id, product_id, variant_id, batch_id,
      product_name, sku, quantity, unit_price_cents, total_cents
    ) values(
      item_id, account.tenant_id, order_id, (line ->> 'product_id')::uuid,
      (line ->> 'variant_id')::uuid, batch_row.id, line ->> 'product_name',
      line ->> 'sku', (line ->> 'quantity')::integer,
      (line ->> 'unit_price_cents')::integer, (line ->> 'total_cents')::integer
    );
    insert into public.order_inventory_reservations(
      tenant_id, order_id, order_item_id, batch_id, quantity, status, expires_at
    ) values(account.tenant_id, order_id, item_id, batch_row.id,
      (line ->> 'quantity')::integer, 'allocated', 'infinity');
  end loop;
  insert into public.fulfillment_linked_orders(id,client_tenant_id,provider_id,relationship_id,retail_order_id,
    stock_source_location_id,fulfillment_method,workflow,status,hold_code,created_by)
  values(linked_order_id,account.tenant_id,source_location.provider_id,source_relationship,order_id,source_location.id,
    'shipment',case when source_location.provider_id is null then 'local' else 'client_warehouse' end,'review_required','payment_review',actor);
  insert into public.fulfillment_order_obligations(linked_order_id,obligation_kind,source_order_id,amount_cents,status)
  values(linked_order_id,'retail_revenue',order_id,total,'pending'),(linked_order_id,'fulfillment_fee',null,null,'unpriced');
  insert into public.fulfillment_linked_order_events(linked_order_id,event_type,to_status,to_version,actor_user_id,request_id,evidence)
  values(linked_order_id,'linked','review_required',1,actor,p_request,'{"source":"customer_portal","hold_code":"payment_review"}');
  insert into public.order_status_events(tenant_id, order_id, status, note, actor_user_id, actor_label)
  values(account.tenant_id, order_id, 'awaiting_payment', 'Customer order submitted through the approved buyer portal.', actor, 'Buyer portal');
  insert into public.bulk_buyer_audit(tenant_id, actor_id, action, subject_id)
  values(account.tenant_id, actor, 'order_submitted', order_id);
  perform app_private.record_customer_order_confirmation(order_id,actor,p_request);
  return jsonb_build_object(
    'status', 'submitted', 'order_id', order_id, 'order_number', order_number,
    'total_cents', total, 'payment_status', 'pending', 'replayed', false
  );
end
$function$
;
CREATE OR REPLACE FUNCTION app_private.require_buyer_commerce_account(p_expected bulk_buyer_accounts)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 perform app_private.require_internal_buyer_account(account_row);
 perform app_private.require_customer_portal_actor();
exception when lock_not_available then raise exception 'bulk_buyer_eligibility_busy' using errcode='40001';
end $function$
;
commit;
