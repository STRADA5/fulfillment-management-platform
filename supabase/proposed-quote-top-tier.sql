-- Top Tier quoting uses an explicitly authorized named sheet, not a Tier 3 alias.
begin;
-- Refuse an unexpected predecessor; hashes are recorded by the offline rehearsal.
do $guard$ declare expected jsonb:='{"setup":"968c730c5f2b04ebe4e5ff5c3e99febd","create":"9e941bfb2afe19b496dff0e97461fef2"}';begin
 if md5(pg_get_functiondef('public.create_fulfillment_client_quote(uuid,uuid,integer,text,uuid,jsonb)'::regprocedure))<>(expected->>'create') or md5(pg_get_functiondef('public.read_fulfillment_client_quote_setup(uuid)'::regprocedure))<>(expected->>'setup') then raise exception 'quote_top_tier_predecessor_changed';end if;
end $guard$;
alter table app_private.fulfillment_client_quotes drop constraint fulfillment_client_quotes_price_mode_check;
alter table app_private.fulfillment_client_quotes add constraint fulfillment_client_quotes_price_mode_check check(price_mode in('retail','tier_2','top_tier'));
create function app_private.company_quote_top_tier_source(p_tenant uuid) returns uuid language plpgsql stable security definer set search_path='' as $$
declare owners uuid[];begin
 if exists(select 1 from public.tenants t join app_private.fulfillment_selling_price_sellers b on b.seller_tenant_id=t.id and b.owner_tenant_id=t.id and b.status='active' join app_private.fulfillment_named_price_sheets n on n.owner_tenant_id=t.id and n.plan_key='top-tier' where t.id=p_tenant and t.status='active' and t.deleted_at is null) then return p_tenant;end if;
 select array_agg(distinct source.source_tenant_id) into owners from app_private.fulfillment_provider_price_sources source
 join public.fulfillment_provider_accounts p on p.id=source.provider_id and p.operator_tenant_id=p_tenant and p.status='active'
 join public.fulfillment_provider_services service on service.provider_id=p.id and service.service_key='fulfillment' and service.status='enabled'
 join public.tenants t on t.id=source.source_tenant_id and t.status='active' and t.deleted_at is null
 join app_private.fulfillment_selling_price_sellers b on b.seller_tenant_id=t.id and b.owner_tenant_id=t.id and b.status='active'
 where exists(select 1 from app_private.fulfillment_named_price_sheets n where n.owner_tenant_id=t.id and n.plan_key='top-tier');
 if cardinality(owners)=1 then return owners[1];end if;return null;
end$$;
revoke all on function app_private.company_quote_top_tier_source(uuid) from public,anon,authenticated,service_role;
create function app_private.company_quote_top_tier_rows(p_owner uuid,p_version integer) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(r.value||jsonb_build_object('catalog_status',case when exists(
 select 1 from app_private.fulfillment_selling_price_sellers b join app_private.fulfillment_selling_price_books book on book.id=b.book_id cross join lateral jsonb_array_elements(book.wholesale_rows) old
 where b.seller_tenant_id=p_owner and b.owner_tenant_id=p_owner and b.status='active' and old->>'catalog_status'='removed' and old->>'source_code'=r.value->>'source_code' and old->>'specification'=r.value->>'specification') then 'removed' else 'active' end) order by r.ordinality),'[]'::jsonb)
 from app_private.fulfillment_named_price_sheets n cross join lateral jsonb_array_elements(n.rows) with ordinality r where n.owner_tenant_id=p_owner and n.plan_key='top-tier' and n.version=p_version;
