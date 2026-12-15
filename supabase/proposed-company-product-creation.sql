-- One explicitly reviewed product + company-owned prices. No stock or payments.
begin;
do $catalog$
declare definition text;anchor text;addition text;
begin
 definition:=pg_get_functiondef('app_private.require_fulfillment_catalog_writer(uuid)'::regprocedure);
 anchor:=$a$  if auth.role()<>'authenticated' then raise exception 'fulfillment_client_catalog_required' using errcode='42501';end if;$a$;
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'catalog_authority_source_changed';end if;
 addition:=$a$
  if exists(select 1 from public.fulfillment_provider_accounts p
   join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled'
   join public.fulfillment_provider_members m on m.provider_id=p.id and m.user_id=actor and m.role='provider_manager' and m.status='active'
   join public.tenants t on t.id=p.operator_tenant_id and t.status='active' and t.deleted_at is null
   join auth.users u on u.id=actor and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
   where p.operator_tenant_id=p_tenant and p.status='active') then return actor;end if;
$a$;
 execute replace(definition,anchor,anchor||addition);
 definition:=pg_get_functiondef('app_private.lock_inventory_catalog_writer(uuid,uuid)'::regprocedure);
 anchor:=' if app_private.require_fulfillment_catalog_writer(p_tenant)<>p_actor then';
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'catalog_lock_source_changed';end if;
 addition:=$a$ perform 1 from public.fulfillment_provider_accounts p where p.operator_tenant_id=p_tenant for share nowait;
 perform 1 from public.fulfillment_provider_services s join public.fulfillment_provider_accounts p on p.id=s.provider_id where p.operator_tenant_id=p_tenant for share of s nowait;
 perform 1 from public.fulfillment_provider_members m join public.fulfillment_provider_accounts p on p.id=m.provider_id where p.operator_tenant_id=p_tenant and m.user_id=p_actor for share of m nowait;
$a$;
 -- Access changes must cause an explicit busy retry rather than waiting until
 -- a client/server timeout leaves the operator unsure whether a save ran.
 definition:=replace(definition,' for share;',' for share nowait;');
 execute replace(definition,anchor,addition||anchor);
end $catalog$;

create function app_private.require_company_product_manager(p_tenant uuid,p_lock boolean default false) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_catalog_writer(p_tenant);
begin
 if exists(select 1 from public.fulfillment_provider_accounts where operator_tenant_id=p_tenant) then
  perform app_private.require_pricing_cost_manager(p_tenant);
 elsif not app_private.has_fulfillment_client_capability(actor,p_tenant,'client.pricing.manage') then
  raise exception 'company_product_manager_required' using errcode='42501';
 end if;
 if p_lock then perform app_private.lock_inventory_catalog_writer(p_tenant,actor);end if;
 return actor;
end$$;
revoke all on function app_private.require_company_product_manager(uuid,boolean) from public,anon,authenticated,service_role;

