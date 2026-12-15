-- Private sender configuration and auditable one-at-a-time invitation delivery.
begin;
create function app_private.is_strada_administrator(p_actor uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.fulfillment_provider_accounts p
  join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled'
  join public.fulfillment_provider_members m on m.provider_id=p.id and m.user_id=p_actor and m.role='provider_manager' and m.status='active'
  join public.tenants t on t.id=p.operator_tenant_id and t.status='active' and t.deleted_at is null
  join auth.users u on u.id=p_actor and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
  where p.operator_tenant_id='8174278e-afa5-46e7-b57a-01a1c618a182'::uuid and p.account_kind='internal' and p.status='active');
$$;
revoke all on function app_private.is_strada_administrator(uuid) from public,anon,authenticated,service_role;
create function app_private.lock_strada_administrator(actor uuid) returns uuid
language plpgsql security definer set search_path='' as $$
begin
 if not app_private.is_strada_administrator(actor) then raise exception 'strada_administrator_required' using errcode='42501';end if;
 perform 1 from public.fulfillment_provider_members m join public.fulfillment_provider_accounts p on p.id=m.provider_id
  where p.operator_tenant_id='8174278e-afa5-46e7-b57a-01a1c618a182'::uuid and m.user_id=actor for share of m,p nowait;
 perform 1 from auth.users where id=actor for share nowait;
 perform 1 from public.tenants where id='8174278e-afa5-46e7-b57a-01a1c618a182' for share nowait;
 perform 1 from public.fulfillment_provider_services s join public.fulfillment_provider_accounts p on p.id=s.provider_id
  where p.operator_tenant_id='8174278e-afa5-46e7-b57a-01a1c618a182' for share of s nowait;
 if not app_private.is_strada_administrator(actor) then raise exception 'strada_administrator_required' using errcode='42501';end if;
 return actor;
exception when lock_not_available then raise exception 'strada_administration_busy' using errcode='40001';end$$;
revoke all on function app_private.lock_strada_administrator(uuid) from public,anon,authenticated,service_role;
create function app_private.require_strada_administrator() returns uuid
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(auth.jwt()->>'role','')<>'authenticated' then raise exception 'strada_administrator_required' using errcode='42501';end if;
 return app_private.lock_strada_administrator(app_private.require_fulfillment_actor());
end$$;
revoke all on function app_private.require_strada_administrator() from public,anon,authenticated,service_role;

create table app_private.fulfillment_staff_mail_connection(
 singleton boolean primary key default true check(singleton),sender text not null check(length(sender) between 3 and 254 and sender=lower(btrim(sender)) and sender!~'[[:cntrl:]]'),
 credential jsonb,version integer not null check(version>0),enabled boolean not null,
 verified_at timestamptz not null,updated_at timestamptz not null default now(),updated_by uuid not null references auth.users(id),
 check(not enabled or (jsonb_typeof(credential)='object' and length(credential::text)<=16384))
);
create table app_private.fulfillment_staff_mail_attempts(
 id uuid primary key default gen_random_uuid(),invitation_id uuid not null references public.fulfillment_staff_invitations(id),
 actor_user_id uuid not null references auth.users(id),request_id uuid not null,payload jsonb not null,
 invitation_version integer not null,connection_version integer not null,sender text not null,recipient text not null,
 state text not null check(state in('claimed','sending','sent','failed','unconfirmed')),
 created_at timestamptz not null default now(),lease_until timestamptz not null,finished_at timestamptz,message_id text,
 unique(actor_user_id,request_id),check(state<>'sent' or (message_id is not null and length(message_id) between 1 and 512))
);
create table app_private.fulfillment_staff_mail_authorizations(
 id uuid primary key default gen_random_uuid(),actor_user_id uuid not null references auth.users(id),request_id uuid not null,
 sender text not null,expected_version integer not null,expires_at timestamptz not null,result jsonb,
 unique(actor_user_id,request_id)
);
create index staff_mail_invitation_attempts on app_private.fulfillment_staff_mail_attempts(invitation_id,created_at desc,id);
create table app_private.fulfillment_staff_mail_events(
 id uuid primary key default gen_random_uuid(),attempt_id uuid references app_private.fulfillment_staff_mail_attempts(id),
 actor_user_id uuid references auth.users(id),event_kind text not null,details jsonb not null,recorded_at timestamptz not null default now()
);
alter table app_private.fulfillment_staff_mail_connection enable row level security;
alter table app_private.fulfillment_staff_mail_attempts enable row level security;
alter table app_private.fulfillment_staff_mail_events enable row level security;
alter table app_private.fulfillment_staff_mail_authorizations enable row level security;
revoke all on app_private.fulfillment_staff_mail_connection,app_private.fulfillment_staff_mail_attempts,app_private.fulfillment_staff_mail_events,app_private.fulfillment_staff_mail_authorizations from public,anon,authenticated,service_role;
create trigger protect_staff_mail_events before update or delete on app_private.fulfillment_staff_mail_events for each row execute function app_private.reject_fulfillment_immutable_change();

