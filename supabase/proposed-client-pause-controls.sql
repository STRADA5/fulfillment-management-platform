-- Independent company-workspace and Strada-service pauses. No Auth bans,
-- fabricated payments, membership grants, stock changes, or history deletion.
begin;
create table app_private.client_workspace_controls(
 client_tenant_id uuid primary key references public.tenants(id) on delete restrict,
 workspace_paused boolean not null default false,version integer not null default 1 check(version>0),
 updated_by uuid not null references auth.users(id),updated_at timestamptz not null default now()
);
create table app_private.strada_client_controls(
 relationship_id uuid primary key references public.fulfillment_client_relationships(id) on delete restrict,
 fulfillment_paused boolean not null default false,version integer not null default 1 check(version>0),
 updated_by uuid not null references auth.users(id),updated_at timestamptz not null default now()
);
create table app_private.strada_client_control_events(
 id uuid primary key default gen_random_uuid(),relationship_id uuid not null references public.fulfillment_client_relationships(id),
 actor_user_id uuid not null references auth.users(id),request_id uuid not null,operation text not null,
 reason text not null,payload jsonb not null,result jsonb not null,verification jsonb,recorded_at timestamptz not null default clock_timestamp(),
 unique(actor_user_id,request_id)
);
create table app_private.strada_client_control_request_fences(
 actor_user_id uuid not null references auth.users(id),request_id uuid not null,
 relationship_id uuid not null references public.fulfillment_client_relationships(id),recorded_at timestamptz not null default clock_timestamp(),
 primary key(actor_user_id,request_id)
);
alter table app_private.client_workspace_controls enable row level security;
alter table app_private.strada_client_controls enable row level security;
alter table app_private.strada_client_control_events enable row level security;
alter table app_private.strada_client_control_request_fences enable row level security;
revoke all on app_private.client_workspace_controls,app_private.strada_client_controls,app_private.strada_client_control_events,app_private.strada_client_control_request_fences from public,anon,authenticated,service_role;
create trigger protect_strada_client_control_events before update or delete on app_private.strada_client_control_events for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.client_workspace_available(p_client uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select not exists(select 1 from app_private.client_workspace_controls where client_tenant_id=p_client and workspace_paused)
 and not exists(select 1 from public.fulfillment_client_entitlements where client_tenant_id=p_client and status<>'active');
$$;
create function app_private.lock_client_workspace_available(p_client uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 -- Lock the existing company as well as any control row; this also serializes
 -- first-time pause insertion when there is no private control row yet.
 perform 1 from public.tenants where id=p_client for share nowait;
 perform 1 from public.fulfillment_client_entitlements where client_tenant_id=p_client for share nowait;
 perform 1 from app_private.client_workspace_controls where client_tenant_id=p_client for share nowait;
 return app_private.client_workspace_available(p_client);
exception when lock_not_available then raise exception 'client_workspace_access_busy' using errcode='40001';
end$$;
revoke all on function app_private.client_workspace_available(uuid),app_private.lock_client_workspace_available(uuid) from public,anon,authenticated,service_role;

-- Preserve ownership identity and relationship consent. Gate actual workspace
-- authorization, including legacy owner routes, without changing who owns it.
do $wrap$
declare item record;definition text;original text;
begin
 for item in select * from(values
  ('has_fulfillment_client_capability','uuid,uuid,text'),
  ('is_fulfillment_client_manager','uuid,uuid'),
  ('can_manage_fulfillment_client_staff','uuid,uuid,text'),
  ('require_bulk_seller','uuid'),('require_client_brand_manager','uuid'),
  ('require_client_supplier_manager','uuid'),('require_opening_count_manager','uuid'),
  ('require_order_invoice_actor','uuid,boolean')
 )v(name,args) loop
  if to_regprocedure('app_private.'||item.name||'('||item.args||')') is null then continue;end if;
  original:='app_private.before_workspace_pause_'||item.name;
  if to_regprocedure(original||'('||item.args||')') is not null then raise exception 'client_pause_already_installed';end if;
  definition:=pg_get_functiondef(('app_private.'||item.name||'('||item.args||')')::regprocedure);
  execute replace(definition,'FUNCTION app_private.'||item.name||'(','FUNCTION '||original||'(');
  execute 'revoke all on function '||original||'('||item.args||') from public,anon,authenticated,service_role';
 end loop;
end $wrap$;
create or replace function app_private.has_fulfillment_client_capability(p_actor uuid,p_client uuid,p_capability text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not app_private.before_workspace_pause_has_fulfillment_client_capability(p_actor,p_client,p_capability) then return false;end if;
 return app_private.lock_client_workspace_available(p_client);
end$$;
create or replace function app_private.is_fulfillment_client_manager(p_actor uuid,p_client uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not app_private.before_workspace_pause_is_fulfillment_client_manager(p_actor,p_client) then return false;end if;
 return app_private.lock_client_workspace_available(p_client);
end$$;
create or replace function app_private.can_manage_fulfillment_client_staff(p_actor uuid,p_client uuid,p_role text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not app_private.before_workspace_pause_can_manage_fulfillment_client_staff(p_actor,p_client,p_role) then return false;end if;
 return app_private.lock_client_workspace_available(p_client);
end$$;
create or replace function app_private.require_bulk_seller(p_tenant uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 perform app_private.before_workspace_pause_require_bulk_seller(p_tenant);
 if not app_private.lock_client_workspace_available(p_tenant) then raise exception 'client_workspace_paused' using errcode='42501';end if;
end$$;
do $gates$
declare item record;definition text;anchor text;
begin
 for item in select * from(values
  ('require_client_brand_manager','uuid','p_tenant'),('require_client_supplier_manager','uuid','p_supplier'),
  ('require_opening_count_manager','uuid','p_tenant'),('require_order_invoice_actor','uuid,boolean','p_tenant')
 )v(name,args,tenant_arg) loop
  if to_regprocedure('app_private.before_workspace_pause_'||item.name||'('||item.args||')') is null then continue;end if;
  definition:=pg_get_functiondef(('app_private.'||item.name||'('||item.args||')')::regprocedure);
  -- All these guards have a single final return or end after checking authority.
  anchor:=case when item.name='require_client_brand_manager' then E'\nend$function$' else 'return actor;' end;
  if position(anchor in definition)=0 then raise exception 'client_pause_guard_source_changed: %',item.name;end if;
  execute replace(definition,anchor,'if not app_private.lock_client_workspace_available('||item.tenant_arg||') then raise exception ''client_workspace_paused'' using errcode=''42501'';end if;'||chr(10)||anchor);
 end loop;
end $gates$;

create function public.read_strada_client_control(p_relationship uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.fulfillment_client_relationships;s public.fulfillment_client_services;w app_private.client_workspace_controls;c app_private.strada_client_controls;company text;
begin
 perform app_private.require_strada_relationship_manager(p_relationship);
 select * into r from public.fulfillment_client_relationships where id=p_relationship;
 select * into s from public.fulfillment_client_services where relationship_id=r.id and service_key='fulfillment';
 select * into w from app_private.client_workspace_controls where client_tenant_id=r.client_tenant_id;
 select * into c from app_private.strada_client_controls where relationship_id=r.id;
 select name into company from public.tenants where id=r.client_tenant_id;
 return jsonb_build_object('relationship_id',r.id,'client_tenant_id',r.client_tenant_id,'company',company,'relationship_status',r.status,
  'workspace_paused',coalesce(w.workspace_paused,false),'fulfillment_paused',coalesce(c.fulfillment_paused,false),
  'fulfillment_status',s.status,'entitlement_active',exists(select 1 from public.fulfillment_client_entitlements where client_tenant_id=r.client_tenant_id and status='active'),
  'versions',jsonb_build_object('relationship',r.version,'workspace',coalesce(w.version,0),'control',coalesce(c.version,0),'service',s.version));
end$$;

create function public.change_strada_client_control(p_relationship uuid,p_expected jsonb,p_operation text,p_reason text,p_verification jsonb,p_request uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_strada_relationship_manager(p_relationship);r public.fulfillment_client_relationships;
 current_state jsonb;payload jsonb;prior app_private.strada_client_control_events;result jsonb;restoring boolean;
begin
 if p_request is null or p_operation is null or p_operation not in('pause_workspace','restore_workspace','pause_fulfillment','restore_fulfillment') or p_reason is null or length(btrim(p_reason)) not between 3 and 500
 or jsonb_typeof(p_expected) is distinct from 'object' then raise exception 'client_control_invalid' using errcode='22023';end if;
 select * into r from public.fulfillment_client_relationships where id=p_relationship;
 -- NOWAIT makes an in-flight client transaction an explicit retry, never a
 -- partially applied pause. Shared authority gates lock the same company row.
 perform 1 from public.tenants where id=r.client_tenant_id for update nowait;
 perform 1 from public.fulfillment_client_entitlements where client_tenant_id=r.client_tenant_id for share nowait;
 perform 1 from public.fulfillment_client_services where relationship_id=r.id and service_key='fulfillment' for update nowait;
 payload:=jsonb_build_object('relationship',r.id,'expected',p_expected,'operation',p_operation,'reason',btrim(p_reason),'verification',p_verification);
 select * into prior from app_private.strada_client_control_events where actor_user_id=actor and request_id=p_request;
 if prior.id is not null then
  if prior.payload<>payload then raise exception 'client_control_request_reused' using errcode='23505';end if;
  return prior.result;
 end if;
 if exists(select 1 from app_private.strada_client_control_request_fences where actor_user_id=actor and request_id=p_request) then raise exception 'client_control_request_cancelled' using errcode='23505';end if;
 current_state:=public.read_strada_client_control(r.id);
 if current_state->'versions'<>p_expected or r.status<>'active' then raise exception 'client_control_changed' using errcode='40001';end if;
 restoring:=p_operation like 'restore_%';
 if restoring then
  if current_state->>'entitlement_active'<>'true' then raise exception 'client_control_setup_required' using errcode='23514';end if;
  if jsonb_typeof(p_verification) is distinct from 'object' or p_verification->>'source' is distinct from 'manual_membership_payment_verification'
   or p_verification->'confirmed' is distinct from 'true'::jsonb or length(btrim(coalesce(p_verification->>'reference',''))) not between 3 and 200
   or coalesce(p_verification->>'currency','')<>'USD' or coalesce((p_verification->>'amount_cents')::bigint,0) not between 1 and 2147483647
   or (p_verification->>'paid_at')::timestamptz is null or (p_verification->>'paid_at')::timestamptz>clock_timestamp()+interval '5 minutes'
   or (p_verification->>'period_end')::date is null or (p_verification->>'period_end')::date<current_date then
   raise exception 'membership_payment_verification_required' using errcode='23514';end if;
 elsif p_verification is not null then raise exception 'client_control_invalid' using errcode='22023';end if;
 if p_operation in('pause_workspace','restore_workspace') then
  if (current_state->>'workspace_paused')::boolean=(p_operation='pause_workspace') then raise exception 'client_control_changed' using errcode='40001';end if;
  insert into app_private.client_workspace_controls(client_tenant_id,workspace_paused,updated_by)values(r.client_tenant_id,p_operation='pause_workspace',actor)
   on conflict(client_tenant_id) do update set workspace_paused=excluded.workspace_paused,version=app_private.client_workspace_controls.version+1,updated_by=actor,updated_at=clock_timestamp();
 else
  if (current_state->>'fulfillment_paused')::boolean=(p_operation='pause_fulfillment') or
   (p_operation='pause_fulfillment' and current_state->>'fulfillment_status' is distinct from 'enabled') or
   (p_operation='restore_fulfillment' and current_state->>'fulfillment_status' is distinct from 'disabled') then raise exception 'client_control_changed' using errcode='40001';end if;
  update public.fulfillment_client_services set status=case when restoring then 'enabled' else 'disabled' end,version=version+1,updated_at=clock_timestamp() where relationship_id=r.id and service_key='fulfillment';
  insert into app_private.strada_client_controls(relationship_id,fulfillment_paused,updated_by)values(r.id,not restoring,actor)
   on conflict(relationship_id) do update set fulfillment_paused=excluded.fulfillment_paused,version=app_private.strada_client_controls.version+1,updated_by=actor,updated_at=clock_timestamp();
 end if;
 result:=public.read_strada_client_control(r.id)||jsonb_build_object('request_id',p_request,'actor_user_id',actor,'operation',p_operation,'payment_verification_recorded',restoring,'review',payload);
 insert into app_private.strada_client_control_events(relationship_id,actor_user_id,request_id,operation,reason,payload,result,verification)
 values(r.id,actor,p_request,p_operation,btrim(p_reason),payload,result,case when restoring then p_verification||jsonb_build_object('verified_by',actor,'verified_at',clock_timestamp()) end);
 return result;
exception when lock_not_available then raise exception 'client_control_busy' using errcode='40001';
end$$;

create function public.check_strada_client_control_request(p_relationship uuid,p_request uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_strada_relationship_manager(p_relationship);e app_private.strada_client_control_events;f app_private.strada_client_control_request_fences;
begin
 if p_request is null then raise exception 'client_control_invalid' using errcode='22023';end if;
 select * into e from app_private.strada_client_control_events where actor_user_id=actor and request_id=p_request;
 if e.id is not null then
  if e.relationship_id<>p_relationship then raise exception 'client_control_request_reused' using errcode='23505';end if;
  return jsonb_build_object('state','saved','result',e.result);
 end if;
 -- The relationship lock serializes against the original request. Fence a
 -- missing original so a delayed HTTP request cannot apply after recovery.
 insert into app_private.strada_client_control_request_fences(actor_user_id,request_id,relationship_id)values(actor,p_request,p_relationship) on conflict do nothing;
 select * into f from app_private.strada_client_control_request_fences where actor_user_id=actor and request_id=p_request;
 if f.relationship_id<>p_relationship then raise exception 'client_control_request_reused' using errcode='23505';end if;
 return jsonb_build_object('state','not_applied');
end$$;

create function public.read_my_paused_workspaces() returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();begin
 return coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name) order by t.name,t.id)
 from public.tenants t where t.status='active' and t.deleted_at is null and not app_private.client_workspace_available(t.id)
 and (exists(select 1 from public.fulfillment_client_members m where m.client_tenant_id=t.id and m.user_id=actor and m.status='active') or app_private.is_direct_tenant_owner(actor,t.id))),'[]'::jsonb);
end$$;
revoke all on function public.read_strada_client_control(uuid),public.change_strada_client_control(uuid,jsonb,text,text,jsonb,uuid),public.check_strada_client_control_request(uuid,uuid),public.read_my_paused_workspaces() from public,anon,authenticated,service_role;
grant execute on function public.read_strada_client_control(uuid),public.change_strada_client_control(uuid,jsonb,text,text,jsonb,uuid),public.check_strada_client_control_request(uuid,uuid),public.read_my_paused_workspaces() to authenticated;
commit;
