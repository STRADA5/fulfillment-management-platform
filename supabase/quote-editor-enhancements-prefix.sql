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