create function public.read_staff_mail_connection() returns jsonb language plpgsql security definer set search_path='' as $$
declare c app_private.fulfillment_staff_mail_connection;
begin
 perform app_private.require_strada_administrator();select * into c from app_private.fulfillment_staff_mail_connection where singleton;
 return jsonb_build_object('configured',coalesce(c.enabled,false),'sender',c.sender,'version',coalesce(c.version,0),'verified_at',c.verified_at);
end$$;
create function public.begin_staff_mail_connection(p_sender text,p_version integer,p_request uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_strada_administrator();a app_private.fulfillment_staff_mail_authorizations;
begin
 if p_request is null or p_version is null or p_version<0 or p_sender is null or p_sender<>lower(btrim(p_sender)) or p_sender!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(p_sender)>254 then raise exception 'staff_mail_configuration_invalid' using errcode='22023';end if;
 insert into app_private.fulfillment_staff_mail_authorizations(actor_user_id,request_id,sender,expected_version,expires_at)values(actor,p_request,p_sender,p_version,clock_timestamp()+interval '5 minutes')
 on conflict(actor_user_id,request_id) do nothing;
 select * into a from app_private.fulfillment_staff_mail_authorizations where actor_user_id=actor and request_id=p_request;
 if a.sender<>p_sender or a.expected_version<>p_version then raise exception 'staff_mail_request_reused' using errcode='23505';end if;
 return jsonb_build_object('authorization_id',a.id);
end$$;
create function public.save_staff_mail_connection(p_sender text,p_credential jsonb,p_version integer,p_request uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid;c app_private.fulfillment_staff_mail_connection;receipt jsonb;a app_private.fulfillment_staff_mail_authorizations;
begin
 if p_request is null or p_version is null or p_version<0 or p_sender is null or p_sender<>lower(btrim(p_sender)) or p_sender!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(p_sender)>254
  or jsonb_typeof(p_credential) is distinct from 'object' or length(p_credential::text)>16384 or p_credential->'version' is distinct from '1'::jsonb then raise exception 'staff_mail_configuration_invalid' using errcode='22023';end if;
 select * into a from app_private.fulfillment_staff_mail_authorizations where id=p_request for update;
 if a.id is null or a.sender<>p_sender or a.expected_version<>p_version or (a.result is null and a.expires_at<=now()) then raise exception 'staff_mail_authorization_required' using errcode='42501';end if;
 actor:=app_private.lock_strada_administrator(a.actor_user_id);
 if a.result is not null then return a.result;end if;
 perform pg_advisory_xact_lock(hashtextextended('staff_mail_connection',0));
 select * into c from app_private.fulfillment_staff_mail_connection where singleton for update;
 if coalesce(c.version,0)<>p_version then raise exception 'staff_mail_configuration_changed' using errcode='40001';end if;
 insert into app_private.fulfillment_staff_mail_connection(sender,credential,version,enabled,verified_at,updated_by)
 values(p_sender,p_credential,p_version+1,true,clock_timestamp(),actor)
 on conflict(singleton) do update set sender=excluded.sender,credential=excluded.credential,version=excluded.version,enabled=true,verified_at=excluded.verified_at,updated_at=clock_timestamp(),updated_by=actor;
 receipt:=jsonb_build_object('configured',true,'sender',p_sender,'version',p_version+1);
 update app_private.fulfillment_staff_mail_authorizations set result=receipt where id=a.id;
 insert into app_private.fulfillment_staff_mail_events(actor_user_id,event_kind,details)values(actor,'sender_connected',receipt||jsonb_build_object('request_id',a.request_id));return receipt;
end$$;

create function app_private.can_send_staff_invitation(p_actor uuid,i public.fulfillment_staff_invitations) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u where u.id=p_actor and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())) and
 ((i.scope_kind='provider' and exists(select 1 from public.fulfillment_provider_accounts p join public.tenants t on t.id=p.operator_tenant_id and t.status='active' and t.deleted_at is null
  join public.fulfillment_provider_members m on m.provider_id=p.id and m.user_id=p_actor and m.role='provider_manager' and m.status='active' where p.id=i.provider_id and p.status='active'))
 or (i.scope_kind='client' and exists(select 1 from public.fulfillment_client_entitlements e join public.tenants t on t.id=e.client_tenant_id and t.status='active' and t.deleted_at is null where e.client_tenant_id=i.client_tenant_id and e.status='active') and
  (app_private.can_manage_fulfillment_client_staff(p_actor,i.client_tenant_id,i.role) or (app_private.is_strada_administrator(p_actor) and exists(select 1 from public.fulfillment_client_relationships r join public.fulfillment_provider_accounts p on p.id=r.provider_id where r.client_tenant_id=i.client_tenant_id and r.status='active' and p.operator_tenant_id='8174278e-afa5-46e7-b57a-01a1c618a182')))));
