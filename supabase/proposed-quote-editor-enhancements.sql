-- Quote editor candidate: contacts, discounts/shipping, immutable revisions and recoverable deletion.
-- Local only until all release checks pass. No Auth provisioning, stock or payments.
begin;
do $guard$ begin
 if md5(pg_get_functiondef('public.create_fulfillment_client_quote(uuid,uuid,integer,text,uuid,jsonb)'::regprocedure))<>'44885004b42b8090043cdda0c0834c3b' then raise exception 'quote_editor_predecessor_changed';end if;
end $guard$;

create table app_private.fulfillment_quote_editor_configuration(singleton boolean primary key default true check(singleton),simple_numbers_enabled boolean not null default false);
insert into app_private.fulfillment_quote_editor_configuration(singleton,simple_numbers_enabled)values(true,false);
alter table app_private.fulfillment_quote_editor_configuration enable row level security;
revoke all on app_private.fulfillment_quote_editor_configuration from public,anon,authenticated,service_role;

create sequence app_private.fulfillment_quote_number_sequence as bigint start with 1 minvalue 1 maxvalue 99999999 no cycle;
revoke all on sequence app_private.fulfillment_quote_number_sequence from public,anon,authenticated,service_role;

create table app_private.fulfillment_quote_contacts(
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null references public.tenants(id),
 name text not null check(length(name) between 2 and 120),email text not null check(length(email) between 3 and 254 and email=lower(btrim(email))),
 version integer not null default 1 check(version>0),updated_at timestamptz not null default clock_timestamp(),
 unique(tenant_id,email)
);
create table app_private.fulfillment_quote_contact_events(
 contact_id uuid not null references app_private.fulfillment_quote_contacts(id),version integer not null,
 tenant_id uuid not null references public.tenants(id),actor_user_id uuid not null references auth.users(id),
 name text not null,email text not null,created_at timestamptz not null default clock_timestamp(),primary key(contact_id,version)
);
create table app_private.fulfillment_quote_revisions(
 tenant_id uuid not null references public.tenants(id),previous_quote_id uuid primary key references app_private.fulfillment_client_quotes(id),
 next_quote_id uuid not null unique references app_private.fulfillment_client_quotes(id),actor_user_id uuid not null references auth.users(id),
 created_at timestamptz not null default clock_timestamp(),check(previous_quote_id<>next_quote_id)
);
create table app_private.fulfillment_quote_visibility_events(
 id uuid primary key default gen_random_uuid(),tenant_id uuid not null references public.tenants(id),quote_id uuid not null references app_private.fulfillment_client_quotes(id),
 version integer not null check(version>0),deleted boolean not null,actor_user_id uuid not null references auth.users(id),request_id uuid not null,
 created_at timestamptz not null default clock_timestamp(),unique(quote_id,version),unique(actor_user_id,request_id)
);
alter table app_private.fulfillment_quote_contacts enable row level security;
alter table app_private.fulfillment_quote_contact_events enable row level security;
alter table app_private.fulfillment_quote_revisions enable row level security;
alter table app_private.fulfillment_quote_visibility_events enable row level security;
revoke all on app_private.fulfillment_quote_contacts,app_private.fulfillment_quote_contact_events,app_private.fulfillment_quote_revisions,app_private.fulfillment_quote_visibility_events from public,anon,authenticated,service_role;
create trigger protect_quote_contact_event before update or delete on app_private.fulfillment_quote_contact_events for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger protect_quote_revision before update or delete on app_private.fulfillment_quote_revisions for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger protect_quote_visibility_event before update or delete on app_private.fulfillment_quote_visibility_events for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.record_quote_contact(p_tenant uuid,p_actor uuid,p_name text,p_email text)returns jsonb
language plpgsql security definer set search_path='' as $f$
declare card app_private.fulfillment_quote_contacts;changed boolean:=false;
begin
 if p_name is null or length(p_name)not between 2 and 120 or p_name<>btrim(p_name) or p_name~'[[:cntrl:]]'
 or p_email is null or length(p_email)>254 or p_email<>lower(btrim(p_email)) or p_email!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'quote_contact_invalid'using errcode='22023';end if;
 if not pg_try_advisory_xact_lock(hashtextextended('quote-contact:'||p_tenant::text||':'||p_email,0))then raise exception 'quote_contact_busy'using errcode='40001';end if;
 select * into card from app_private.fulfillment_quote_contacts where tenant_id=p_tenant and email=p_email for update;
 if not found then insert into app_private.fulfillment_quote_contacts(tenant_id,name,email)values(p_tenant,p_name,p_email)returning * into card;changed:=true;
 elsif card.name<>p_name then update app_private.fulfillment_quote_contacts set name=p_name,version=version+1,updated_at=clock_timestamp()where id=card.id returning * into card;changed:=true;end if;
 if changed then insert into app_private.fulfillment_quote_contact_events(contact_id,version,tenant_id,actor_user_id,name,email)values(card.id,card.version,p_tenant,p_actor,card.name,card.email);end if;
 return jsonb_build_object('id',card.id,'tenant_id',p_tenant,'name',card.name,'email',card.email);