$$;
revoke all on function app_private.company_quote_top_tier_rows(uuid,integer) from public,anon,authenticated,service_role;
create or replace function public.create_fulfillment_client_quote(p_tenant uuid,p_book uuid,p_version integer,p_mode text,p_request uuid,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare named_owner uuid;named_sheet app_private.fulfillment_named_price_sheets;named_ref jsonb;named_rows jsonb;source_binding app_private.fulfillment_selling_price_sellers;actor uuid:=app_private.require_company_quote_actor(p_tenant);binding app_private.fulfillment_selling_price_sellers;book app_private.fulfillment_selling_price_books;payload jsonb;prior app_private.fulfillment_client_quotes;line jsonb;source_row jsonb;lines jsonb:='[]';idx integer;n integer;qty integer;each integer;original integer;total bigint:=0;key text;quote_id uuid:=gen_random_uuid();number text;stamp timestamptz:=clock_timestamp();result jsonb;company text;
begin
 if p_book is null or p_version is null or p_version not between 1 and 2147483646 or p_request is null or p_mode is null or p_mode not in ('retail','tier_2','top_tier') or jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text)>50000 or (select array_agg(k order by k) from jsonb_object_keys(p_data) k) is distinct from (case when p_mode='top_tier' then array['customer_email','customer_name','lines','named_sheet','notes','reviewed'] else array['customer_email','customer_name','lines','notes','reviewed'] end) or p_data->'reviewed' is distinct from 'true'::jsonb
 or jsonb_typeof(p_data->'customer_name') is distinct from 'string' or length(p_data->>'customer_name') not between 2 and 120 or p_data->>'customer_name'<>btrim(p_data->>'customer_name') or p_data->>'customer_name'~'[[:cntrl:]]'
 or (p_data->'customer_email'<>'null'::jsonb and (jsonb_typeof(p_data->'customer_email') is distinct from 'string' or length(p_data->>'customer_email')>254 or p_data->>'customer_email'<>lower(btrim(p_data->>'customer_email')) or p_data->>'customer_email'!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'))
 or jsonb_typeof(p_data->'notes') is distinct from 'string' or length(p_data->>'notes')>2000 or (p_data->>'notes')~'[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]'
 or jsonb_typeof(p_data->'lines') is distinct from 'array' or jsonb_array_length(p_data->'lines') not between 1 and 50 then raise exception 'client_quote_input_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('tenant',p_tenant,'book',p_book,'version',p_version,'mode',p_mode,'data',p_data);
 if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,7651)) then raise exception 'client_quote_busy' using errcode='40001';end if;
 select * into prior from app_private.fulfillment_client_quotes where actor_user_id=actor and request_id=p_request;
 if found then if prior.request_payload is distinct from payload then raise exception 'client_quote_request_conflict' using errcode='23505';end if;return prior.result;end if;
 perform app_private.require_selling_price_staff(p_tenant,true);
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_tenant for share nowait;
 if binding.status is distinct from 'active' or binding.book_id is distinct from p_book or binding.version is distinct from p_version then raise exception 'client_quote_prices_changed' using errcode='40001';end if;
 select * into book from app_private.fulfillment_selling_price_books where id=p_book;
 if p_mode='top_tier' then
  named_owner:=app_private.company_quote_top_tier_source(p_tenant);
  if named_owner is null then raise exception 'top_tier_quote_unavailable' using errcode='42501';end if;
  select * into source_binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=named_owner and owner_tenant_id=named_owner and status='active' for share nowait;
  select * into named_sheet from app_private.fulfillment_named_price_sheets where owner_tenant_id=named_owner and plan_key='top-tier' order by version desc limit 1 for share nowait;
  named_ref:=jsonb_build_object('owner_tenant_id',named_owner,'plan_key','top-tier','version',named_sheet.version,'source_sha256',named_sheet.source_sha256);
  if source_binding.book_id is null or named_sheet.version is null or p_data->'named_sheet' is distinct from named_ref then raise exception 'top_tier_quote_changed' using errcode='40001';end if;
  named_rows:=app_private.company_quote_top_tier_rows(named_owner,named_sheet.version);
 end if;
 for line in select value from jsonb_array_elements(p_data->'lines') loop
  if jsonb_typeof(line) is distinct from 'object' or (select array_agg(k order by k) from jsonb_object_keys(line) k) is distinct from array['quantity','source_index','unit_price_cents','units_per_pack'] or jsonb_typeof(line->'source_index') is distinct from 'number' or line->>'source_index'!~'^(0|[1-9][0-9]{0,2})$' or jsonb_typeof(line->'units_per_pack') is distinct from 'number' or line->>'units_per_pack'!~'^(1|6|10|12)$' or jsonb_typeof(line->'quantity') is distinct from 'number' or line->>'quantity'!~'^[1-9][0-9]{0,3}$' or jsonb_typeof(line->'unit_price_cents') is distinct from 'number' or line->>'unit_price_cents'!~'^[1-9][0-9]{0,8}$' or (line->>'unit_price_cents')::bigint>100000000 then raise exception 'client_quote_line_invalid' using errcode='22023';end if;
  idx:=(line->>'source_index')::integer;n:=(line->>'units_per_pack')::integer;qty:=(line->>'quantity')::integer;each:=(line->>'unit_price_cents')::integer;source_row:=case when p_mode='top_tier' then named_rows->idx when p_mode='retail' then book.retail_rows->idx else book.wholesale_rows->idx end;key:=case n when 1 then 'single' when 6 then 'six' when 10 then 'ten' when 12 then 'twelve' end;
  original:=case when p_mode in('retail','top_tier') then (source_row->'prices'->>key)::integer else (source_row->'tier_2'->>key)::integer end;
  if source_row is null or coalesce(source_row->>'catalog_status','active')<>'active' or original is null or original<=0 then raise exception 'client_quote_product_unavailable' using errcode='23514';end if;
  total:=total+each::bigint*qty;if total>2000000000 then raise exception 'client_quote_total_limit' using errcode='22023';end if;
  lines:=lines||jsonb_build_array(jsonb_build_object('source_index',idx,'source_code',source_row->>'source_code','name',source_row->>'name','specification',source_row->>'specification','units_per_pack',n,'quantity',qty,'unit_price_cents',each,'approved_unit_price_cents',original,'line_total_cents',each::bigint*qty));
 end loop;
 select name into company from public.tenants where id=p_tenant;number:='Q-'||to_char(stamp at time zone 'America/Chicago','YYYYMMDD')||'-'||upper(substr(replace(quote_id::text,'-',''),1,12));
 result:=jsonb_build_object('id',quote_id,'tenant_id',p_tenant,'actor_user_id',actor,'request_id',p_request,'quote_number',number,'company_name',company,'book_id',p_book,'binding_version',p_version,'price_mode',p_mode,'customer_name',p_data->>'customer_name','customer_email',p_data->'customer_email','notes',p_data->>'notes','lines',lines,'subtotal_cents',total,'currency','USD','created_at',stamp,'is_invoice',false,'stock_reserved',false,'payments_changed',false);
 if p_mode='top_tier' then result:=result||jsonb_build_object('named_sheet',named_ref);end if;
 insert into app_private.fulfillment_client_quotes(id,tenant_id,actor_user_id,request_id,quote_number,source_book_id,source_binding_version,price_mode,customer_name,customer_email,notes,lines,subtotal_cents,request_payload,result,created_at) values(quote_id,p_tenant,actor,p_request,number,p_book,p_version,p_mode,p_data->>'customer_name',p_data->>'customer_email',p_data->>'notes',lines,total,payload,result,stamp);
 return result;
