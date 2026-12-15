-- A paused workspace cannot acquire new staff through an old invitation or
-- its recovery receipt. Existing global Auth accounts stay usable elsewhere.
begin;
do $backup$
declare v record;s text;
begin
 for v in select * from(values
 ('public','accept_fulfillment_staff_invitation','uuid,integer,uuid'),
 ('public','staff_invitation_signup_eligible','uuid,text'),
 ('public','list_fulfillment_pending_invitations',''),
 ('public','accept_fulfillment_client_relationship','uuid,integer,uuid'),
 ('public','list_fulfillment_pending_relationships',''),
 ('public','accept_client_workspace_invitation','uuid,integer,uuid'),
 ('public','client_workspace_invitation_eligible','uuid,text'),
 ('app_private','can_send_staff_invitation','uuid,public.fulfillment_staff_invitations'),
 ('app_private','require_active_fulfillment_relationship','uuid,uuid,uuid,text')
 )x(schema,name,args) loop
  if to_regprocedure(v.schema||'.'||v.name||'('||v.args||')') is null then continue;end if;
  s:=pg_get_functiondef((v.schema||'.'||v.name||'('||v.args||')')::regprocedure);
  execute replace(s,'FUNCTION '||v.schema||'.'||v.name||'(','FUNCTION app_private.before_workspace_pause_'||v.name||'(');
  execute 'revoke all on function app_private.before_workspace_pause_'||v.name||'('||v.args||') from public,anon,authenticated,service_role';
 end loop;
end $backup$;
create or replace function public.accept_fulfillment_staff_invitation(p_invitation uuid,p_expected_version integer,p_request uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();i public.fulfillment_staff_invitations;begin
 select * into i from public.fulfillment_staff_invitations where id=p_invitation and lower(invited_email)=(select lower(email) from auth.users where id=actor and email_confirmed_at is not null) for update nowait;
 if i.id is null then raise exception 'fulfillment_invitation_denied' using errcode='42501';end if;
 if i.scope_kind='client' and not app_private.lock_client_workspace_available(i.client_tenant_id) then raise exception 'client_workspace_paused' using errcode='42501';end if;
 return app_private.before_workspace_pause_accept_fulfillment_staff_invitation(p_invitation,p_expected_version,p_request);
exception when lock_not_available then raise exception 'client_workspace_access_busy' using errcode='40001';end$$;
create or replace function public.staff_invitation_signup_eligible(p_invitation uuid,p_email text) returns boolean language sql stable security definer set search_path='' as $$
 select app_private.before_workspace_pause_staff_invitation_signup_eligible(p_invitation,p_email)
 and not exists(select 1 from public.fulfillment_staff_invitations i where i.id=p_invitation and i.scope_kind='client' and not app_private.client_workspace_available(i.client_tenant_id));
$$;
create or replace function public.list_fulfillment_pending_invitations() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare original jsonb:=app_private.before_workspace_pause_list_fulfillment_pending_invitations();begin
 return coalesce((select jsonb_agg(v.value order by v.ordinality) from jsonb_array_elements(original) with ordinality v where not exists(
  select 1 from public.fulfillment_staff_invitations i where i.id=(v.value->>'id')::uuid and i.scope_kind='client' and not app_private.client_workspace_available(i.client_tenant_id))),'[]'::jsonb);
end$$;
-- A paused owner cannot reactivate access through a pending relationship or
-- recover an old acceptance result as if the workspace were available.
create or replace function public.accept_fulfillment_client_relationship(p_relationship uuid,p_expected_version integer,p_request uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();r public.fulfillment_client_relationships;begin
 select * into r from public.fulfillment_client_relationships where id=p_relationship for share nowait;
 if r.id is null or not app_private.is_direct_tenant_owner(actor,r.client_tenant_id) then raise exception 'fulfillment_client_owner_required' using errcode='42501';end if;
 if not app_private.lock_client_workspace_available(r.client_tenant_id) then raise exception 'client_workspace_paused' using errcode='42501';end if;
 return app_private.before_workspace_pause_accept_fulfillment_client_relationship(p_relationship,p_expected_version,p_request);
exception when lock_not_available then raise exception 'client_workspace_access_busy' using errcode='40001';end$$;
create or replace function public.list_fulfillment_pending_relationships() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare original jsonb:=app_private.before_workspace_pause_list_fulfillment_pending_relationships();begin
 return coalesce((select jsonb_agg(v.value order by v.ordinality) from jsonb_array_elements(original) with ordinality v where app_private.client_workspace_available((v.value->>'client_tenant_id')::uuid)),'[]'::jsonb);
end$$;
create or replace function public.accept_client_workspace_invitation(p_invitation uuid,p_expected_version integer,p_request uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();i app_private.fulfillment_client_onboardings;begin
 select o.* into i from app_private.fulfillment_client_onboardings o join auth.users u on u.id=actor and u.email_confirmed_at is not null and lower(u.email)=o.owner_email where o.id=p_invitation for share of o nowait;
 if i.id is null then raise exception 'client_workspace_invitation_denied' using errcode='42501';end if;
 if not app_private.lock_client_workspace_available(i.client_tenant_id) then raise exception 'client_workspace_paused' using errcode='42501';end if;
 return app_private.before_workspace_pause_accept_client_workspace_invitation(p_invitation,p_expected_version,p_request);
exception when lock_not_available then raise exception 'client_workspace_access_busy' using errcode='40001';end$$;
create or replace function public.client_workspace_invitation_eligible(p_invitation uuid,p_email text) returns boolean language sql stable security definer set search_path='' as $$
 select app_private.before_workspace_pause_client_workspace_invitation_eligible(p_invitation,p_email)
 and not exists(select 1 from app_private.fulfillment_client_onboardings i where i.id=p_invitation and not app_private.client_workspace_available(i.client_tenant_id));
$$;
create or replace function app_private.can_send_staff_invitation(p_actor uuid,i public.fulfillment_staff_invitations) returns boolean language sql stable security definer set search_path='' as $$
 select app_private.before_workspace_pause_can_send_staff_invitation(p_actor,i) and (i.scope_kind<>'client' or app_private.client_workspace_available(i.client_tenant_id));
$$;
create or replace function app_private.require_active_fulfillment_relationship(p_relationship uuid,p_provider uuid,p_client uuid,p_service text default null) returns public.fulfillment_client_relationships language plpgsql security definer set search_path='' as $$
begin
 perform app_private.before_workspace_pause_require_active_fulfillment_relationship(p_relationship,p_provider,p_client,p_service);
 perform 1 from public.fulfillment_client_relationships where id=p_relationship for share nowait;
 perform 1 from public.fulfillment_client_services where relationship_id=p_relationship for share nowait;
 return app_private.before_workspace_pause_require_active_fulfillment_relationship(p_relationship,p_provider,p_client,p_service);
exception when lock_not_available then raise exception 'fulfillment_relationship_busy' using errcode='40001';end$$;
commit;