$$;
revoke all on function app_private.can_send_staff_invitation(uuid,public.fulfillment_staff_invitations) from public,anon,authenticated,service_role;
create function app_private.lock_staff_invitation_sender(actor uuid,i public.fulfillment_staff_invitations) returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from auth.users where id=actor for share nowait;
 perform 1 from public.platform_members where user_id=actor for share nowait;
 if i.scope_kind='provider' then
  perform 1 from public.fulfillment_provider_accounts where id=i.provider_id for share nowait;
  perform 1 from public.fulfillment_provider_members where user_id=actor and provider_id=i.provider_id for share nowait;
  perform 1 from public.tenants t join public.fulfillment_provider_accounts p on p.operator_tenant_id=t.id where p.id=i.provider_id for share of t nowait;
 else
  perform 1 from public.tenants where id=i.client_tenant_id for share nowait;
  perform 1 from public.fulfillment_client_entitlements where client_tenant_id=i.client_tenant_id for share nowait;
  perform 1 from public.fulfillment_client_members where user_id=actor and client_tenant_id=i.client_tenant_id for share nowait;
  perform 1 from public.tenant_members where user_id=actor and tenant_id=i.client_tenant_id for share nowait;
  perform 1 from public.fulfillment_client_relationships where client_tenant_id=i.client_tenant_id for share nowait;
  if app_private.is_strada_administrator(actor) then perform app_private.lock_strada_administrator(actor);end if;
 end if;
 if not app_private.can_send_staff_invitation(actor,i) then raise exception 'staff_mail_delivery_denied' using errcode='42501';end if;
end$$;
revoke all on function app_private.lock_staff_invitation_sender(uuid,public.fulfillment_staff_invitations) from public,anon,authenticated,service_role;
create function app_private.staff_mail_summary(a app_private.fulfillment_staff_mail_attempts) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('state',case when a.state='sending' and a.lease_until<=now() then 'unconfirmed' when a.state='claimed' and a.lease_until<=now() then 'failed' when a.state in('claimed','sending') then 'sending' else a.state end,'attempt_id',a.id,'sent_at',case when a.state='sent' then a.finished_at end);
$$;
revoke all on function app_private.staff_mail_summary(app_private.fulfillment_staff_mail_attempts) from public,anon,authenticated,service_role;
create function app_private.staff_mail_legacy_summary(i public.fulfillment_staff_invitations) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('state',case when e.status::text in('sent','delivered','opened','clicked') then 'sent' when e.status::text='queued' then 'unconfirmed' else 'failed' end,
  'sent_at',case when e.status::text in('sent','delivered','opened','clicked') then to_jsonb(e)->>'sent_at' end)
 from public.email_events e where e.id=i.email_event_id;