exception when lock_not_available then raise exception 'client_quote_busy' using errcode='40001';end$$;
create or replace function public.read_fulfillment_client_quote_setup(p_tenant uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_company_quote_actor(p_tenant);s app_private.fulfillment_selling_price_sellers;b app_private.fulfillment_selling_price_books;named_owner uuid;n app_private.fulfillment_named_price_sheets;top_tier jsonb;begin
 select * into s from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_tenant and status='active';if s.book_id is null then raise exception 'company_quote_prices_required' using errcode='23514';end if;
 if not exists(select 1 from public.tenants t where t.id=s.owner_tenant_id and t.status='active' and t.deleted_at is null) or (s.owner_tenant_id<>p_tenant and not exists(select 1 from public.fulfillment_provider_accounts p join public.fulfillment_provider_services service on service.provider_id=p.id and service.service_key='fulfillment' and service.status='enabled' where p.operator_tenant_id=s.owner_tenant_id and p.status='active')) then raise exception 'company_quote_access_denied' using errcode='42501';end if;
 select * into b from app_private.fulfillment_selling_price_books where id=s.book_id;named_owner:=app_private.company_quote_top_tier_source(p_tenant);
 if named_owner is not null then select * into n from app_private.fulfillment_named_price_sheets where owner_tenant_id=named_owner and plan_key='top-tier' order by version desc limit 1;
  if n.version is not null then top_tier:=jsonb_build_object('reference',jsonb_build_object('owner_tenant_id',named_owner,'plan_key','top-tier','version',n.version,'source_sha256',n.source_sha256),'rows',app_private.company_quote_top_tier_rows(named_owner,n.version));end if;end if;
 return jsonb_build_object('tenant_id',p_tenant,'book_id',b.id,'binding_version',s.version,'retail_rows',b.retail_rows,'wholesale_rows',b.wholesale_rows,'top_tier',top_tier);
end$$;
commit;
