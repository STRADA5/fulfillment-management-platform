-- LOCAL PREPARATION ONLY: applying this feature to a hosted project requires
-- its own scoped approval, current backup and compatibility/ACL review.
-- New draft products only. No stock, publication, pricing approval or grants
-- are inferred from existing product names, SKUs, memberships or quantities.
begin;

create table app_private.fulfillment_product_families (
  product_id uuid primary key references public.products(id) on delete restrict,
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  family_code text not null check (family_code ~ '^[A-Z0-9][A-Z0-9._-]{0,31}$'),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (tenant_id, family_code)
);
create table app_private.fulfillment_variant_packs (
  variant_id uuid primary key references public.product_variants(id) on delete restrict,
  product_id uuid not null references app_private.fulfillment_product_families(product_id) on delete restrict,
  units_per_pack integer not null check (units_per_pack in (1,6,10,12)),
  sku text not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (product_id, units_per_pack)
);
create table app_private.fulfillment_product_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  product_id uuid not null references app_private.fulfillment_product_families(product_id) on delete restrict,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  request_id uuid not null,
  action text not null check (action = 'draft_product_created'),
  details jsonb not null,
  created_at timestamptz not null default now(),
  unique (actor_user_id, request_id)
);
alter table app_private.fulfillment_product_families enable row level security;
alter table app_private.fulfillment_variant_packs enable row level security;
alter table app_private.fulfillment_product_events enable row level security;
revoke all on app_private.fulfillment_product_families, app_private.fulfillment_variant_packs,
  app_private.fulfillment_product_events from public,anon,authenticated,service_role;
create trigger protect_fulfillment_product_families before update or delete
  on app_private.fulfillment_product_families for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger protect_fulfillment_variant_packs before update or delete
  on app_private.fulfillment_variant_packs for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger protect_fulfillment_product_events before update or delete
  on app_private.fulfillment_product_events for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.guard_fulfillment_pack_identity()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name = 'product_variants' then
    if exists(select 1 from app_private.fulfillment_variant_packs where variant_id=old.id) then
      if tg_op='DELETE' then raise exception 'fulfillment_pack_identity_immutable' using errcode='42501'; end if;
      if (new.id,new.tenant_id,new.product_id,new.sku) is distinct from (old.id,old.tenant_id,old.product_id,old.sku) then
        raise exception 'fulfillment_pack_identity_immutable' using errcode='42501';
      end if;
    end if;
  elsif exists(select 1 from app_private.fulfillment_product_families where product_id=old.id) then
    if tg_op='DELETE' then raise exception 'fulfillment_pack_identity_immutable' using errcode='42501'; end if;
    if (new.id,new.tenant_id) is distinct from (old.id,old.tenant_id) then
      raise exception 'fulfillment_pack_identity_immutable' using errcode='42501';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function app_private.guard_fulfillment_pack_identity() from public,anon,authenticated,service_role;
create trigger guard_fulfillment_variant_pack_identity before update or delete on public.product_variants
  for each row execute function app_private.guard_fulfillment_pack_identity();
create trigger guard_fulfillment_product_pack_identity before update or delete on public.products
  for each row execute function app_private.guard_fulfillment_pack_identity();

create function app_private.require_fulfillment_catalog_writer(p_tenant uuid)
returns uuid language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();
begin
  perform app_private.require_bulk_seller(p_tenant);
  if not app_private.has_fulfillment_client_capability(actor,p_tenant,'client.catalog.manage') then
    raise exception 'fulfillment_client_catalog_required' using errcode='42501';
  end if;
  return actor;
end $$;
revoke all on function app_private.require_fulfillment_catalog_writer(uuid) from public,anon,authenticated,service_role;

