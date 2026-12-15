-- Register reviewed inventory packages against existing approved price rows.
-- No new price revision, stock receipt, payment or historical order changes.
begin;
do $guard$ begin
 if md5(pg_get_functiondef('app_private.company_product_publication_snapshot(uuid,uuid,boolean)'::regprocedure))<>'d351549ef058c544838e8b1bf8af6c99' or md5(pg_get_functiondef('app_private.product_publication_snapshot(uuid,uuid,boolean)'::regprocedure))<>'729e6ed2e87d22635752a91f46e19889' then raise exception 'priced_product_publication_source_changed';end if;
end $guard$;
create table app_private.fulfillment_priced_product_registrations(id uuid primary key default gen_random_uuid(),tenant_id uuid not null references public.tenants(id),actor_user_id uuid not null,request_id uuid not null,product_id uuid not null references public.products(id),source_book_id uuid not null references app_private.fulfillment_selling_price_books(id),retail_index integer,wholesale_index integer,payload jsonb not null,result jsonb not null,created_at timestamptz not null default clock_timestamp(),unique(actor_user_id,request_id),check(retail_index is not null or wholesale_index is not null));
create unique index priced_product_retail_once on app_private.fulfillment_priced_product_registrations(tenant_id,retail_index) where retail_index is not null;
create unique index priced_product_wholesale_once on app_private.fulfillment_priced_product_registrations(tenant_id,wholesale_index) where wholesale_index is not null;
alter table app_private.fulfillment_priced_product_registrations enable row level security;
revoke all on app_private.fulfillment_priced_product_registrations from public,anon,authenticated,service_role;
create trigger protect_priced_product_registration before update or delete on app_private.fulfillment_priced_product_registrations for each row execute function app_private.reject_fulfillment_immutable_change();
create function public.read_priced_product_registration_setup(p_tenant uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_company_product_manager(p_tenant);binding app_private.fulfillment_selling_price_sellers;book app_private.fulfillment_selling_price_books;
begin
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_tenant and status='active';if not found then raise exception 'approved_company_prices_required' using errcode='42501';end if;
 select * into book from app_private.fulfillment_selling_price_books where id=binding.book_id;
 return jsonb_build_object('tenant_id',p_tenant,'book_id',book.id,'binding_version',binding.version,
  'retail_rows',(select coalesce(jsonb_agg(jsonb_build_object('index',n-1,'row',r,'registered_product_id',(select v.product_id from app_private.fulfillment_selling_price_variants l join public.product_variants v on v.id=l.variant_id where l.seller_tenant_id=p_tenant and l.retail_index=n-1 limit 1)) order by n),'[]'::jsonb) from jsonb_array_elements(book.retail_rows) with ordinality a(r,n) where coalesce(r->>'catalog_status','active')='active'),
  'wholesale_rows',(select coalesce(jsonb_agg(jsonb_build_object('index',n-1,'row',r,'registered_product_id',(select v.product_id from app_private.fulfillment_selling_price_variants l join public.product_variants v on v.id=l.variant_id where l.seller_tenant_id=p_tenant and l.wholesale_index=n-1 limit 1)) order by n),'[]'::jsonb) from jsonb_array_elements(book.wholesale_rows) with ordinality a(r,n) where coalesce(r->>'catalog_status','active')='active'));
end$$;
revoke all on function public.read_priced_product_registration_setup(uuid) from public,anon,service_role;
grant execute on function public.read_priced_product_registration_setup(uuid) to authenticated;
create function public.register_priced_company_product(p_tenant uuid,p_book uuid,p_version integer,p_request uuid,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_company_product_manager(p_tenant);payload jsonb;replay jsonb;binding app_private.fulfillment_selling_price_sellers;book app_private.fulfillment_selling_price_books;ri integer;wi integer;r jsonb;w jsonb;source jsonb;pack jsonb;key text;n integer;seen integer[]:='{}';amount bigint;packs jsonb:='[]';input jsonb;draft jsonb;result jsonb;family text;v jsonb;variants jsonb:='[]';
begin
 if p_book is null or p_request is null or p_version is null or p_version not between 1 and 2147483646 or jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text)>10000
 or (select array_agg(k order by k) from jsonb_object_keys(p_data) k) is distinct from array['category','classification','packs','requires_age_gate','retail_index','reviewed','unit_label','wholesale_index']
 or p_data->'reviewed' is distinct from 'true'::jsonb or not app_private.valid_inventory_category(p_data->>'category')
 or p_data->>'classification' not in ('research_only','cosmetic','supplement','prescription','compounded','other_regulated') or jsonb_typeof(p_data->'classification') is distinct from 'string'
 or jsonb_typeof(p_data->'requires_age_gate') is distinct from 'boolean' or jsonb_typeof(p_data->'unit_label') is distinct from 'string' or length(p_data->>'unit_label') not between 1 and 40 or p_data->>'unit_label'<>btrim(p_data->>'unit_label') or p_data->>'unit_label'~'[[:cntrl:]]'
 or jsonb_typeof(p_data->'packs') is distinct from 'array' or jsonb_array_length(p_data->'packs') not between 1 and 4 then raise exception 'priced_product_input_invalid' using errcode='22023';end if;
 foreach key in array array['retail_index','wholesale_index'] loop
  if p_data->key='null'::jsonb then continue;end if;
  if jsonb_typeof(p_data->key) is distinct from 'number' or p_data->>key !~ '^(0|[1-9][0-9]{0,2})$' then raise exception 'priced_product_index_invalid' using errcode='22023';end if;
 end loop;
 ri:=(p_data->>'retail_index')::integer;wi:=(p_data->>'wholesale_index')::integer;if ri is null and wi is null then raise exception 'priced_product_index_required' using errcode='22023';end if;
 payload:=jsonb_build_object('tenant',p_tenant,'book',p_book,'version',p_version,'data',p_data);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'register_priced_product',payload);perform app_private.require_company_product_manager(p_tenant,true);if replay is not null then return replay;end if;
 if not pg_try_advisory_xact_lock(hashtextextended('company_price_revision',0)) then raise exception 'priced_product_busy' using errcode='40001';end if;
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_tenant for update nowait;
 if binding.status is distinct from 'active' or binding.book_id is distinct from p_book or binding.version is distinct from p_version then raise exception 'approved_prices_changed' using errcode='40001';end if;
 select * into book from app_private.fulfillment_selling_price_books where id=p_book;
 r:=case when ri is not null then book.retail_rows->ri end;w:=case when wi is not null then book.wholesale_rows->wi end;
 if (ri is not null and (r is null or coalesce(r->>'catalog_status','active')<>'active')) or (wi is not null and (w is null or coalesce(w->>'catalog_status','active')<>'active')) then raise exception 'priced_product_unavailable' using errcode='23514';end if;
 if exists(select 1 from app_private.fulfillment_selling_price_variants where seller_tenant_id=p_tenant and ((ri is not null and retail_index=ri) or (wi is not null and wholesale_index=wi))) then raise exception 'priced_product_already_registered' using errcode='23505';end if;
 source:=coalesce(r,w);family:='C-'||upper(substr(md5(p_tenant::text||':'||coalesce(ri::text,'-')||':'||coalesce(wi::text,'-')),1,20));
 for pack in select value from jsonb_array_elements(p_data->'packs') loop
  if jsonb_typeof(pack) is distinct from 'number' or pack::text !~ '^(1|6|10|12)$' then raise exception 'priced_product_pack_invalid' using errcode='22023';end if;
  n:=pack::text::integer;if n=any(seen) then raise exception 'priced_product_pack_invalid' using errcode='22023';end if;seen:=array_append(seen,n);key:=case n when 1 then 'single' when 6 then 'six' when 10 then 'ten' when 12 then 'twelve' end;
  amount:=coalesce(nullif((r->'prices'->>key)::bigint,0),nullif((w->'tier_2'->>key)::bigint,0),nullif((w->'tier_3'->>key)::bigint,0));
  if amount is null or amount not between 1 and 100000000 then raise exception 'priced_product_pack_unquoted' using errcode='23514';end if;
  packs:=packs||jsonb_build_array(jsonb_build_object('units_per_pack',n,'price_cents',amount));
 end loop;
 input:=jsonb_build_object('name',source->>'name','family_code',family,'slug',lower(family)||'-'||p_request::text,'classification',p_data->>'classification','category',p_data->>'category','requires_age_gate',p_data->'requires_age_gate','compliance_summary','','packs',packs);
 if length(coalesce(source->>'specification',''))>=2 then input:=input||jsonb_build_object('specification',jsonb_build_object('text',source->>'specification','source_reference','Approved price book '||p_book::text));end if;
 draft:=public.create_fulfillment_product_draft(p_tenant,input,md5(p_request::text||':priced-product:'||p_tenant::text)::uuid);
 for v in select value from jsonb_array_elements(draft->'variants') loop
  update public.product_variants set name=case when (v->>'units_per_pack')::integer=1 then p_data->>'unit_label' else 'Kit of '||(v->>'units_per_pack')||' · '||(p_data->>'unit_label') end where id=(v->>'variant_id')::uuid and tenant_id=p_tenant;
  select v||jsonb_build_object('name',name) into v from public.product_variants where id=(v->>'variant_id')::uuid;variants:=variants||jsonb_build_array(v);
  insert into app_private.fulfillment_selling_price_variants(variant_id,seller_tenant_id,book_id,retail_index,wholesale_index,pack_count,approval_reference) values((v->>'variant_id')::uuid,p_tenant,p_book,ri,wi,(v->>'units_per_pack')::integer,'Reviewed existing price-sheet product registration');
 end loop;
 draft:=jsonb_set(draft,'{variants}',variants);
 result:=jsonb_build_object('tenant_id',p_tenant,'actor_user_id',actor,'request_id',p_request,'book_id',p_book,'binding_version',p_version,'retail_index',ri,'wholesale_index',wi,'unit_label',p_data->>'unit_label','product',draft,'source_snapshot',jsonb_build_object('retail',r,'wholesale',w),'inventory_received',false,'prices_changed',false,'existing_orders_changed',false);
 insert into app_private.fulfillment_priced_product_registrations(tenant_id,actor_user_id,request_id,product_id,source_book_id,retail_index,wholesale_index,payload,result) values(p_tenant,actor,p_request,(draft->>'product_id')::uuid,p_book,ri,wi,payload,result);
 return app_private.finish_fulfillment_access_request(actor,p_request,'register_priced_product',payload,result);
