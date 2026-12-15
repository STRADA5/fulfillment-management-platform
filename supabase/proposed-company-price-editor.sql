-- Explicit owner/manager edits. Books and invoices remain immutable snapshots.
-- No provisioning, payment operation, inventory operation, or synthetic hosted actor.
begin;
create table app_private.fulfillment_company_cost_profiles(
 seller_tenant_id uuid not null references public.tenants(id),
 profile_key text not null,
 retail_index integer check(retail_index between 0 and 999),
 wholesale_index integer check(wholesale_index between 0 and 999),
 cost_cents integer check(cost_cents between 1 and 1000000000),
 rules jsonb not null,version integer not null check(version>0),
 updated_by uuid not null references auth.users(id),updated_at timestamptz not null default now(),
 primary key(seller_tenant_id,profile_key),check(retail_index is not null or wholesale_index is not null)
);
create unique index company_cost_retail_row on app_private.fulfillment_company_cost_profiles(seller_tenant_id,retail_index) where retail_index is not null;
create unique index company_cost_wholesale_row on app_private.fulfillment_company_cost_profiles(seller_tenant_id,wholesale_index) where wholesale_index is not null;
alter table app_private.fulfillment_company_cost_profiles enable row level security;
revoke all on app_private.fulfillment_company_cost_profiles from public,anon,authenticated,service_role;

create function app_private.require_company_price_manager(p_seller uuid,p_lock boolean default false) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_selling_price_staff(p_seller,p_lock);
begin
 if exists(select 1 from public.fulfillment_provider_accounts where operator_tenant_id=p_seller) then
  perform app_private.require_pricing_cost_manager(p_seller);
 elsif not app_private.has_fulfillment_client_capability(actor,p_seller,'client.pricing.manage') then
  raise exception 'company_price_manager_required' using errcode='42501';
 end if;
 return actor;
end$$;
revoke all on function app_private.require_company_price_manager(uuid,boolean) from public,anon,authenticated,service_role;

create function app_private.company_price_rules(p_cost integer,p_rules jsonb,p_prices jsonb,p_materials boolean default false) returns jsonb
language plpgsql immutable set search_path='' as $$
declare keys text[]:=case when p_materials then array['six','twelve'] else array['single','six','ten','twelve'] end;
 k text;r jsonb;amount numeric;result jsonb:='{}';
begin
 if p_cost is null or p_cost not between 1 and 1000000000 or jsonb_typeof(p_rules) is distinct from 'object'
  or (select array_agg(key order by key) from jsonb_object_keys(p_rules) key) is distinct from (select array_agg(key order by key) from unnest(keys) key)
 then raise exception 'company_formula_invalid' using errcode='22023';end if;
 foreach k in array keys loop
  r:=p_rules->k;
  if r='null'::jsonb and p_prices->k='null'::jsonb then result:=result||jsonb_build_object(k,null);continue;end if;
  if p_prices->k='null'::jsonb or jsonb_typeof(r) is distinct from 'object'
   or (select array_agg(key order by key) from jsonb_object_keys(r) key) is distinct from array['denominator','fee_cents','numerator']
   or jsonb_typeof(r->'numerator') is distinct from 'number' or r->>'numerator' !~ '^(0|[1-9][0-9]{0,9})$'
   or jsonb_typeof(r->'denominator') is distinct from 'number' or r->>'denominator' !~ '^[1-9][0-9]{0,9}$'
   or jsonb_typeof(r->'fee_cents') is distinct from 'number' or r->>'fee_cents' !~ '^(0|[1-9][0-9]{0,9})$'
  then raise exception 'company_formula_invalid' using errcode='22023';end if;
  if (r->>'numerator')::numeric>1000000000 or (r->>'denominator')::numeric>1000000000 or (r->>'fee_cents')::numeric>1000000000 then
   raise exception 'company_formula_invalid' using errcode='22023';end if;
  amount:=round(p_cost::numeric*(r->>'numerator')::numeric/(r->>'denominator')::numeric)+(r->>'fee_cents')::numeric;
  if amount not between 1 and 1000000000 then raise exception 'company_formula_out_of_range' using errcode='22023';end if;
  result:=result||jsonb_build_object(k,amount::integer);
 end loop;
 return result;