end$f$;
revoke all on function app_private.record_quote_contact(uuid,uuid,text,text)from public,anon,authenticated,service_role;

create function public.save_fulfillment_quote_contact(p_tenant uuid,p_request uuid,p_name text,p_email text)returns jsonb
language plpgsql security definer set search_path='' as $f$
declare actor uuid:=app_private.require_company_quote_actor(p_tenant);payload jsonb;prior jsonb;result jsonb;
begin
 if p_request is null then raise exception 'quote_contact_request_required'using errcode='22023';end if;
 perform app_private.require_selling_price_staff(p_tenant,true);
 payload:=jsonb_build_object('tenant',p_tenant,'name',p_name,'email',p_email);
 prior:=app_private.begin_fulfillment_access_request(actor,p_request,'save_quote_contact',payload);if prior is not null then return prior;end if;
 result:=jsonb_build_object('tenant_id',p_tenant,'request_id',p_request,'contact',app_private.record_quote_contact(p_tenant,actor,p_name,p_email));
 return app_private.finish_fulfillment_access_request(actor,p_request,'save_quote_contact',payload,result);
end$f$;
revoke all on function public.save_fulfillment_quote_contact(uuid,uuid,text,text)from public,anon,service_role;
grant execute on function public.save_fulfillment_quote_contact(uuid,uuid,text,text)to authenticated;

create function public.search_fulfillment_quote_contacts(p_tenant uuid,p_query text)returns jsonb
language plpgsql stable security definer set search_path='' as $f$
declare actor uuid:=app_private.require_company_quote_actor(p_tenant);term text:=lower(btrim(p_query));result jsonb;
begin
 if term is null or length(term)not between 2 and 254 or term~'[[:cntrl:]]' then raise exception 'quote_contact_search_invalid'using errcode='22023';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'tenant_id',p_tenant,'name',name,'email',email)order by name,email),'[]'::jsonb)into result from(
  select * from(
   select distinct on(email)id,name,email,stamp from(
    select c.id,c.name,c.email,c.updated_at as stamp,0 as priority from app_private.fulfillment_quote_contacts c where c.tenant_id=p_tenant
    union all select q.id,q.customer_name,lower(btrim(q.customer_email)),q.created_at,1 from app_private.fulfillment_client_quotes q where q.tenant_id=p_tenant and q.customer_email is not null
   )all_contacts order by email,priority,stamp desc
  )current_contacts where strpos(lower(name),term)>0 or strpos(email,term)>0 order by name,email limit 10
 )matches;
 return jsonb_build_object('tenant_id',p_tenant,'contacts',result);
end$f$;
revoke all on function public.search_fulfillment_quote_contacts(uuid,text)from public,anon,service_role;
grant execute on function public.search_fulfillment_quote_contacts(uuid,text)to authenticated;

create function app_private.quote_is_deleted(p_tenant uuid,p_quote uuid)returns boolean
language sql stable security definer set search_path='' as $f$
 select coalesce((select deleted from app_private.fulfillment_quote_visibility_events where tenant_id=p_tenant and quote_id=p_quote order by version desc limit 1),false)
$f$;
revoke all on function app_private.quote_is_deleted(uuid,uuid)from public,anon,authenticated,service_role;

