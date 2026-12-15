-- Immutable prospective quotes, separate from orders, invoices and stock.
begin;
create function app_private.company_quote_actor_available(p_actor uuid,p_tenant uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u join public.tenants t on t.id=p_tenant where u.id=p_actor and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()) and t.status='active' and t.deleted_at is null)
 and app_private.client_workspace_available(p_tenant) and (
  exists(select 1 from public.fulfillment_provider_accounts p join public.fulfillment_provider_members m on m.provider_id=p.id join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled' where p.operator_tenant_id=p_tenant and p.status='active' and m.user_id=p_actor and m.status='active' and m.role='provider_manager')
  or app_private.has_fulfillment_client_capability(p_actor,p_tenant,'client.sales.create') or app_private.has_fulfillment_client_capability(p_actor,p_tenant,'client.pricing.manage'));
$$;
revoke all on function app_private.company_quote_actor_available(uuid,uuid) from public,anon,authenticated,service_role;
create function app_private.require_company_quote_actor(p_tenant uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();begin if not app_private.company_quote_actor_available(actor,p_tenant) then raise exception 'company_quote_access_denied' using errcode='42501';end if;return actor;end$$;
revoke all on function app_private.require_company_quote_actor(uuid) from public,anon,authenticated,service_role;
create table app_private.fulfillment_client_quotes(id uuid primary key default gen_random_uuid(),tenant_id uuid not null references public.tenants(id),actor_user_id uuid not null,request_id uuid not null,quote_number text not null,source_book_id uuid not null references app_private.fulfillment_selling_price_books(id),source_binding_version integer not null,price_mode text not null check(price_mode in ('retail','tier_2')),customer_name text not null,customer_email text,notes text not null,lines jsonb not null,subtotal_cents integer not null check(subtotal_cents>0),request_payload jsonb not null,result jsonb not null,created_at timestamptz not null default clock_timestamp(),unique(actor_user_id,request_id),unique(tenant_id,quote_number));
alter table app_private.fulfillment_client_quotes enable row level security;
revoke all on app_private.fulfillment_client_quotes from public,anon,authenticated,service_role;
create index company_quotes_history on app_private.fulfillment_client_quotes(tenant_id,created_at desc,id desc);
create trigger protect_client_quote before update or delete on app_private.fulfillment_client_quotes for each row execute function app_private.reject_fulfillment_immutable_change();
create function public.create_fulfillment_client_quote(p_tenant uuid,p_book uuid,p_version integer,p_mode text,p_request uuid,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_company_quote_actor(p_tenant);binding app_private.fulfillment_selling_price_sellers;book app_private.fulfillment_selling_price_books;payload jsonb;prior app_private.fulfillment_client_quotes;line jsonb;source_row jsonb;lines jsonb:='[]';idx integer;n integer;qty integer;each integer;original integer;total bigint:=0;key text;quote_id uuid:=gen_random_uuid();number text;stamp timestamptz:=clock_timestamp();result jsonb;company text;
begin
 if p_book is null or p_version is null or p_version not between 1 and 2147483646 or p_request is null or p_mode is null or p_mode not in ('retail','tier_2') or jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text)>50000 or (select array_agg(k order by k) from jsonb_object_keys(p_data) k) is distinct from array['customer_email','customer_name','lines','notes','reviewed'] or p_data->'reviewed' is distinct from 'true'::jsonb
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
 for line in select value from jsonb_array_elements(p_data->'lines') loop
  if jsonb_typeof(line) is distinct from 'object' or (select array_agg(k order by k) from jsonb_object_keys(line) k) is distinct from array['quantity','source_index','unit_price_cents','units_per_pack'] or jsonb_typeof(line->'source_index') is distinct from 'number' or line->>'source_index'!~'^(0|[1-9][0-9]{0,2})$' or jsonb_typeof(line->'units_per_pack') is distinct from 'number' or line->>'units_per_pack'!~'^(1|6|10|12)$' or jsonb_typeof(line->'quantity') is distinct from 'number' or line->>'quantity'!~'^[1-9][0-9]{0,3}$' or jsonb_typeof(line->'unit_price_cents') is distinct from 'number' or line->>'unit_price_cents'!~'^[1-9][0-9]{0,8}$' or (line->>'unit_price_cents')::bigint>100000000 then raise exception 'client_quote_line_invalid' using errcode='22023';end if;
  idx:=(line->>'source_index')::integer;n:=(line->>'units_per_pack')::integer;qty:=(line->>'quantity')::integer;each:=(line->>'unit_price_cents')::integer;source_row:=case when p_mode='retail' then book.retail_rows->idx else book.wholesale_rows->idx end;key:=case n when 1 then 'single' when 6 then 'six' when 10 then 'ten' when 12 then 'twelve' end;
  original:=case when p_mode='retail' then (source_row->'prices'->>key)::integer else (source_row->'tier_2'->>key)::integer end;
  if source_row is null or coalesce(source_row->>'catalog_status','active')<>'active' or original is null or original<=0 then raise exception 'client_quote_product_unavailable' using errcode='23514';end if;
  total:=total+each::bigint*qty;if total>2000000000 then raise exception 'client_quote_total_limit' using errcode='22023';end if;
  lines:=lines||jsonb_build_array(jsonb_build_object('source_index',idx,'source_code',source_row->>'source_code','name',source_row->>'name','specification',source_row->>'specification','units_per_pack',n,'quantity',qty,'unit_price_cents',each,'approved_unit_price_cents',original,'line_total_cents',each::bigint*qty));
 end loop;
 select name into company from public.tenants where id=p_tenant;number:='Q-'||to_char(stamp at time zone 'America/Chicago','YYYYMMDD')||'-'||upper(substr(replace(quote_id::text,'-',''),1,12));
 result:=jsonb_build_object('id',quote_id,'tenant_id',p_tenant,'actor_user_id',actor,'request_id',p_request,'quote_number',number,'company_name',company,'book_id',p_book,'binding_version',p_version,'price_mode',p_mode,'customer_name',p_data->>'customer_name','customer_email',p_data->'customer_email','notes',p_data->>'notes','lines',lines,'subtotal_cents',total,'currency','USD','created_at',stamp,'is_invoice',false,'stock_reserved',false,'payments_changed',false);
 insert into app_private.fulfillment_client_quotes(id,tenant_id,actor_user_id,request_id,quote_number,source_book_id,source_binding_version,price_mode,customer_name,customer_email,notes,lines,subtotal_cents,request_payload,result,created_at) values(quote_id,p_tenant,actor,p_request,number,p_book,p_version,p_mode,p_data->>'customer_name',p_data->>'customer_email',p_data->>'notes',lines,total,payload,result,stamp);
 return result;
exception when lock_not_available then raise exception 'client_quote_busy' using errcode='40001';end$$;
revoke all on function public.create_fulfillment_client_quote(uuid,uuid,integer,text,uuid,jsonb) from public,anon,service_role;
grant execute on function public.create_fulfillment_client_quote(uuid,uuid,integer,text,uuid,jsonb) to authenticated;
create function public.read_fulfillment_client_quote(p_tenant uuid,p_quote uuid,p_request uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_company_quote_actor(p_tenant);result jsonb;begin
 if (p_quote is null)=(p_request is null) then raise exception 'client_quote_lookup_invalid' using errcode='22023';end if;
 select q.result into result from app_private.fulfillment_client_quotes q where q.tenant_id=p_tenant and ((p_quote is not null and q.id=p_quote) or (p_request is not null and q.request_id=p_request and q.actor_user_id=actor));return result;end$$;
revoke all on function public.read_fulfillment_client_quote(uuid,uuid,uuid) from public,anon,service_role;
grant execute on function public.read_fulfillment_client_quote(uuid,uuid,uuid) to authenticated;
create function public.list_fulfillment_client_quotes(p_tenant uuid,p_before timestamptz default null,p_before_id uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
begin perform app_private.require_company_quote_actor(p_tenant);if (p_before is null)<>(p_before_id is null) then raise exception 'client_quote_cursor_invalid' using errcode='22023';end if;return (select coalesce(jsonb_agg(q.result order by q.created_at desc,q.id desc),'[]'::jsonb) from (select result,created_at,id from app_private.fulfillment_client_quotes where tenant_id=p_tenant and (p_before is null or (created_at,id)<(p_before,p_before_id)) order by created_at desc,id desc limit 51) q);end$$;
revoke all on function public.list_fulfillment_client_quotes(uuid,timestamptz,uuid) from public,anon,service_role;
grant execute on function public.list_fulfillment_client_quotes(uuid,timestamptz,uuid) to authenticated;
create function public.read_fulfillment_client_quote_setup(p_tenant uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_company_quote_actor(p_tenant);s app_private.fulfillment_selling_price_sellers;b app_private.fulfillment_selling_price_books;
begin perform app_private.require_selling_price_staff(p_tenant,false);select * into s from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_tenant and status='active';if s.book_id is null then raise exception 'company_quote_prices_required' using errcode='23514';end if;select * into b from app_private.fulfillment_selling_price_books where id=s.book_id;return jsonb_build_object('tenant_id',p_tenant,'book_id',b.id,'binding_version',s.version,'retail_rows',b.retail_rows,'wholesale_rows',b.wholesale_rows);end$$;
revoke all on function public.read_fulfillment_client_quote_setup(uuid) from public,anon,service_role;grant execute on function public.read_fulfillment_client_quote_setup(uuid) to authenticated;
commit;