create function public.read_company_product_creation_setup(p_tenant uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare binding app_private.fulfillment_selling_price_sellers;
begin
 perform app_private.require_company_product_manager(p_tenant);
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_tenant;
 if binding.seller_tenant_id is not null and binding.status<>'active' then raise exception 'company_price_book_disabled' using errcode='42501';end if;
 return jsonb_build_object('tenant_id',p_tenant,'book_id',binding.book_id,'binding_version',coalesce(binding.version,0),'currency','USD');
end$$;
revoke all on function public.read_company_product_creation_setup(uuid) from public,anon,service_role;
grant execute on function public.read_company_product_creation_setup(uuid) to authenticated;

create function public.add_fulfillment_company_product(p_tenant uuid,p_book uuid,p_binding_version integer,p_request uuid,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_company_product_manager(p_tenant,true);
 binding app_private.fulfillment_selling_price_sellers;book app_private.fulfillment_selling_price_books;
 payload jsonb;replay jsonb;result jsonb;draft jsonb;product_input jsonb;pack jsonb;v jsonb;
 retail_prices jsonb:='{"single":null,"six":null,"ten":null,"twelve":null}';tier2 jsonb:=retail_prices;tier3 jsonb:=retail_prices;
 rrules jsonb:=retail_prices;t2rules jsonb:=retail_prices;t3rules jsonb:=retail_prices;
 retail jsonb;wholesale jsonb;costs jsonb;new_id uuid:=gen_random_uuid();new_version integer;ri integer;wi integer;pack_key text;cost integer;
 base_packs jsonb:='[]';new_variants jsonb:='[]';is_supplier boolean;has_wholesale boolean:=false;seen integer[]:='{}';n integer;family text;spec text;
begin
 if p_request is null or p_binding_version is null or p_binding_version not between 0 and 2147483646 or (p_book is null)<>(p_binding_version=0)
  or jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text)>50000
  or (select array_agg(key order by key) from jsonb_object_keys(p_data) key) is distinct from array['category','classification','family_code','name','packs','requires_age_gate','reviewed','specification','unit_cost_cents','unit_label']
  or p_data->'reviewed' is distinct from 'true'::jsonb or not app_private.valid_inventory_category(p_data->>'category')
  or jsonb_typeof(p_data->'unit_label') is distinct from 'string' or length(p_data->>'unit_label') not between 1 and 40 or p_data->>'unit_label'<>btrim(p_data->>'unit_label') or p_data->>'unit_label'~'[[:cntrl:]]'
  or jsonb_typeof(p_data->'unit_cost_cents') is distinct from 'number' or p_data->>'unit_cost_cents' !~ '^[1-9][0-9]{0,8}$' or (p_data->>'unit_cost_cents')::numeric>100000000
  or jsonb_typeof(p_data->'specification') is distinct from 'string' or length(p_data->>'specification')>4000
  or jsonb_typeof(p_data->'packs') is distinct from 'array' or jsonb_array_length(p_data->'packs') not between 1 and 4
 then raise exception 'company_product_input_invalid' using errcode='22023';end if;
 family:=p_data->>'family_code';cost:=(p_data->>'unit_cost_cents')::integer*10;
 if family !~ '^[A-Z0-9][A-Z0-9._-]{0,31}$' then raise exception 'company_product_input_invalid' using errcode='22023';end if;
 for pack in select value from jsonb_array_elements(p_data->'packs') loop
  if jsonb_typeof(pack) is distinct from 'object' or (select array_agg(key order by key) from jsonb_object_keys(pack) key) is distinct from array['retail_cents','tier_2_cents','tier_3_cents','units_per_pack']
   or jsonb_typeof(pack->'units_per_pack') is distinct from 'number' or pack->>'units_per_pack' !~ '^(1|6|10|12)$'
  then raise exception 'company_product_pack_invalid' using errcode='22023';end if;
  n:=(pack->>'units_per_pack')::integer;if n=any(seen) then raise exception 'company_product_pack_invalid' using errcode='22023';end if;seen:=array_append(seen,n);
  foreach pack_key in array array['retail_cents','tier_2_cents','tier_3_cents'] loop
   if pack_key<>'retail_cents' and pack->pack_key='null'::jsonb then continue;end if;
   if jsonb_typeof(pack->pack_key) is distinct from 'number' or pack->>pack_key !~ '^[1-9][0-9]{0,8}$' or (pack->>pack_key)::numeric>100000000 then raise exception 'company_product_pack_invalid' using errcode='22023';end if;
  end loop;
  pack_key:=case n when 1 then 'single' when 6 then 'six' when 10 then 'ten' when 12 then 'twelve' end;
  retail_prices:=jsonb_set(retail_prices,array[pack_key],pack->'retail_cents');tier2:=jsonb_set(tier2,array[pack_key],pack->'tier_2_cents');tier3:=jsonb_set(tier3,array[pack_key],pack->'tier_3_cents');
  rrules:=jsonb_set(rrules,array[pack_key],jsonb_build_object('numerator',(pack->>'retail_cents')::integer,'denominator',cost,'fee_cents',0));
  if pack->'tier_2_cents'<>'null'::jsonb then has_wholesale:=true;t2rules:=jsonb_set(t2rules,array[pack_key],jsonb_build_object('numerator',(pack->>'tier_2_cents')::integer,'denominator',cost,'fee_cents',0));end if;
  if pack->'tier_3_cents'<>'null'::jsonb then has_wholesale:=true;t3rules:=jsonb_set(t3rules,array[pack_key],jsonb_build_object('numerator',(pack->>'tier_3_cents')::integer,'denominator',cost,'fee_cents',0));end if;
  base_packs:=base_packs||jsonb_build_array(jsonb_build_object('units_per_pack',n,'price_cents',(pack->>'retail_cents')::integer));
 end loop;
 payload:=jsonb_build_object('tenant',p_tenant,'book',p_book,'binding_version',p_binding_version,'data',p_data);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'add_company_product',payload);
 perform app_private.require_company_product_manager(p_tenant,true);if replay is not null then return replay;end if;
 perform pg_advisory_xact_lock(hashtextextended('company_price_revision',0));
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_tenant for update nowait;
 if binding.seller_tenant_id is null then
  if p_book is not null or p_binding_version<>0 then raise exception 'company_prices_changed' using errcode='40001';end if;
 else
  if binding.status<>'active' then raise exception 'company_price_book_disabled' using errcode='42501';end if;
  if binding.book_id is distinct from p_book or binding.version<>p_binding_version then raise exception 'company_prices_changed' using errcode='40001';end if;
  select * into book from app_private.fulfillment_selling_price_books where id=p_book;
 end if;
 is_supplier:=exists(select 1 from public.fulfillment_provider_accounts where operator_tenant_id=p_tenant);
 if is_supplier and binding.seller_tenant_id is not null and binding.owner_tenant_id<>p_tenant then raise exception 'supplier_owned_catalog_required' using errcode='42501';end if;
 retail:=coalesce(book.retail_rows,'[]');wholesale:=coalesce(book.wholesale_rows,'[]');costs:=case when is_supplier then coalesce(book.cost_references,'[]') else '[]'::jsonb end;
 ri:=jsonb_array_length(retail);wi:=case when has_wholesale then jsonb_array_length(wholesale) end;
 if ri>=1000 or wi>=1000 or (is_supplier and jsonb_array_length(costs)<>ri) then raise exception 'company_price_book_limit' using errcode='23514';end if;
 if exists(select 1 from jsonb_array_elements(retail) r where lower(r->>'source_code')=lower(family)) then raise exception 'company_product_code_already_priced' using errcode='23505';end if;
 spec:=left(case when p_data->>'specification'<>'' then p_data->>'specification' else p_data->>'unit_label' end,300);
 product_input:=jsonb_build_object('name',p_data->>'name','family_code',family,'slug',lower(trim(both '-' from regexp_replace(family,'[^A-Za-z0-9]+','-','g')))||'-'||p_request::text,
  'classification',p_data->>'classification','category',p_data->>'category','requires_age_gate',p_data->'requires_age_gate','compliance_summary','',
  'packs',base_packs);
 if p_data->>'specification'<>'' then product_input:=product_input||jsonb_build_object('specification',jsonb_build_object('text',p_data->>'specification'));end if;
 draft:=public.create_fulfillment_product_draft(p_tenant,product_input,md5(p_request::text||':company-product-draft:'||p_tenant::text)::uuid);
 for v in select value from jsonb_array_elements(draft->'variants') loop
  update public.product_variants set name=case when (v->>'units_per_pack')::integer=1 then p_data->>'unit_label' else 'Kit of '||(v->>'units_per_pack')||' · '||(p_data->>'unit_label') end where id=(v->>'variant_id')::uuid and tenant_id=p_tenant;
  select v||jsonb_build_object('name',name) into v from public.product_variants where id=(v->>'variant_id')::uuid;
  new_variants:=new_variants||jsonb_build_array(v);
 end loop;
 draft:=jsonb_set(draft,'{variants}',new_variants);
 retail:=retail||jsonb_build_array(jsonb_build_object('source_code',family,'name',p_data->>'name','specification',spec,'sale_unit_label',p_data->>'unit_label','prices',retail_prices));
 if has_wholesale then wholesale:=wholesale||jsonb_build_array(jsonb_build_object('source_code',family,'name',p_data->>'name','specification',spec,'sale_unit_label',p_data->>'unit_label','tier_2',tier2,'tier_3',tier3));end if;
 if is_supplier then costs:=costs||jsonb_build_array(jsonb_build_object('actual_cost_ten_cents',cost));end if;
 select coalesce(max(version),0)+1 into new_version from app_private.fulfillment_selling_price_books where owner_tenant_id=p_tenant;
 insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,currency,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by)
 values(new_id,p_tenant,new_version,'USD',retail,wholesale,costs,encode(sha256(convert_to(p_data::text,'UTF8')),'hex'),'Reviewed new company product and prices',actor);
 if binding.seller_tenant_id is null then
  insert into app_private.fulfillment_selling_price_sellers(seller_tenant_id,owner_tenant_id,book_id,status,approval_reference)values(p_tenant,p_tenant,new_id,'active','Reviewed company product setup');
 elsif binding.owner_tenant_id=p_tenant then
  perform 1 from app_private.fulfillment_selling_price_sellers where book_id=p_book and owner_tenant_id=p_tenant order by seller_tenant_id for update nowait;
  update app_private.fulfillment_selling_price_variants l set book_id=new_id,version=l.version+1,approval_reference='New company product revision' where l.book_id=p_book and exists(select 1 from app_private.fulfillment_selling_price_sellers s where s.seller_tenant_id=l.seller_tenant_id and s.owner_tenant_id=p_tenant and s.book_id=p_book);
  update app_private.fulfillment_selling_price_sellers set book_id=new_id,version=version+1 where book_id=p_book and owner_tenant_id=p_tenant;
  update app_private.fulfillment_client_selling_prices a set book_id=new_id,version=a.version+1,updated_by=actor,updated_at=clock_timestamp() where a.book_id=p_book and exists(select 1 from public.fulfillment_provider_accounts p where p.id=a.provider_id and p.operator_tenant_id=p_tenant);
 else
  update app_private.fulfillment_selling_price_variants set book_id=new_id,version=version+1 where seller_tenant_id=p_tenant and book_id=p_book;
  update app_private.fulfillment_selling_price_sellers set owner_tenant_id=p_tenant,book_id=new_id,version=version+1 where seller_tenant_id=p_tenant;
 end if;
 for v in select value from jsonb_array_elements(draft->'variants') loop
  insert into app_private.fulfillment_selling_price_variants(variant_id,seller_tenant_id,book_id,retail_index,wholesale_index,pack_count,approval_reference)
  values((v->>'variant_id')::uuid,p_tenant,new_id,ri,wi,(v->>'units_per_pack')::integer,'Reviewed new company product pack');
 end loop;
 insert into app_private.fulfillment_company_cost_profiles(seller_tenant_id,profile_key,retail_index,wholesale_index,cost_cents,rules,version,updated_by)
 values(p_tenant,ri::text||':'||coalesce(wi::text,'-'),ri,wi,cost,jsonb_build_object('retail',rrules,'tier_2',case when has_wholesale then t2rules else 'null'::jsonb end,'tier_3',case when has_wholesale then t3rules else 'null'::jsonb end,'materials',null),1,actor);
 result:=jsonb_build_object('tenant_id',p_tenant,'actor_user_id',actor,'request_id',p_request,'product_name',p_data->>'name','product',draft,'book_id',new_id,'binding_version',coalesce(binding.version,0)+1,'retail_index',ri,'wholesale_index',wi,
  'unit_label',p_data->>'unit_label','unit_cost_cents',(p_data->>'unit_cost_cents')::integer,'packs',p_data->'packs','inventory_received',false,'payments_changed',false,'existing_orders_changed',false);
 insert into app_private.fulfillment_selling_price_events(actor_user_id,request_id,owner_tenant_id,event_kind,payload,result)values(actor,p_request,p_tenant,'company_product_added',payload,result);
 return app_private.finish_fulfillment_access_request(actor,p_request,'add_company_product',payload,result);
exception when lock_not_available then raise exception 'company_product_setup_busy' using errcode='40001';end$$;
revoke all on function public.add_fulfillment_company_product(uuid,uuid,integer,uuid,jsonb) from public,anon,service_role;
grant execute on function public.add_fulfillment_company_product(uuid,uuid,integer,uuid,jsonb) to authenticated;
create function public.read_company_product_receipt(p_tenant uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_company_product_manager(p_tenant);result jsonb;
begin
 select e.result into result from app_private.fulfillment_selling_price_events e where e.owner_tenant_id=p_tenant and e.actor_user_id=actor and e.request_id=p_request and e.event_kind='company_product_added';
 return result;
end$$;
revoke all on function public.read_company_product_receipt(uuid,uuid) from public,anon,service_role;
grant execute on function public.read_company_product_receipt(uuid,uuid) to authenticated;
commit;