create function app_private.require_quote_editor(p_tenant uuid,p_quote uuid)returns uuid
language plpgsql security definer set search_path='' as $f$
declare actor uuid:=app_private.require_company_quote_actor(p_tenant);q app_private.fulfillment_client_quotes;
begin
 select * into q from app_private.fulfillment_client_quotes where tenant_id=p_tenant and id=p_quote;
 if q.id is null then raise exception 'quote_not_available'using errcode='42501';end if;
 if q.actor_user_id<>actor and not app_private.has_fulfillment_client_capability(actor,p_tenant,'client.pricing.manage') and not exists(
 select 1 from public.fulfillment_provider_accounts p join public.fulfillment_provider_members m on m.provider_id=p.id where p.operator_tenant_id=p_tenant and p.status='active' and m.user_id=actor and m.status='active' and m.role='provider_manager'
 )then raise exception 'quote_editor_required'using errcode='42501';end if;
 return actor;
end$f$;
revoke all on function app_private.require_quote_editor(uuid,uuid)from public,anon,authenticated,service_role;

create function public.set_fulfillment_quote_deleted(p_tenant uuid,p_quote uuid,p_deleted boolean,p_expected_version integer,p_request uuid)returns jsonb
language plpgsql security definer set search_path='' as $f$
declare actor uuid:=app_private.require_quote_editor(p_tenant,p_quote);current_version integer;payload jsonb;prior jsonb;result jsonb;
begin
 if p_deleted is null or p_expected_version is null or p_expected_version<0 or p_request is null then raise exception 'quote_visibility_invalid'using errcode='22023';end if;
 perform app_private.require_selling_price_staff(p_tenant,true);
 perform 1 from app_private.fulfillment_client_quotes where id=p_quote and tenant_id=p_tenant for update nowait;
 payload:=jsonb_build_object('tenant',p_tenant,'quote',p_quote,'deleted',p_deleted,'version',p_expected_version);
 prior:=app_private.begin_fulfillment_access_request(actor,p_request,'quote_visibility',payload);if prior is not null then return prior;end if;
 select coalesce(max(version),0)into current_version from app_private.fulfillment_quote_visibility_events where tenant_id=p_tenant and quote_id=p_quote;
 if current_version<>p_expected_version then raise exception 'quote_visibility_changed'using errcode='40001';end if;
 insert into app_private.fulfillment_quote_visibility_events(tenant_id,quote_id,version,deleted,actor_user_id,request_id)values(p_tenant,p_quote,current_version+1,p_deleted,actor,p_request);
 result:=jsonb_build_object('tenant_id',p_tenant,'quote_id',p_quote,'deleted',p_deleted,'version',current_version+1,'request_id',p_request);
 return app_private.finish_fulfillment_access_request(actor,p_request,'quote_visibility',payload,result);
exception when lock_not_available then raise exception 'quote_visibility_busy'using errcode='40001';end$f$;
revoke all on function public.set_fulfillment_quote_deleted(uuid,uuid,boolean,integer,uuid)from public,anon,service_role;
grant execute on function public.set_fulfillment_quote_deleted(uuid,uuid,boolean,integer,uuid)to authenticated;

create function public.read_fulfillment_quote_lifecycle(p_tenant uuid,p_quote uuid)returns jsonb
language plpgsql stable security definer set search_path='' as $f$
begin
 perform app_private.require_company_quote_actor(p_tenant);
 if not exists(select 1 from app_private.fulfillment_client_quotes where tenant_id=p_tenant and id=p_quote)then raise exception 'quote_not_available'using errcode='42501';end if;
 return jsonb_build_object('tenant_id',p_tenant,'quote_id',p_quote,'deleted',app_private.quote_is_deleted(p_tenant,p_quote),'visibility_version',coalesce((select max(version)from app_private.fulfillment_quote_visibility_events where tenant_id=p_tenant and quote_id=p_quote),0),'previous_quote_id',(select previous_quote_id from app_private.fulfillment_quote_revisions where tenant_id=p_tenant and next_quote_id=p_quote),'next_quote_id',(select next_quote_id from app_private.fulfillment_quote_revisions where tenant_id=p_tenant and previous_quote_id=p_quote));
end$f$;
revoke all on function public.read_fulfillment_quote_lifecycle(uuid,uuid)from public,anon,service_role;
grant execute on function public.read_fulfillment_quote_lifecycle(uuid,uuid)to authenticated;
-- The guarded quote-save definition and filtered list functions are appended by the build script.

