-- Local candidate: grouping and reviewed tax treatment only. No rate assumptions,
-- stock conversion, catalog publication, historical order edits or access grants.
begin;
-- Accepted standalone client ownership already carries catalog capability.
-- Do not require or create a separate legacy Suite tenant membership as well.
-- Preserve the actual actor and active tenant/entitlement/capability checks.
do $standalone_catalog$
declare definition text;old_text text:='  perform app_private.require_bulk_seller(p_tenant);';new_text text;begin
 definition:=pg_get_functiondef('app_private.require_fulfillment_catalog_writer(uuid)'::regprocedure);
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 or position('app_private.has_fulfillment_client_capability' in definition)=0
 or position('app_private.require_fulfillment_actor()' in definition)=0 then raise exception 'standalone_catalog_authority_source_drift';end if;
 new_text:=$authority$  if auth.role()<>'authenticated' then raise exception 'fulfillment_client_catalog_required' using errcode='42501';end if;
  if not exists(select 1 from public.fulfillment_client_members m where m.client_tenant_id=p_tenant and m.user_id=actor and m.status='active'
   and 'client.catalog.manage'=any(app_private.fulfillment_role_capabilities(m.role)))
  and not exists(select 1 from public.tenant_members m where m.tenant_id=p_tenant and m.user_id=actor and m.status='active' and m.access_origin='tenant' and m.role in ('owner','admin')) then
    raise exception 'fulfillment_client_catalog_required' using errcode='42501';
  end if;$authority$;
 execute replace(definition,old_text,new_text);
end $standalone_catalog$;
create function app_private.valid_inventory_category(p_value text) returns boolean
language sql immutable set search_path='' as $$select coalesce(p_value in ('peptides','medical-supplies','cosmetics','vitamins-supplements'),false)$$;
revoke all on function app_private.valid_inventory_category(text) from public,anon,authenticated,service_role;

