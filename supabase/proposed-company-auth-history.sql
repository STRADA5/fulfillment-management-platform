-- Immutable application sign-in/sign-out events. No access or membership grants.
begin;
create table app_private.company_auth_history_config(singleton boolean primary key default true check(singleton),started_at timestamptz not null default clock_timestamp());
insert into app_private.company_auth_history_config(singleton) values(true);
create table app_private.company_auth_history_events(id uuid primary key,actor_user_id uuid not null,event_kind text not null check(event_kind in ('sign_in','sign_out')),occurred_at timestamptz not null default clock_timestamp());
create table app_private.company_auth_history_scopes(event_id uuid not null references app_private.company_auth_history_events(id),tenant_id uuid not null references public.tenants(id),primary key(event_id,tenant_id));
create index company_auth_history_scope_tenant on app_private.company_auth_history_scopes(tenant_id,event_id);
create index company_auth_history_time on app_private.company_auth_history_events(occurred_at desc,id desc);
alter table app_private.company_auth_history_config enable row level security;
alter table app_private.company_auth_history_events enable row level security;
alter table app_private.company_auth_history_scopes enable row level security;
revoke all on app_private.company_auth_history_config,app_private.company_auth_history_events,app_private.company_auth_history_scopes from public,anon,authenticated,service_role;
create trigger protect_company_auth_history_events before update or delete on app_private.company_auth_history_events for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger protect_company_auth_history_scopes before update or delete on app_private.company_auth_history_scopes for each row execute function app_private.reject_fulfillment_immutable_change();
create function app_private.company_auth_history_members(p_tenant uuid) returns table(user_id uuid) language sql stable security definer set search_path='' as $$
 select m.user_id from public.fulfillment_client_members m where m.client_tenant_id=p_tenant and m.status='active'
 union select m.user_id from public.fulfillment_provider_members m join public.fulfillment_provider_accounts p on p.id=m.provider_id where p.operator_tenant_id=p_tenant and p.status='active' and m.status='active'
 union select m.user_id from public.tenant_members m where m.tenant_id=p_tenant and m.status='active' and m.access_origin='tenant' and m.role='owner';
$$;
revoke all on function app_private.company_auth_history_members(uuid) from public,anon,authenticated,service_role;
create function public.record_company_auth_history(p_actor uuid,p_event text,p_request uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare previous app_private.company_auth_history_events; stamp timestamptz;scopes uuid[];
begin
 if auth.role()<>'service_role' then raise exception 'auth_history_worker_required' using errcode='42501';end if;
 if p_actor is null or p_request is null or p_event is null or p_event not in ('sign_in','sign_out') then raise exception 'auth_history_input_invalid' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,13419));
 select * into previous from app_private.company_auth_history_events where id=p_request;
 if found then
  if previous.actor_user_id<>p_actor or previous.event_kind<>p_event then raise exception 'auth_history_request_conflict' using errcode='23505';end if;
  return jsonb_build_object('recorded',true,'id',previous.id,'event_kind',previous.event_kind,'occurred_at',previous.occurred_at,'replayed',true);
 end if;
 if not exists(select 1 from auth.users where id=p_actor and email_confirmed_at is not null and deleted_at is null and (banned_until is null or banned_until<now())) then raise exception 'auth_history_actor_invalid' using errcode='42501';end if;
 select array_agg(t.id order by t.id) into scopes from public.tenants t where t.status='active' and t.deleted_at is null and exists(select 1 from app_private.company_auth_history_members(t.id) m where m.user_id=p_actor);
 if scopes is null then return jsonb_build_object('recorded',false);end if;
 insert into app_private.company_auth_history_events(id,actor_user_id,event_kind) values(p_request,p_actor,p_event) returning occurred_at into stamp;
 insert into app_private.company_auth_history_scopes(event_id,tenant_id) select p_request,unnest(scopes);
 return jsonb_build_object('recorded',true,'id',p_request,'event_kind',p_event,'occurred_at',stamp,'replayed',false);
end$$;
revoke all on function public.record_company_auth_history(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.record_company_auth_history(uuid,text,uuid) to service_role;
create function public.read_company_auth_history(p_tenant uuid,p_before timestamptz default null,p_before_id uuid default null) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();result jsonb;staff jsonb;staff_count integer;items jsonb;
begin
 if p_tenant is null or (p_before is null)<>(p_before_id is null) then raise exception 'auth_history_cursor_invalid' using errcode='22023';end if;
 if not exists(select 1 from public.tenants t where t.id=p_tenant and t.status='active' and t.deleted_at is null) or not (
   (app_private.client_workspace_available(p_tenant) and (app_private.is_direct_tenant_owner(actor,p_tenant) or exists(select 1 from public.fulfillment_client_members m where m.client_tenant_id=p_tenant and m.user_id=actor and m.status='active' and m.role in ('client_owner','client_manager'))))
   or exists(select 1 from public.fulfillment_provider_accounts p join public.fulfillment_provider_members m on m.provider_id=p.id where p.operator_tenant_id=p_tenant and p.status='active' and m.user_id=actor and m.status='active' and m.role='provider_manager')
 ) then raise exception 'auth_history_manager_required' using errcode='42501';end if;
 select count(*) into staff_count from app_private.company_auth_history_members(p_tenant);
 select coalesce(jsonb_agg(to_jsonb(q) order by q.email nulls last,q.user_id),'[]'::jsonb) into staff from (
  select m.user_id,u.email,u.last_sign_in_at from app_private.company_auth_history_members(p_tenant) m join auth.users u on u.id=m.user_id order by u.email nulls last,m.user_id limit 200
 ) q;
 select coalesce(jsonb_agg(to_jsonb(q) order by q.occurred_at desc,q.id desc),'[]'::jsonb) into items from (
  select e.id,e.actor_user_id as user_id,u.email,e.event_kind,e.occurred_at from app_private.company_auth_history_events e join app_private.company_auth_history_scopes s on s.event_id=e.id left join auth.users u on u.id=e.actor_user_id
  where s.tenant_id=p_tenant and (p_before is null or (e.occurred_at,e.id)<(p_before,p_before_id)) order by e.occurred_at desc,e.id desc limit 51
 )q;
 result:=jsonb_build_object('tenant_id',p_tenant,'started_at',(select started_at from app_private.company_auth_history_config where singleton),'staff',staff,'staff_count',staff_count,'events',(select coalesce(jsonb_agg(v order by n),'[]'::jsonb) from jsonb_array_elements(items) with ordinality a(v,n) where n<=50),'has_more',jsonb_array_length(items)>50);
 return result;
end$$;
revoke all on function public.read_company_auth_history(uuid,timestamptz,uuid) from public,anon,service_role;
grant execute on function public.read_company_auth_history(uuid,timestamptz,uuid) to authenticated;
commit;