$$;
revoke all on function app_private.staff_mail_legacy_summary(public.fulfillment_staff_invitations) from public,anon,authenticated,service_role;
do $legacy$
declare definition text;
begin
 if to_regprocedure('app_private.original_staff_invitation_email_eligible(uuid)') is not null then raise exception 'legacy_staff_email_handoff_already_installed';end if;
 definition:=pg_get_functiondef('public.is_fulfillment_invitation_email_eligible(uuid)'::regprocedure);
 if position('FUNCTION public.is_fulfillment_invitation_email_eligible(' in definition)=0 then raise exception 'legacy_staff_email_source_changed';end if;
 execute replace(definition,'FUNCTION public.is_fulfillment_invitation_email_eligible(','FUNCTION app_private.original_staff_invitation_email_eligible(');
end $legacy$;
revoke all on function app_private.original_staff_invitation_email_eligible(uuid) from public,anon,authenticated,service_role;
create or replace function public.is_fulfillment_invitation_email_eligible(p_email_event uuid) returns boolean language sql stable security definer set search_path='' as $$
 select app_private.original_staff_invitation_email_eligible(p_email_event) and not exists(
  select 1 from public.fulfillment_staff_invitations i join app_private.fulfillment_staff_mail_attempts a on a.invitation_id=i.id where i.email_event_id=p_email_event);
$$;