create table app_private.fulfillment_item_settings_events (
 id uuid primary key default gen_random_uuid(),
 tenant_id uuid not null references public.tenants(id) on delete restrict,
 product_id uuid not null,
 version integer not null check(version between 1 and 2147483646),
 actor_id uuid not null references auth.users(id) on delete restrict,
 request_id uuid not null, input jsonb not null, result jsonb not null,
 created_at timestamptz not null default clock_timestamp(),
 foreign key(product_id,tenant_id) references public.products(id,tenant_id) on delete restrict,
 unique(product_id,version),unique(actor_id,request_id)
);
alter table app_private.fulfillment_item_settings_events enable row level security;
revoke all on app_private.fulfillment_item_settings_events from public,anon,authenticated,service_role;
create trigger immutable_item_settings_event before update or delete on app_private.fulfillment_item_settings_events
for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.inventory_item_settings(p_tenant uuid,p_product uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('tenant_id',p.tenant_id,'product_id',p.id,'category_id',p.category_id,
  'category',case when app_private.valid_inventory_category(c.slug) then c.slug end,
  'version',coalesce(e.version,0),
  'tax_treatment',case when e.result->>'category_id'=p.category_id::text then e.result->>'tax_treatment' else 'review' end,
  'exemption_reference',case when e.result->>'category_id'=p.category_id::text then e.result->'exemption_reference' else 'null'::jsonb end)
 from public.products p left join public.product_categories c on c.id=p.category_id and c.tenant_id=p.tenant_id
 left join lateral(select version,result from app_private.fulfillment_item_settings_events where tenant_id=p.tenant_id and product_id=p.id order by version desc limit 1)e on true
 where p.id=p_product and p.tenant_id=p_tenant and p.deleted_at is null
$$;
revoke all on function app_private.inventory_item_settings(uuid,uuid) from public,anon,authenticated,service_role;

create function app_private.lock_inventory_catalog_writer(p_tenant uuid,p_actor uuid) returns void
language plpgsql set search_path='' as $$begin
 perform 1 from auth.users where id=p_actor for share;
 perform 1 from public.tenants where id=p_tenant for share;
 perform 1 from public.tenant_members where tenant_id=p_tenant and user_id=p_actor for share;
 perform 1 from public.fulfillment_client_entitlements where client_tenant_id=p_tenant for share;
 perform 1 from public.fulfillment_client_members where client_tenant_id=p_tenant and user_id=p_actor for share;
 perform 1 from app_private.installation_administrators where user_id=p_actor for share;
 if app_private.require_fulfillment_catalog_writer(p_tenant)<>p_actor then raise exception 'inventory_catalog_actor_changed' using errcode='42501';end if;
end$$;
revoke all on function app_private.lock_inventory_catalog_writer(uuid,uuid) from public,anon,authenticated,service_role;

create function public.read_fulfillment_item_settings(p_tenant uuid,p_product uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$declare result jsonb;begin
 perform app_private.require_fulfillment_catalog_writer(p_tenant);
 result:=app_private.inventory_item_settings(p_tenant,p_product);
 if result is null then raise exception 'inventory_product_unavailable' using errcode='42501';end if;
 return result;
end$$;

create function public.save_fulfillment_item_settings(p_tenant uuid,p_product uuid,p_category text,p_tax_treatment text,p_exemption_reference text,p_expected_version integer,p_expected_category uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_catalog_writer(p_tenant);prior app_private.fulfillment_item_settings_events;
 product public.products;category public.product_categories;current_version integer;payload jsonb;receipt jsonb;
begin
 if p_request is null or not app_private.valid_inventory_category(p_category) or p_tax_treatment is null or p_tax_treatment not in ('review','taxable','exempt')
 or p_expected_version is null or p_expected_version not between 0 and 2147483645
 or (p_tax_treatment='exempt' and (p_exemption_reference is null or length(btrim(p_exemption_reference)) not between 1 and 200 or p_exemption_reference~'[[:cntrl:]]'))
 or (p_tax_treatment<>'exempt' and p_exemption_reference is not null) then raise exception 'inventory_category_input_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('tenant',p_tenant,'product',p_product,'category',p_category,'tax',p_tax_treatment,'exemption',p_exemption_reference,'version',p_expected_version,'previous_category',p_expected_category);
 perform pg_advisory_xact_lock(hashtextextended('item-settings-request:'||actor::text||':'||p_request::text,0));
 perform app_private.lock_inventory_catalog_writer(p_tenant,actor);
 select * into product from public.products where id=p_product and tenant_id=p_tenant and deleted_at is null for update;
 if product.id is null then raise exception 'inventory_product_unavailable' using errcode='42501';end if;
 select * into prior from app_private.fulfillment_item_settings_events where actor_id=actor and request_id=p_request;
 if prior.id is not null then
  if prior.input<>payload then raise exception 'inventory_category_request_conflict' using errcode='23505';end if;
  return prior.result;
 end if;
 select coalesce(max(version),0) into current_version from app_private.fulfillment_item_settings_events where product_id=p_product;
 if current_version<>p_expected_version or product.category_id is distinct from p_expected_category then raise exception 'inventory_category_changed' using errcode='40001';end if;
 if product.status='archived' then raise exception 'inventory_product_archived' using errcode='23514';end if;
 insert into public.product_categories(tenant_id,name,slug) values(p_tenant,case p_category when 'peptides' then 'Peptides' when 'medical-supplies' then 'Medical Supplies' when 'cosmetics' then 'Cosmetics' else 'Vitamins & Supplements' end,p_category)
 on conflict(tenant_id,slug) do nothing;
 select * into category from public.product_categories where tenant_id=p_tenant and slug=p_category for share;
 if category.deleted_at is not null or category.status<>'active' then raise exception 'inventory_category_unavailable' using errcode='23514';end if;
 update public.products set category_id=category.id,updated_at=clock_timestamp() where id=p_product and tenant_id=p_tenant;
 receipt:=jsonb_build_object('tenant_id',p_tenant,'product_id',p_product,'category_id',category.id,'category',p_category,'version',current_version+1,
 'tax_treatment',p_tax_treatment,'exemption_reference',p_exemption_reference,'request_id',p_request);
 insert into app_private.fulfillment_item_settings_events(tenant_id,product_id,version,actor_id,request_id,input,result)
 values(p_tenant,p_product,current_version+1,actor,p_request,payload,receipt);
 insert into public.fulfillment_access_audit(client_tenant_id,actor_user_id,action,subject_id,metadata)
 values(p_tenant,actor,'inventory_item_settings_saved',p_product,receipt);
 return receipt;
end$$;

-- Versioned readers: filter BEFORE pagination and keep the established reader's
-- identity, ownership, custody and operational filters. Source drift aborts install.
do $adapter$
declare definition text;old_text text;new_text text;occurrences integer;begin
 definition:=pg_get_functiondef('public.read_fulfillment_operations_v2(uuid,text,text,integer)'::regprocedure);
 old_text:='read_fulfillment_operations_v2(p_tenant uuid, p_view text DEFAULT ''dashboard''::text, p_filter text DEFAULT ''all''::text, p_page integer DEFAULT 1)';
 new_text:='read_fulfillment_operations_v3(p_tenant uuid, p_view text DEFAULT ''dashboard''::text, p_filter text DEFAULT ''all''::text, p_page integer DEFAULT 1, p_category text DEFAULT ''all''::text)';
 if position(old_text in definition)=0 then raise exception 'inventory_category_operations_signature_drift';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:='workspace := app_private.require_fulfillment_workspace(p_tenant);';
 new_text:=old_text||E'\n  if p_category is null or (p_category<>''all'' and not app_private.valid_inventory_category(p_category)) or (p_view<>''inventory'' and p_category<>''all'') then raise exception ''inventory_category_filter_invalid'' using errcode=''22023'';end if;';
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'inventory_category_operations_auth_drift';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:='where b.tenant_id = p_tenant and b.deleted_at is null';
 new_text:=old_text||E'\n and (p_category=''all'' or exists(select 1 from public.product_categories c where c.id=p.category_id and c.tenant_id=p_tenant and c.slug=p_category))';
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'inventory_category_operations_scope_drift';end if;
 definition:=replace(definition,old_text,new_text);
 definition:=replace(definition,'''filter'',p_filter,','''filter'',p_filter,''category'',p_category,');
 execute definition;
end $adapter$;

revoke all on function public.read_fulfillment_item_settings(uuid,uuid),public.save_fulfillment_item_settings(uuid,uuid,text,text,text,integer,uuid,uuid),public.read_fulfillment_operations_v3(uuid,text,text,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_item_settings(uuid,uuid),public.save_fulfillment_item_settings(uuid,uuid,text,text,text,integer,uuid,uuid),public.read_fulfillment_operations_v3(uuid,text,text,integer,text) to authenticated;

-- New drafts bind the grouping to the original idempotent payload and transaction.
do $draft_adapter$
declare definition text;old_text text;new_text text;begin
 definition:=pg_get_functiondef('public.create_fulfillment_product_draft(uuid,jsonb,uuid)'::regprocedure);
 old_text:=$old$p_data-array['name','slug','family_code','classification','requires_age_gate','compliance_summary','packs','specification'] <> '{}'::jsonb$old$;
 new_text:=$new$p_data-array['name','slug','family_code','classification','requires_age_gate','compliance_summary','packs','specification','category'] <> '{}'::jsonb$new$;
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'inventory_category_draft_input_drift';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:='  insert into public.products(tenant_id,name,slug,classification,status,public_visible,requires_age_gate,compliance_summary)';
 new_text:=E'  perform app_private.lock_inventory_catalog_writer(p_tenant,actor);\n'||old_text;
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'inventory_category_draft_authority_drift';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:=$old$  product_name:=btrim(p_data->>'name'); product_slug:=p_data->>'slug';$old$;
 new_text:=$new$  if p_data ? 'category' and (jsonb_typeof(p_data->'category')<>'string' or not app_private.valid_inventory_category(p_data->>'category')) then raise exception 'inventory_category_input_invalid' using errcode='22023';end if;
  product_name:=btrim(p_data->>'name'); product_slug:=p_data->>'slug';$new$;
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'inventory_category_draft_validation_drift';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:=$old$  insert into app_private.fulfillment_product_events(tenant_id,product_id,actor_user_id,request_id,action,details)$old$;
 new_text:=$new$  if p_data ? 'category' then
    result:=result||jsonb_build_object('item_settings',public.save_fulfillment_item_settings(p_tenant,product_id,p_data->>'category',
    case when p_data->>'category' in ('medical-supplies','cosmetics') then 'taxable' else 'review' end,null,0,null,p_request));
  end if;
  insert into app_private.fulfillment_product_events(tenant_id,product_id,actor_user_id,request_id,action,details)$new$;
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'inventory_category_draft_save_drift';end if;
 execute replace(definition,old_text,new_text);
end $draft_adapter$;

do $setup_adapter$
declare definition text;old_text text;new_text text;begin
 definition:=pg_get_functiondef('public.read_fulfillment_product_setup(uuid,integer)'::regprocedure);
 old_text:='read_fulfillment_product_setup(p_tenant uuid, p_page integer DEFAULT 1)';
 new_text:='read_fulfillment_product_setup_v2(p_tenant uuid, p_page integer DEFAULT 1, p_category text DEFAULT ''all''::text)';
 if position(old_text in definition)=0 then raise exception 'inventory_category_setup_signature_drift';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:='  if p_page is null or p_page not between 1 and 1000000 then';
 new_text:=$new$  if p_category is null or (p_category<>'all' and not app_private.valid_inventory_category(p_category)) then raise exception 'inventory_category_filter_invalid' using errcode='22023';end if;
  if p_page is null or p_page not between 1 and 1000000 then$new$;
 if position(old_text in definition)=0 then raise exception 'inventory_category_setup_validation_drift';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:='where f.tenant_id=p_tenant and p.deleted_at is null';
 new_text:=old_text||' and (p_category=''all'' or exists(select 1 from public.product_categories c where c.id=p.category_id and c.tenant_id=p_tenant and c.slug=p_category))';
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>2 then raise exception 'inventory_category_setup_scope_drift';end if;
 definition:=replace(definition,old_text,new_text);
 old_text:=$old$'classification',p.classification,'status',p.status,'family_code',f.family_code,$old$;
 new_text:=old_text||$new$'item_settings',app_private.inventory_item_settings(p_tenant,p.id),$new$;
 if position(old_text in definition)=0 then raise exception 'inventory_category_setup_result_drift';end if;
 definition:=replace(definition,old_text,new_text);
 execute definition;
end $setup_adapter$;
revoke all on function public.read_fulfillment_product_setup_v2(uuid,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_product_setup_v2(uuid,integer,text) to authenticated;


-- Historical review labels are an overlay; the signed source and counts stay immutable.
create table app_private.fulfillment_opening_category_events (
 id uuid primary key default gen_random_uuid(),import_id uuid not null references app_private.fulfillment_opening_counts(id) on delete restrict,
 row_number integer not null check(row_number>0),version integer not null check(version between 1 and 2147483646),
 category text not null check(app_private.valid_inventory_category(category)),actor_id uuid not null references auth.users(id) on delete restrict,
 request_id uuid not null,created_at timestamptz not null default clock_timestamp(),unique(import_id,row_number,version),unique(actor_id,request_id)
);
alter table app_private.fulfillment_opening_category_events enable row level security;
revoke all on app_private.fulfillment_opening_category_events from public,anon,authenticated,service_role;
create trigger immutable_opening_category_event before update or delete on app_private.fulfillment_opening_category_events for each row execute function app_private.reject_fulfillment_immutable_change();
create function public.read_fulfillment_opening_counts_v2(p_tenant uuid,p_import uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$declare result jsonb;begin
 result:=public.read_fulfillment_opening_counts(p_tenant,p_import);
 return result||jsonb_build_object('lines',coalesce((select jsonb_agg(line||jsonb_build_object('category',c.category,'category_version',coalesce(c.version,0)) order by (line->>'row_number')::integer)
 from jsonb_array_elements(result->'lines') line left join lateral(select category,version from app_private.fulfillment_opening_category_events
 where import_id=(result->>'selected_id')::uuid and row_number=(line->>'row_number')::integer order by version desc limit 1)c on true),'[]'::jsonb));
end$$;
create function public.set_fulfillment_opening_category(p_tenant uuid,p_import uuid,p_row integer,p_category text,p_expected_version integer,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_opening_count_manager(p_tenant);saved app_private.fulfillment_opening_counts;prior app_private.fulfillment_opening_category_events;current_version integer;begin
 if p_request is null or not app_private.valid_inventory_category(p_category) or p_expected_version is null or p_expected_version not between 0 and 2147483645 then raise exception 'opening_category_input_invalid' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('opening-category-request:'||actor::text||':'||p_request::text,0));
 select * into saved from app_private.fulfillment_opening_counts where tenant_id=p_tenant and id=p_import;
 if saved.id is null or not exists(select 1 from jsonb_array_elements(saved.lines)line where (line->>'row_number')::integer=p_row) then raise exception 'opening_count_not_available' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('opening-category-line:'||p_import::text||':'||p_row::text,0));
 perform 1 from auth.users where id=actor for share;
 perform 1 from app_private.installation_administrators where user_id=actor for share;
 perform app_private.lock_opening_count_manager(p_tenant,actor);
 select * into prior from app_private.fulfillment_opening_category_events where actor_id=actor and request_id=p_request;
 if prior.id is not null then
  if prior.import_id<>p_import or prior.row_number<>p_row or prior.version<>p_expected_version+1 or prior.category<>p_category then raise exception 'opening_category_request_conflict' using errcode='23505';end if;
 else
  select coalesce(max(version),0) into current_version from app_private.fulfillment_opening_category_events where import_id=p_import and row_number=p_row;
  if current_version<>p_expected_version then raise exception 'opening_category_changed' using errcode='40001';end if;
  insert into app_private.fulfillment_opening_category_events(import_id,row_number,version,category,actor_id,request_id)values(p_import,p_row,current_version+1,p_category,actor,p_request)returning * into prior;
  insert into public.fulfillment_access_audit(client_tenant_id,actor_user_id,action,subject_id,metadata)values(p_tenant,actor,'opening_inventory_categorized',p_import,jsonb_build_object('row',p_row,'category',p_category,'version',prior.version));
 end if;
 return jsonb_build_object('tenant_id',p_tenant,'import_id',p_import,'row_number',p_row,'category',prior.category,'category_version',prior.version,'request_id',p_request);
end$$;
revoke all on function public.read_fulfillment_opening_counts_v2(uuid,uuid),public.set_fulfillment_opening_category(uuid,uuid,integer,text,integer,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_opening_counts_v2(uuid,uuid),public.set_fulfillment_opening_category(uuid,uuid,integer,text,integer,uuid) to authenticated;

commit;