exception when lock_not_available then raise exception 'priced_product_busy' using errcode='40001';end$$;
revoke all on function public.register_priced_company_product(uuid,uuid,integer,uuid,jsonb) from public,anon,service_role;
grant execute on function public.register_priced_company_product(uuid,uuid,integer,uuid,jsonb) to authenticated;
create function public.read_priced_product_registration_receipt(p_tenant uuid,p_request uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_company_product_manager(p_tenant);result jsonb;
begin select r.result into result from app_private.fulfillment_priced_product_registrations r where r.tenant_id=p_tenant and r.actor_user_id=actor and r.request_id=p_request;return result;end$$;
revoke all on function public.read_priced_product_registration_receipt(uuid,uuid) from public,anon,service_role;
grant execute on function public.read_priced_product_registration_receipt(uuid,uuid) to authenticated;
do $publication$
declare definition text;anchor text;replacement text;
begin
 foreach anchor in array array['app_private.company_product_publication_snapshot(uuid,uuid,boolean)','app_private.product_publication_snapshot(uuid,uuid,boolean)'] loop
  definition:=replace(pg_get_functiondef(anchor::regprocedure),E'\r\n',E'\n');
  replacement:=$branch$and e.event_kind='company_product_added' and e.result->'product'->>'product_id'=p_product::text)$branch$;
  if (length(definition)-length(replace(definition,replacement,'')))/length(replacement)<>1 then raise exception 'priced_product_publication_branch_changed';end if;
  definition:=replace(definition,replacement,replacement||$branch$ or exists(select 1 from app_private.fulfillment_priced_product_registrations r where r.tenant_id=p_owner and r.product_id=p_product)$branch$);
  -- Existing function uses NOT EXISTS: group the two accepted evidence sources.
  if anchor like 'app_private.company_product_%' then
   definition:=replace(definition,'if not exists(select 1 from app_private.fulfillment_selling_price_events','if not (exists(select 1 from app_private.fulfillment_selling_price_events');
   definition:=replace(definition,'r.product_id=p_product) then','r.product_id=p_product)) then');
  end if;
  execute definition;
 end loop;
 definition:=pg_get_functiondef('app_private.company_product_publication_snapshot(uuid,uuid,boolean)'::regprocedure);
 anchor:=$old$retail:=book.retail_rows->link.retail_index->'prices'->key;$old$;
 replacement:=$new$retail:=case when coalesce(book.retail_rows->link.retail_index->>'catalog_status','active')='active' then coalesce(book.retail_rows->link.retail_index->'prices'->key,'null'::jsonb) else 'null'::jsonb end;$new$;
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'priced_product_retail_anchor_changed';end if;definition:=replace(definition,anchor,replacement);
 anchor:=$old$tier2:=coalesce(book.wholesale_rows->link.wholesale_index->'tier_2'->key,'null'::jsonb);$old$;
 replacement:=$new$tier2:=case when coalesce(book.wholesale_rows->link.wholesale_index->>'catalog_status','active')='active' then coalesce(book.wholesale_rows->link.wholesale_index->'tier_2'->key,'null'::jsonb) else 'null'::jsonb end;$new$;
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'priced_product_tier2_anchor_changed';end if;definition:=replace(definition,anchor,replacement);
 anchor:=$old$tier3:=coalesce(book.wholesale_rows->link.wholesale_index->'tier_3'->key,'null'::jsonb);$old$;
 replacement:=$new$tier3:=case when coalesce(book.wholesale_rows->link.wholesale_index->>'catalog_status','active')='active' then coalesce(book.wholesale_rows->link.wholesale_index->'tier_3'->key,'null'::jsonb) else 'null'::jsonb end;$new$;
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'priced_product_tier3_anchor_changed';end if;execute replace(definition,anchor,replacement);
end $publication$;
commit;