create function public.begin_staff_invitation_delivery(p_invitation uuid,p_version integer,p_request uuid,p_resend boolean,p_unconfirmed_ack boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();i public.fulfillment_staff_invitations;c app_private.fulfillment_staff_mail_connection;a app_private.fulfillment_staff_mail_attempts;payload jsonb;legacy jsonb;
begin
 if coalesce(auth.jwt()->>'role','')<>'authenticated' or p_request is null or p_resend is null or p_unconfirmed_ack is null then raise exception 'staff_mail_delivery_invalid' using errcode='22023';end if;
 select * into i from public.fulfillment_staff_invitations where id=p_invitation for update nowait;
 if i.id is null or not app_private.can_send_staff_invitation(actor,i) then raise exception 'staff_mail_delivery_denied' using errcode='42501';end if;
 perform app_private.lock_staff_invitation_sender(actor,i);
 if i.status<>'pending' or i.expires_at<=now() or i.version is distinct from p_version then raise exception 'staff_invitation_changed' using errcode='40001';end if;
 perform pg_advisory_xact_lock(hashtextextended('staff_mail_delivery_rate',0));
 payload:=jsonb_build_object('invitation',p_invitation,'version',p_version,'resend',p_resend,'unconfirmed_ack',p_unconfirmed_ack);
 select * into a from app_private.fulfillment_staff_mail_attempts where actor_user_id=actor and request_id=p_request;
 if a.id is not null then
  if a.payload<>payload then raise exception 'staff_mail_request_reused' using errcode='23505';end if;
  return app_private.staff_mail_summary(a)||jsonb_build_object('can_send',a.state='claimed' and a.lease_until>now());
 end if;
 select * into c from app_private.fulfillment_staff_mail_connection where singleton and enabled for share nowait;
 if c.version is null then return jsonb_build_object('state','setup_required','can_send',false);end if;
 select * into a from app_private.fulfillment_staff_mail_attempts where invitation_id=i.id order by created_at desc,id desc limit 1 for update;
 if a.id is null then
  legacy:=app_private.staff_mail_legacy_summary(i);
  if legacy->>'state'='sent' and not p_resend then return legacy||jsonb_build_object('can_send',false);end if;
  if legacy->>'state'='unconfirmed' and not p_unconfirmed_ack then return legacy||jsonb_build_object('can_send',false);end if;
 end if;
 if a.id is not null then
  if a.state in('claimed','sending') and a.lease_until>now() then return app_private.staff_mail_summary(a)||jsonb_build_object('can_send',false);end if;
  if (a.state='unconfirmed' or (a.state='sending' and a.lease_until<=now())) and not p_unconfirmed_ack then return jsonb_build_object('state','unconfirmed','can_send',false);end if;
  if a.state='sent' and not p_resend then return app_private.staff_mail_summary(a)||jsonb_build_object('can_send',false);end if;
  if a.state='sent' and a.finished_at>now()-interval '30 seconds' then return jsonb_build_object('state','rate_limited','can_send',false);end if;
 end if;
 if (select count(*) from app_private.fulfillment_staff_mail_attempts where actor_user_id=actor and created_at>now()-interval '10 minutes')>=50 or
  (select count(*) from app_private.fulfillment_staff_mail_attempts where created_at>now()-interval '1 hour')>=200 then return jsonb_build_object('state','rate_limited','can_send',false);end if;
 insert into app_private.fulfillment_staff_mail_attempts(invitation_id,actor_user_id,request_id,payload,invitation_version,connection_version,sender,recipient,state,lease_until)
 values(i.id,actor,p_request,payload,i.version,c.version,c.sender,i.invited_email,'claimed',clock_timestamp()+interval '90 seconds') returning * into a;
 insert into app_private.fulfillment_staff_mail_events(attempt_id,actor_user_id,event_kind,details)values(a.id,actor,'delivery_claimed',jsonb_build_object('invitation_id',i.id,'legacy_email_event_id',i.email_event_id));
 return app_private.staff_mail_summary(a)||jsonb_build_object('can_send',true);
exception when lock_not_available then raise exception 'staff_mail_delivery_busy' using errcode='40001';end$$;

create function public.acquire_staff_invitation_delivery(p_attempt uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a app_private.fulfillment_staff_mail_attempts;i public.fulfillment_staff_invitations;c app_private.fulfillment_staff_mail_connection;company text;
begin
 select * into a from app_private.fulfillment_staff_mail_attempts where id=p_attempt;
 if a.id is null then return null;end if;
 -- Same lock order as the user claim: invitation before attempt.
 select * into i from public.fulfillment_staff_invitations where id=a.invitation_id for share nowait;
 select * into a from app_private.fulfillment_staff_mail_attempts where id=p_attempt for update nowait;
 if a.state<>'claimed' or a.lease_until<=now() then return null;end if;
 select * into c from app_private.fulfillment_staff_mail_connection where singleton and enabled and version=a.connection_version for share;
 if c.version is null or i.status<>'pending' or i.expires_at<=now() or i.version<>a.invitation_version or i.invited_email<>a.recipient or not app_private.can_send_staff_invitation(a.actor_user_id,i) then
  update app_private.fulfillment_staff_mail_attempts set state='failed',finished_at=clock_timestamp() where id=a.id;
  insert into app_private.fulfillment_staff_mail_events(attempt_id,actor_user_id,event_kind,details)values(a.id,a.actor_user_id,'delivery_cancelled','{}');return null;
 end if;
 begin
  perform app_private.lock_staff_invitation_sender(a.actor_user_id,i);
 exception when lock_not_available or insufficient_privilege or serialization_failure then
  update app_private.fulfillment_staff_mail_attempts set state='failed',finished_at=clock_timestamp() where id=a.id;
  insert into app_private.fulfillment_staff_mail_events(attempt_id,actor_user_id,event_kind,details)values(a.id,a.actor_user_id,'delivery_cancelled','{}');return null;
 end;
 if i.scope_kind='client' then select name into company from public.tenants where id=i.client_tenant_id;
 else select t.name into company from public.tenants t join public.fulfillment_provider_accounts p on p.operator_tenant_id=t.id where p.id=i.provider_id;end if;
 update app_private.fulfillment_staff_mail_attempts set state='sending' where id=a.id;
 insert into app_private.fulfillment_staff_mail_events(attempt_id,actor_user_id,event_kind,details)values(a.id,a.actor_user_id,'delivery_started','{}');
 return jsonb_build_object('attempt_id',a.id,'invitation_id',i.id,'sender',c.sender,'recipient',a.recipient,'company',company,'credential',c.credential);
end$$;
create function public.disconnect_staff_mail_connection(p_version integer,p_request uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_strada_administrator();c app_private.fulfillment_staff_mail_connection;
begin
 if p_request is null then raise exception 'staff_mail_configuration_invalid' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('staff_mail_connection',0));
 select * into c from app_private.fulfillment_staff_mail_connection where singleton for update;
 if c.version is null or c.version is distinct from p_version then raise exception 'staff_mail_configuration_changed' using errcode='40001';end if;
 update app_private.fulfillment_staff_mail_connection set enabled=false,credential=null,version=version+1,updated_at=clock_timestamp(),updated_by=actor;
 insert into app_private.fulfillment_staff_mail_events(actor_user_id,event_kind,details)values(actor,'sender_disconnected',jsonb_build_object('sender',c.sender,'version',c.version+1,'request_id',p_request));
 return jsonb_build_object('configured',false,'version',c.version+1);
end$$;
create function public.finish_staff_invitation_delivery(p_attempt uuid,p_state text,p_message_id text) returns jsonb language plpgsql security definer set search_path='' as $$
declare a app_private.fulfillment_staff_mail_attempts;
begin
 if p_state is null or p_state not in('sent','failed','unconfirmed') or (p_state='sent' and (p_message_id is null or length(p_message_id) not between 1 and 512 or p_message_id~'[[:cntrl:]]')) or (p_state<>'sent' and p_message_id is not null) then raise exception 'staff_mail_result_invalid' using errcode='22023';end if;
 select * into a from app_private.fulfillment_staff_mail_attempts where id=p_attempt for update;
 if a.id is null then raise exception 'staff_mail_attempt_required' using errcode='42501';end if;
 if a.state in('sent','failed','unconfirmed') then
  if a.state<>p_state or a.message_id is distinct from p_message_id then raise exception 'staff_mail_result_changed' using errcode='23505';end if;
  return app_private.staff_mail_summary(a);
 end if;
 if a.state<>'sending' then raise exception 'staff_mail_attempt_not_started' using errcode='42501';end if;
 update app_private.fulfillment_staff_mail_attempts set state=p_state,message_id=p_message_id,finished_at=clock_timestamp() where id=a.id returning * into a;
 insert into app_private.fulfillment_staff_mail_events(attempt_id,actor_user_id,event_kind,details)values(a.id,a.actor_user_id,'delivery_'||p_state,jsonb_build_object('message_id',p_message_id));
 return app_private.staff_mail_summary(a);
end$$;
create function public.read_staff_invitation_delivery(p_invitation uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();i public.fulfillment_staff_invitations;a app_private.fulfillment_staff_mail_attempts;
begin
 select * into i from public.fulfillment_staff_invitations where id=p_invitation;
 if i.id is null or not app_private.can_send_staff_invitation(actor,i) then raise exception 'staff_mail_delivery_denied' using errcode='42501';end if;
 select * into a from app_private.fulfillment_staff_mail_attempts where invitation_id=i.id order by created_at desc,id desc limit 1;
 return case when a.id is null then coalesce(app_private.staff_mail_legacy_summary(i),jsonb_build_object('state','not_sent')) else app_private.staff_mail_summary(a) end;
end$$;

revoke all on function public.read_staff_mail_connection(),public.begin_staff_mail_connection(text,integer,uuid),public.disconnect_staff_mail_connection(integer,uuid),public.begin_staff_invitation_delivery(uuid,integer,uuid,boolean,boolean),public.read_staff_invitation_delivery(uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_staff_mail_connection(),public.begin_staff_mail_connection(text,integer,uuid),public.disconnect_staff_mail_connection(integer,uuid),public.begin_staff_invitation_delivery(uuid,integer,uuid,boolean,boolean),public.read_staff_invitation_delivery(uuid) to authenticated;
revoke all on function public.save_staff_mail_connection(text,jsonb,integer,uuid),public.acquire_staff_invitation_delivery(uuid),public.finish_staff_invitation_delivery(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.save_staff_mail_connection(text,jsonb,integer,uuid),public.acquire_staff_invitation_delivery(uuid),public.finish_staff_invitation_delivery(uuid,text,text) to service_role;
commit;
