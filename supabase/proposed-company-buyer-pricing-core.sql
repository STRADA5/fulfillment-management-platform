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