end$$;
revoke all on function app_private.company_price_rules(integer,jsonb,jsonb,boolean) from public,anon,authenticated,service_role;

create function public.read_company_price_editor(p_seller uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare binding app_private.fulfillment_selling_price_sellers;
begin
 begin perform app_private.require_company_price_manager(p_seller);
 exception when insufficient_privilege then return jsonb_build_object('allowed',false,'seller_tenant_id',p_seller);end;
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_seller;
 return jsonb_build_object('allowed',true,'seller_tenant_id',p_seller,'book_id',binding.book_id,'binding_version',binding.version,
 'shared_master',binding.owner_tenant_id=p_seller and exists(select 1 from app_private.fulfillment_selling_price_sellers where book_id=binding.book_id and seller_tenant_id<>p_seller),
 'cost_profiles',coalesce((select jsonb_agg(jsonb_build_object('retail_index',r.retail_index,'wholesale_index',r.wholesale_index,'version',r.version,'cost_cents',r.cost_cents,'rules',r.rules) order by r.profile_key)
 from app_private.fulfillment_company_cost_profiles r where r.seller_tenant_id=p_seller),'[]'::jsonb));
end$$;
revoke all on function public.read_company_price_editor(uuid) from public,anon,service_role;
grant execute on function public.read_company_price_editor(uuid) to authenticated;

create function public.save_company_price_revision(p_seller uuid,p_book uuid,p_binding_version integer,p_request uuid,p_change jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_company_price_manager(p_seller,true);
 binding app_private.fulfillment_selling_price_sellers;book app_private.fulfillment_selling_price_books;
 profile app_private.fulfillment_company_cost_profiles;payload jsonb;replay jsonb;result jsonb;
 ri integer;wi integer;cost integer;cost_version integer;profile_key_value text;retail jsonb;wholesale jsonb;costs jsonb;
 idx integer;section text;row_old jsonb;row_new jsonb;k text;prices jsonb;rules jsonb;calculated jsonb;
 new_book uuid;new_version integer;next_binding integer;changed boolean;is_supplier boolean;
begin
 if p_book is null or p_request is null or p_binding_version is null or p_binding_version not between 1 and 2147483646
  or jsonb_typeof(p_change) is distinct from 'object' or length(p_change::text)>50000
  or (select array_agg(key order by key) from jsonb_object_keys(p_change) key) is distinct from array['behavior','cost_cents','cost_version','retail','retail_index','rules','wholesale','wholesale_index']
  or coalesce(p_change->>'behavior','') not in('recalculate','keep','manual')
 then raise exception 'company_price_edit_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('seller',p_seller,'book',p_book,'binding_version',p_binding_version,'change',p_change);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'company_price_revision',payload);
 perform app_private.require_company_price_manager(p_seller,true);
 if replay is not null then return replay;end if;
 -- Serialize revisions with shared-book forks; row locks also exclude non-editor assignments.
 perform pg_advisory_xact_lock(hashtextextended('company_price_revision',0));
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_seller for update nowait;
 if binding.book_id is distinct from p_book or binding.version<>p_binding_version then raise exception 'company_prices_changed' using errcode='40001';end if;
 perform app_private.require_company_price_manager(p_seller,true);
 select * into book from app_private.fulfillment_selling_price_books where id=p_book;
 foreach k in array array['retail_index','wholesale_index','cost_version','cost_cents'] loop
  if p_change->k='null'::jsonb and k<>'cost_version' then continue;end if;
  if jsonb_typeof(p_change->k) is distinct from 'number' or p_change->>k !~ '^(0|[1-9][0-9]{0,9})$' then raise exception 'company_price_edit_invalid' using errcode='22023';end if;
 end loop;
 ri:=(p_change->>'retail_index')::integer;wi:=(p_change->>'wholesale_index')::integer;
 cost:=(p_change->>'cost_cents')::integer;cost_version:=(p_change->>'cost_version')::integer;
 if (ri is null and wi is null) or ri not between 0 and 999 or wi not between 0 and 999 or cost not between 1 and 1000000000 or cost_version not between 0 and 2147483646
  or (p_change->>'behavior'='recalculate' and cost is null)
  or (ri is null) is distinct from (p_change->'retail'='null'::jsonb) or (wi is null) is distinct from (p_change->'wholesale'='null'::jsonb)
  or jsonb_typeof(p_change->'rules') is distinct from 'object'
  or (select array_agg(key order by key) from jsonb_object_keys(p_change->'rules') key) is distinct from array['materials','retail','tier_2','tier_3']
 then raise exception 'company_price_edit_invalid' using errcode='22023';end if;
 profile_key_value:=coalesce(ri::text,'-')||':'||coalesce(wi::text,'-');
 select * into profile from app_private.fulfillment_company_cost_profiles where seller_tenant_id=p_seller and profile_key=profile_key_value for update;
 if coalesce(profile.version,0)<>cost_version then raise exception 'company_cost_changed' using errcode='40001';end if;
 if exists(select 1 from app_private.fulfillment_company_cost_profiles where seller_tenant_id=p_seller and profile_key<>profile_key_value
  and (retail_index=ri or wholesale_index=wi)) then raise exception 'company_cost_mapping_exists' using errcode='23514';end if;
 retail:=book.retail_rows;wholesale:=book.wholesale_rows;
 foreach section in array array['retail','wholesale'] loop
  idx:=case section when 'retail' then ri else wi end;
  if idx is null then continue;end if;
  row_old:=case section when 'retail' then retail->idx else wholesale->idx end;row_new:=p_change->section;
  if row_old is null or jsonb_typeof(row_new) is distinct from 'object'
   or (select array_agg(key order by key) from jsonb_object_keys(row_new) key) is distinct from
    (case when section='retail' and row_old ? 'material_prices' then array['material_prices','name','prices','source_code','specification']
     when section='retail' then array['name','prices','source_code','specification'] else array['name','source_code','specification','tier_2','tier_3'] end)
   or row_new->'source_code' is distinct from row_old->'source_code' or row_new->'name' is distinct from row_old->'name' or row_new->'specification' is distinct from row_old->'specification'
  then raise exception 'company_product_identity_changed' using errcode='40001';end if;
  foreach k in array (case when section='retail' and row_old ? 'material_prices' then array['prices','material_prices'] when section='retail' then array['prices'] else array['tier_2','tier_3'] end) loop
   prices:=row_new->k;
   if jsonb_typeof(prices) is distinct from 'object' or
    (select array_agg(key order by key) from jsonb_object_keys(prices) key) is distinct from
      (case when k='material_prices' then array['six','twelve'] else array['single','six','ten','twelve'] end)
    or exists(select 1 from jsonb_each(prices) e where
     (e.value='null'::jsonb) is distinct from (row_old->k->e.key='null'::jsonb) or
     (e.value<>'null'::jsonb and (jsonb_typeof(e.value)<>'number' or e.value::text !~ '^[1-9][0-9]{0,9}$' or e.value::text::numeric>1000000000)))
   then raise exception 'company_pack_price_invalid' using errcode='22023';end if;
   if p_change->>'behavior'='keep' and prices is distinct from row_old->k then raise exception 'company_keep_prices_mismatch' using errcode='22023';end if;
   rules:=p_change->'rules'->(case when k='prices' then 'retail' when k='material_prices' then 'materials' else k end);
   if cost is null then
    if rules is distinct from 'null'::jsonb then raise exception 'company_cost_required' using errcode='22023';end if;
   else
    calculated:=app_private.company_price_rules(cost,rules,prices,k='material_prices');
    if calculated is distinct from prices then raise exception 'company_formula_preview_changed' using errcode='22023';end if;
    if p_change->>'behavior'='recalculate' and profile.profile_key is not null and profile.cost_cents is not null and rules is distinct from
     profile.rules->(case when k='prices' then 'retail' when k='material_prices' then 'materials' else k end)
    then raise exception 'company_saved_formula_changed' using errcode='40001';end if;
   end if;
   row_old:=jsonb_set(row_old,array[k],prices);
  end loop;
  if section='retail' then retail:=jsonb_set(retail,array[idx::text],row_old);else wholesale:=jsonb_set(wholesale,array[idx::text],row_old);end if;
 end loop;
 if (ri is null and (p_change->'rules'->'retail'<>'null'::jsonb or p_change->'rules'->'materials'<>'null'::jsonb))
  or (wi is null and (p_change->'rules'->'tier_2'<>'null'::jsonb or p_change->'rules'->'tier_3'<>'null'::jsonb)) then raise exception 'company_formula_scope_invalid' using errcode='22023';end if;
 is_supplier:=exists(select 1 from public.fulfillment_provider_accounts where operator_tenant_id=p_seller);
 costs:=case when is_supplier and binding.owner_tenant_id=p_seller then book.cost_references else '[]'::jsonb end;
 if is_supplier and ri is not null and cost is not null then
  if costs->ri is null then raise exception 'company_cost_source_missing' using errcode='23514';end if;
  costs:=jsonb_set(costs,array[ri::text,'actual_cost_ten_cents'],to_jsonb(cost));
 end if;
 changed:=retail is distinct from book.retail_rows or wholesale is distinct from book.wholesale_rows or costs is distinct from book.cost_references;
 new_book:=p_book;next_binding:=binding.version;
 if changed then
  new_book:=gen_random_uuid();select coalesce(max(version),0)+1 into new_version from app_private.fulfillment_selling_price_books where owner_tenant_id=p_seller;
  insert into app_private.fulfillment_selling_price_books(id,owner_tenant_id,version,currency,retail_rows,wholesale_rows,cost_references,source_sha256,approval_reference,approved_by)
   values(new_book,p_seller,new_version,book.currency,retail,wholesale,costs,book.source_sha256,'Authorized company price revision',actor);
  if binding.owner_tenant_id=p_seller then
   perform 1 from app_private.fulfillment_selling_price_sellers where book_id=p_book and owner_tenant_id=p_seller order by seller_tenant_id for update nowait;
   update app_private.fulfillment_selling_price_variants l set book_id=new_book,version=l.version+1,approval_reference='Authorized company price revision'
    where l.book_id=p_book and exists(select 1 from app_private.fulfillment_selling_price_sellers s where s.seller_tenant_id=l.seller_tenant_id and s.book_id=p_book and s.owner_tenant_id=p_seller);
   update app_private.fulfillment_selling_price_sellers set book_id=new_book,version=version+1,approval_reference='Authorized company price revision' where book_id=p_book and owner_tenant_id=p_seller;
   update app_private.fulfillment_client_selling_prices a set book_id=new_book,version=a.version+1,updated_by=actor,updated_at=clock_timestamp()
    where a.book_id=p_book and exists(select 1 from public.fulfillment_provider_accounts p where p.id=a.provider_id and p.operator_tenant_id=p_seller);
  else
   update app_private.fulfillment_selling_price_variants set book_id=new_book,version=version+1,approval_reference='Company-owned selling prices' where seller_tenant_id=p_seller and book_id=p_book;
   update app_private.fulfillment_selling_price_sellers set book_id=new_book,owner_tenant_id=p_seller,version=version+1,approval_reference='Company-owned selling prices' where seller_tenant_id=p_seller;
  end if;
  next_binding:=binding.version+1;
 end if;
 insert into app_private.fulfillment_company_cost_profiles(seller_tenant_id,profile_key,retail_index,wholesale_index,cost_cents,rules,version,updated_by)
 values(p_seller,profile_key_value,ri,wi,cost,p_change->'rules',cost_version+1,actor)
 on conflict(seller_tenant_id,profile_key) do update set cost_cents=excluded.cost_cents,rules=excluded.rules,version=excluded.version,updated_by=actor,updated_at=clock_timestamp();
 result:=jsonb_build_object('seller_tenant_id',p_seller,'actor_user_id',actor,'request_id',p_request,'previous_book_id',p_book,'book_id',new_book,'binding_version',next_binding,'cost_version',cost_version+1,
  'invoices_changed',false,'stock_changed',false,'payments_changed',false,'change',p_change);
 insert into app_private.fulfillment_selling_price_events(actor_user_id,request_id,owner_tenant_id,event_kind,payload,result)
  values(actor,p_request,p_seller,'company_price_revision',payload,result);
 return app_private.finish_fulfillment_access_request(actor,p_request,'company_price_revision',payload,result);
exception when lock_not_available then raise exception 'company_prices_busy' using errcode='40001';end$$;
revoke all on function public.save_company_price_revision(uuid,uuid,integer,uuid,jsonb) from public,anon,service_role;
grant execute on function public.save_company_price_revision(uuid,uuid,integer,uuid,jsonb) to authenticated;
commit;