CREATE OR REPLACE FUNCTION public.create_fulfillment_client_quote(p_tenant uuid, p_book uuid, p_version integer, p_mode text, p_request uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare named_owner uuid;named_sheet app_private.fulfillment_named_price_sheets;named_ref jsonb;named_rows jsonb;source_binding app_private.fulfillment_selling_price_sellers;actor uuid:=app_private.require_company_quote_actor(p_tenant);binding app_private.fulfillment_selling_price_sellers;book app_private.fulfillment_selling_price_books;payload jsonb;prior app_private.fulfillment_client_quotes;line jsonb;source_row jsonb;lines jsonb:='[]';idx integer;n integer;qty integer;each integer;original integer;total bigint:=0;key text;quote_id uuid:=gen_random_uuid();number text;stamp timestamptz:=clock_timestamp();result jsonb;company text;discount_value jsonb;deduction integer:=0;shipping_value integer:=0;extra_value integer:=0;quote_total bigint;replaced uuid;
begin
 if p_book is null or p_version is null or p_version not between 1 and 2147483646 or p_request is null or p_mode is null or p_mode not in ('retail','tier_2','top_tier') or jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text)>50000 or (select array_agg(k order by k) from jsonb_object_keys(p_data-array['discount','shipping','shipping_extra_cents','replaces_quote_id']::text[]) k) is distinct from (case when p_mode='top_tier' then array['customer_email','customer_name','lines','named_sheet','notes','reviewed'] else array['customer_email','customer_name','lines','notes','reviewed'] end) or p_data->'reviewed' is distinct from 'true'::jsonb
 or jsonb_typeof(p_data->'customer_name') is distinct from 'string' or length(p_data->>'customer_name') not between 2 and 120 or p_data->>'customer_name'<>btrim(p_data->>'customer_name') or p_data->>'customer_name'~'[[:cntrl:]]'
 or (p_data->'customer_email'<>'null'::jsonb and (jsonb_typeof(p_data->'customer_email') is distinct from 'string' or length(p_data->>'customer_email')>254 or p_data->>'customer_email'<>lower(btrim(p_data->>'customer_email')) or p_data->>'customer_email'!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'))
 or jsonb_typeof(p_data->'notes') is distinct from 'string' or length(p_data->>'notes')>2000 or (p_data->>'notes')~'[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]'
 or jsonb_typeof(p_data->'lines') is distinct from 'array' or jsonb_array_length(p_data->'lines') not between 1 and 50 then raise exception 'client_quote_input_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('tenant',p_tenant,'book',p_book,'version',p_version,'mode',p_mode,'data',p_data);
 if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,7651)) then raise exception 'client_quote_busy' using errcode='40001';end if;
 select * into prior from app_private.fulfillment_client_quotes where actor_user_id=actor and request_id=p_request;
 if found then if prior.request_payload is distinct from payload then raise exception 'client_quote_request_conflict' using errcode='23505';end if;return prior.result;end if;
 if p_data?'replaces_quote_id' then
  if jsonb_typeof(p_data->'replaces_quote_id')is distinct from 'string' or p_data->>'replaces_quote_id'!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'then raise exception 'quote_revision_invalid'using errcode='22023';end if;
  replaced:=(p_data->>'replaces_quote_id')::uuid;
  perform app_private.require_quote_editor(p_tenant,replaced);
  perform 1 from app_private.fulfillment_client_quotes where id=replaced and tenant_id=p_tenant for update nowait;
  if app_private.quote_is_deleted(p_tenant,replaced)or exists(select 1 from app_private.fulfillment_quote_revisions where previous_quote_id=replaced)then raise exception 'quote_revision_changed'using errcode='40001';end if;
 end if;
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
 if p_data?'discount' then
  discount_value:=p_data->'discount';
  if jsonb_typeof(discount_value)is distinct from 'object' or jsonb_typeof(discount_value->'kind')is distinct from 'string' then raise exception 'quote_discount_invalid'using errcode='22023';end if;
  if discount_value->>'kind'='percent' then
   if (select array_agg(k order by k)from jsonb_object_keys(discount_value)k)is distinct from array['basis_points','kind']or jsonb_typeof(discount_value->'basis_points')is distinct from 'number' or discount_value->>'basis_points'!~'^(0|[1-9][0-9]{0,4})$'then raise exception 'quote_discount_invalid'using errcode='22023';end if;
   if (discount_value->>'basis_points')::integer>10000 then raise exception 'quote_discount_invalid'using errcode='22023';end if;
   deduction:=round(total::numeric*(discount_value->>'basis_points')::numeric/10000)::integer;
  elsif discount_value->>'kind'='amount' then
   if (select array_agg(k order by k)from jsonb_object_keys(discount_value)k)is distinct from array['amount_cents','kind']or jsonb_typeof(discount_value->'amount_cents')is distinct from 'number' or discount_value->>'amount_cents'!~'^(0|[1-9][0-9]{0,9})$'then raise exception 'quote_discount_invalid'using errcode='22023';end if;
   if (discount_value->>'amount_cents')::numeric>2000000000 then raise exception 'quote_discount_invalid'using errcode='22023';end if;
   deduction:=(discount_value->>'amount_cents')::integer;
  else raise exception 'quote_discount_invalid'using errcode='22023';end if;
 end if;
 if deduction>=total then raise exception 'quote_discount_invalid'using errcode='22023';end if;
 if p_data?'shipping' then
  if jsonb_typeof(p_data->'shipping')is distinct from 'string' or p_data->>'shipping' not in('standard','wholesale','standard_rural')then raise exception 'quote_shipping_invalid'using errcode='22023';end if;
  shipping_value:=case p_data->>'shipping'when 'standard'then 1800 when 'wholesale'then 2400 else 4000 end;
  if p_data?'shipping_extra_cents' then
   if jsonb_typeof(p_data->'shipping_extra_cents')is distinct from 'number' or p_data->>'shipping_extra_cents'!~'^(0|[1-9][0-9]{0,8})$'then raise exception 'quote_shipping_invalid'using errcode='22023';end if;
   extra_value:=(p_data->>'shipping_extra_cents')::integer;
  end if;
 elsif p_data?'shipping_extra_cents'then raise exception 'quote_shipping_invalid'using errcode='22023';end if;
 shipping_value:=shipping_value+extra_value;
 quote_total:=total-deduction+shipping_value;
 if shipping_value>100000000 or quote_total not between 1 and 2000000000 then raise exception 'client_quote_total_limit'using errcode='22023';end if;
 if p_data->'customer_email'<>'null'::jsonb then perform app_private.record_quote_contact(p_tenant,actor,p_data->>'customer_name',p_data->>'customer_email');end if;
 select name into company from public.tenants where id=p_tenant;if (select simple_numbers_enabled from app_private.fulfillment_quote_editor_configuration where singleton)then number:='SFQ-'||lpad(nextval('app_private.fulfillment_quote_number_sequence'::regclass)::text,8,'0');else number:='Q-'||to_char(stamp at time zone 'America/Chicago','YYYYMMDD')||'-'||upper(substr(replace(quote_id::text,'-',''),1,12));end if;
 result:=jsonb_build_object('id',quote_id,'tenant_id',p_tenant,'actor_user_id',actor,'request_id',p_request,'quote_number',number,'company_name',company,'book_id',p_book,'binding_version',p_version,'price_mode',p_mode,'customer_name',p_data->>'customer_name','customer_email',p_data->'customer_email','notes',p_data->>'notes','lines',lines,'subtotal_cents',total,'currency','USD','created_at',stamp,'is_invoice',false,'stock_reserved',false,'payments_changed',false);
 if p_mode='top_tier' then result:=result||jsonb_build_object('named_sheet',named_ref);end if;
 if discount_value is not null then result:=result||jsonb_build_object('discount',discount_value);end if;
 if p_data?'shipping' then result:=result||jsonb_build_object('shipping',p_data->'shipping','shipping_cents',shipping_value);if p_data?'shipping_extra_cents' then result:=result||jsonb_build_object('shipping_extra_cents',extra_value);end if;end if;
 if discount_value is not null or p_data?'shipping' then result:=result||jsonb_build_object('discount_cents',deduction,'total_cents',quote_total);end if;
 if replaced is not null then result:=result||jsonb_build_object('replaces_quote_id',replaced);end if;
 insert into app_private.fulfillment_client_quotes(id,tenant_id,actor_user_id,request_id,quote_number,source_book_id,source_binding_version,price_mode,customer_name,customer_email,notes,lines,subtotal_cents,request_payload,result,created_at) values(quote_id,p_tenant,actor,p_request,number,p_book,p_version,p_mode,p_data->>'customer_name',p_data->>'customer_email',p_data->>'notes',lines,total,payload,result,stamp);
 if replaced is not null then insert into app_private.fulfillment_quote_revisions(tenant_id,previous_quote_id,next_quote_id,actor_user_id)values(p_tenant,replaced,quote_id,actor);end if;
 return result;