create function public.create_fulfillment_product_draft(p_tenant uuid,p_data jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=app_private.require_fulfillment_catalog_writer(p_tenant);
  family text; product_name text; product_slug text; classification text;
  item jsonb; pack_size integer; price integer; seen integer[]:='{}';
  product_id uuid; variant_id uuid; sku_value text; label_value text;
  variants jsonb:='[]'; payload jsonb; previous jsonb; result jsonb;
begin
  if p_data is null or jsonb_typeof(p_data)<>'object' or
    not (p_data ?& array['name','slug','family_code','classification','requires_age_gate','packs']) or
    p_data-array['name','slug','family_code','classification','requires_age_gate','compliance_summary','packs'] <> '{}'::jsonb then
    raise exception 'fulfillment_product_input_invalid' using errcode='22023';
  end if;
  product_name:=btrim(p_data->>'name'); product_slug:=p_data->>'slug';
  family:=upper(btrim(p_data->>'family_code')); classification:=p_data->>'classification';
  if jsonb_typeof(p_data->'name')<>'string' or char_length(product_name) not between 2 and 120 or product_name ~ '[[:cntrl:]]' or
    jsonb_typeof(p_data->'slug')<>'string' or char_length(product_slug) not between 1 and 80 or product_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or
    jsonb_typeof(p_data->'family_code')<>'string' or family !~ '^[A-Z0-9][A-Z0-9._-]{0,31}$' or
    jsonb_typeof(p_data->'classification')<>'string' or classification not in ('research_only','cosmetic','supplement','prescription','compounded','other_regulated') or
    jsonb_typeof(p_data->'requires_age_gate')<>'boolean' or
    (p_data ? 'compliance_summary' and (jsonb_typeof(p_data->'compliance_summary')<>'string' or char_length(p_data->>'compliance_summary')>2000)) or
    jsonb_typeof(p_data->'packs')<>'array' then
    raise exception 'fulfillment_product_input_invalid' using errcode='22023';
  end if;
  if jsonb_array_length(p_data->'packs') not between 1 and 4 then
    raise exception 'fulfillment_product_input_invalid' using errcode='22023';
  end if;
  -- Validate the whole request before writing any product or SKU.
  for item in select value from jsonb_array_elements(p_data->'packs') loop
    if jsonb_typeof(item)<>'object' or not (item ?& array['units_per_pack','price_cents']) or
      item-array['units_per_pack','price_cents']<>'{}'::jsonb or
      jsonb_typeof(item->'units_per_pack')<>'number' or (item->>'units_per_pack') !~ '^(1|6|10|12)$' or
      jsonb_typeof(item->'price_cents')<>'number' or (item->>'price_cents') !~ '^(0|[1-9][0-9]{0,9})$' then
      raise exception 'fulfillment_product_input_invalid' using errcode='22023';
    end if;
    if (item->>'price_cents')::numeric>2147483647 then
      raise exception 'fulfillment_product_input_invalid' using errcode='22023';
    end if;
    pack_size:=(item->>'units_per_pack')::integer;
    if pack_size=any(seen) then raise exception 'fulfillment_product_input_invalid' using errcode='22023'; end if;
    seen:=array_append(seen,pack_size);
  end loop;
  payload:=jsonb_build_object('tenant_id',p_tenant,'data',p_data);
  previous:=app_private.begin_fulfillment_access_request(actor,p_request,'create_product_draft',payload);
  if previous is not null then return previous||jsonb_build_object('replayed',true); end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tenant::text||':product-family:'||family,0));
  if exists(select 1 from app_private.fulfillment_product_families where tenant_id=p_tenant and family_code=family) then
    raise exception 'fulfillment_product_family_exists' using errcode='23505';
  end if;
  insert into public.products(tenant_id,name,slug,classification,status,public_visible,requires_age_gate,compliance_summary)
    values(p_tenant,product_name,product_slug,classification,'draft',false,(p_data->>'requires_age_gate')::boolean,p_data->>'compliance_summary')
    returning id into product_id;
  insert into app_private.fulfillment_product_families(product_id,tenant_id,family_code,created_by)
    values(product_id,p_tenant,family,actor);
  for item in select value from jsonb_array_elements(p_data->'packs') order by (value->>'units_per_pack')::integer loop
    pack_size:=(item->>'units_per_pack')::integer; price:=(item->>'price_cents')::integer;
    sku_value:=family||case when pack_size=1 then '-S1' else '-K'||pack_size::text end;
    label_value:=case when pack_size=1 then 'Single' else 'Kit of '||pack_size::text end;
    insert into public.product_variants(tenant_id,product_id,sku,name,price_cents,currency,status,public_visible)
      values(p_tenant,product_id,sku_value,label_value,price,'USD','hidden',false) returning id into variant_id;
    insert into app_private.fulfillment_variant_packs(variant_id,product_id,units_per_pack,sku,created_by)
      values(variant_id,product_id,pack_size,sku_value,actor);
    variants:=variants||jsonb_build_array(jsonb_build_object('variant_id',variant_id,'sku',sku_value,
      'units_per_pack',pack_size,'name',label_value,'price_cents',price,'currency','USD','status','hidden'));
  end loop;
  result:=jsonb_build_object('product_id',product_id,'family_code',family,'status','draft','variants',variants,'replayed',false);
  insert into app_private.fulfillment_product_events(tenant_id,product_id,actor_user_id,request_id,action,details)
    values(p_tenant,product_id,actor,p_request,'draft_product_created',jsonb_build_object('input',p_data,'result',result));
  return app_private.finish_fulfillment_access_request(actor,p_request,'create_product_draft',payload,result);
end $$;
revoke all on function public.create_fulfillment_product_draft(uuid,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.create_fulfillment_product_draft(uuid,jsonb,uuid) to authenticated;

create function public.read_fulfillment_product_setup(p_tenant uuid,p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_catalog_writer(p_tenant); products jsonb; total integer;
begin
  if p_page is null or p_page not between 1 and 1000000 then
    raise exception 'fulfillment_product_page_invalid' using errcode='22023';
  end if;
  select count(*)::integer into total from app_private.fulfillment_product_families f
    join public.products p on p.id=f.product_id where f.tenant_id=p_tenant and p.deleted_at is null;
  select coalesce(jsonb_agg(row.data order by row.created_at desc,row.id),'[]') into products from (
    select p.id,p.created_at,jsonb_build_object('product_id',p.id,'name',p.name,'slug',p.slug,
      'classification',p.classification,'status',p.status,'family_code',f.family_code,
      'requires_age_gate',p.requires_age_gate,'compliance_summary',p.compliance_summary,
      'variants',(select coalesce(jsonb_agg(jsonb_build_object('variant_id',v.id,'sku',vp.sku,
        'units_per_pack',vp.units_per_pack,'name',v.name,'price_cents',v.price_cents,'currency',v.currency,
        'status',v.status) order by vp.units_per_pack),'[]')
        from app_private.fulfillment_variant_packs vp join public.product_variants v on v.id=vp.variant_id
        where vp.product_id=p.id and v.deleted_at is null)) as data
    from app_private.fulfillment_product_families f join public.products p on p.id=f.product_id
    where f.tenant_id=p_tenant and p.deleted_at is null order by p.created_at desc,p.id limit 50 offset (p_page-1)*50
  ) row;
  return jsonb_build_object('products',products,'total',total,'page',p_page,'page_size',50,
    'unclassified_product_count',(select count(*) from public.products p where p.tenant_id=p_tenant and p.deleted_at is null
      and not exists(select 1 from app_private.fulfillment_product_families f where f.product_id=p.id)));
end $$;
revoke all on function public.read_fulfillment_product_setup(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_product_setup(uuid,integer) to authenticated;
commit;