exception when lock_not_available then raise exception 'client_quote_busy' using errcode='40001';end$function$
;
create or replace function public.list_fulfillment_client_quotes(p_tenant uuid,p_before timestamptz default null,p_before_id uuid default null)returns jsonb language plpgsql stable security definer set search_path=''as $f$
begin perform app_private.require_company_quote_actor(p_tenant);if(p_before is null)<>(p_before_id is null)then raise exception 'client_quote_cursor_invalid'using errcode='22023';end if;
return(select coalesce(jsonb_agg(q.result order by q.created_at desc,q.id desc),'[]'::jsonb)from(select result,created_at,id from app_private.fulfillment_client_quotes where tenant_id=p_tenant and app_private.quote_is_deleted(p_tenant,id)=false and not exists(select 1 from app_private.fulfillment_quote_revisions r where r.previous_quote_id=id) and(p_before is null or(created_at,id)<(p_before,p_before_id))order by created_at desc,id desc limit 51)q);end$f$;
revoke all on function public.list_fulfillment_client_quotes(uuid,timestamptz,uuid)from public,anon,service_role;grant execute on function public.list_fulfillment_client_quotes(uuid,timestamptz,uuid)to authenticated;
create or replace function public.list_deleted_fulfillment_client_quotes(p_tenant uuid,p_before timestamptz default null,p_before_id uuid default null)returns jsonb language plpgsql stable security definer set search_path=''as $f$
begin perform app_private.require_company_quote_actor(p_tenant);if(p_before is null)<>(p_before_id is null)then raise exception 'client_quote_cursor_invalid'using errcode='22023';end if;
return(select coalesce(jsonb_agg(q.result order by q.created_at desc,q.id desc),'[]'::jsonb)from(select result,created_at,id from app_private.fulfillment_client_quotes where tenant_id=p_tenant and app_private.quote_is_deleted(p_tenant,id)=true and not exists(select 1 from app_private.fulfillment_quote_revisions r where r.previous_quote_id=id) and(p_before is null or(created_at,id)<(p_before,p_before_id))order by created_at desc,id desc limit 51)q);end$f$;
revoke all on function public.list_deleted_fulfillment_client_quotes(uuid,timestamptz,uuid)from public,anon,service_role;grant execute on function public.list_deleted_fulfillment_client_quotes(uuid,timestamptz,uuid)to authenticated;
do $guard$begin if md5(pg_get_functiondef('public.acquire_fulfillment_quote_email(uuid)'::regprocedure))<>'4afbb9fc6d57bee92904767157b78152'then raise exception 'quote_mail_predecessor_changed';end if;end$guard$;
CREATE OR REPLACE FUNCTION public.acquire_fulfillment_quote_email(p_attempt uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a app_private.fulfillment_quote_mail_attempts;c app_private.fulfillment_staff_mail_connection;q app_private.fulfillment_client_quotes;
begin
 if auth.role()<>'service_role' then raise exception 'quote_mail_worker_required' using errcode='42501';end if;
 select * into a from app_private.fulfillment_quote_mail_attempts where id=p_attempt for update nowait;
 if a.id is null or a.state<>'prepared' or a.created_at<now()-interval '5 minutes' or not app_private.company_quote_actor_available(a.actor_user_id,a.tenant_id) then return jsonb_build_object('acquired',false);end if;
 select * into c from app_private.fulfillment_staff_mail_connection where singleton and enabled and verified_at is not null and credential->'version'='2'::jsonb for share nowait;
 if c.singleton is null then return jsonb_build_object('acquired',false);end if;
 select * into q from app_private.fulfillment_client_quotes where id=a.quote_id and tenant_id=a.tenant_id;
 if q.id is null or q.customer_email is null or app_private.quote_is_deleted(q.tenant_id,q.id)or exists(select 1 from app_private.fulfillment_quote_revisions where previous_quote_id=q.id)then return jsonb_build_object('acquired',false);end if;
 update app_private.fulfillment_quote_mail_attempts set state='sending',started_at=clock_timestamp() where id=a.id;insert into app_private.fulfillment_quote_mail_events(attempt_id,event_kind) values(a.id,'sending');
 return jsonb_build_object('acquired',true,'attempt_id',a.id,'quote_id',q.id,'sender',c.sender,'credential',c.credential,'connection_version',c.version,'quote',q.result);
exception when lock_not_available then raise exception 'quote_mail_busy' using errcode='40001';end$function$
;
do $guard$begin if md5(pg_get_functiondef('public.begin_fulfillment_quote_email(uuid,uuid,uuid,boolean,boolean)'::regprocedure))<>'58b424a5e28f599ad09ab17ed9873c76'then raise exception 'quote_mail_predecessor_changed';end if;end$guard$;
CREATE OR REPLACE FUNCTION public.begin_fulfillment_quote_email(p_tenant uuid, p_quote uuid, p_request uuid, p_resend boolean, p_unconfirmed_ack boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_company_quote_actor(p_tenant);quote app_private.fulfillment_client_quotes;old app_private.fulfillment_quote_mail_attempts;latest app_private.fulfillment_quote_mail_attempts;attempt uuid;
begin
 if p_quote is null or p_request is null or p_resend is null or p_unconfirmed_ack is null then raise exception 'quote_mail_input_invalid' using errcode='22023';end if;
 if not pg_try_advisory_xact_lock(hashtextextended('quote-mail:'||p_quote::text,0)) then raise exception 'quote_mail_busy' using errcode='40001';end if;
 select * into quote from app_private.fulfillment_client_quotes where id=p_quote and tenant_id=p_tenant;if not found then raise exception 'client_quote_unavailable' using errcode='42501';end if;
 select * into old from app_private.fulfillment_quote_mail_attempts where actor_user_id=actor and request_id=p_request;
 if found then if old.quote_id<>p_quote or old.tenant_id<>p_tenant or old.resend<>p_resend or old.unconfirmed_ack<>p_unconfirmed_ack then raise exception 'quote_mail_request_conflict' using errcode='23505';end if;return jsonb_build_object('state',old.state,'attempt_id',old.id,'recorded_at',coalesce(old.finished_at,old.started_at,old.created_at));end if;
 if app_private.quote_is_deleted(p_tenant,p_quote)or exists(select 1 from app_private.fulfillment_quote_revisions where previous_quote_id=p_quote)then return jsonb_build_object('state','unavailable');end if;
 select * into latest from app_private.fulfillment_quote_mail_attempts where quote_id=p_quote order by created_at desc,id desc limit 1 for update;
 if latest.state='prepared' and latest.created_at<now()-interval '5 minutes' then update app_private.fulfillment_quote_mail_attempts set state='failed',finished_at=clock_timestamp() where id=latest.id;latest.state:='failed';end if;
 if latest.state='sending' and latest.started_at<now()-interval '5 minutes' then update app_private.fulfillment_quote_mail_attempts set state='unconfirmed',finished_at=clock_timestamp() where id=latest.id;latest.state:='unconfirmed';end if;
 if latest.state in ('prepared','sending') then return jsonb_build_object('state','pending','attempt_id',latest.id);end if;
 if latest.state='sent' and not p_resend then return app_private.quote_mail_summary(p_quote);end if;
 if latest.state='unconfirmed' and not p_unconfirmed_ack then return app_private.quote_mail_summary(p_quote);end if;
 if quote.customer_email is null then return jsonb_build_object('state','missing_email');end if;
 if not exists(select 1 from app_private.fulfillment_staff_mail_connection c where c.singleton and c.enabled and c.verified_at is not null and c.credential->'version'='2'::jsonb) then return jsonb_build_object('state','not_configured');end if;
 insert into app_private.fulfillment_quote_mail_attempts(tenant_id,quote_id,actor_user_id,request_id,resend,unconfirmed_ack,state) values(p_tenant,p_quote,actor,p_request,p_resend,p_unconfirmed_ack,'prepared') returning id into attempt;
 insert into app_private.fulfillment_quote_mail_events(attempt_id,event_kind) values(attempt,'prepared');return jsonb_build_object('state','prepared','attempt_id',attempt);
end$function$
;
commit;
