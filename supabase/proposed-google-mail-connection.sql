-- One-time Google mailbox consent; refresh credentials remain private and encrypted.
begin;
create table app_private.fulfillment_google_mail_authorizations(
 id uuid primary key default gen_random_uuid(),actor_user_id uuid not null references auth.users(id),request_id uuid not null,
 state_sha256 text not null unique check(state_sha256~'^[a-f0-9]{64}$'),sender text not null,
 client_id_sha256 text not null check(client_id_sha256~'^[a-f0-9]{64}$'),redirect_uri text not null check(redirect_uri='https://solsealos.com/api/mail/google/callback'),
 expected_version integer not null check(expected_version>=0),status text not null default 'pending' check(status in('pending','exchanging','completed','failed')),
 created_at timestamptz not null default clock_timestamp(),expires_at timestamptz not null,lease_until timestamptz,
 credential_sha256 text,result jsonb,unique(actor_user_id,request_id)
);
alter table app_private.fulfillment_google_mail_authorizations enable row level security;
revoke all on app_private.fulfillment_google_mail_authorizations from public,anon,authenticated,service_role;
create function app_private.valid_google_mail_envelope(v jsonb) returns boolean language sql immutable set search_path='' as $$
 select coalesce(jsonb_typeof(v)='object' and length(v::text)<=16384
  and not exists(select 1 from jsonb_object_keys(v) key where key not in('version','kind','subject','client_id_sha256','iv','tag','ciphertext'))
  and not exists(select 1 from jsonb_each(v) item where item.key<>'version' and jsonb_typeof(item.value)<>'string')
  and v->'version'='2'::jsonb and v->>'kind'='google_oauth'
  and v->>'subject'~'^[A-Za-z0-9_-]{1,255}$' and v->>'client_id_sha256'~'^[a-f0-9]{64}$'
  and v->>'iv'~'^[A-Za-z0-9_-]{16}$' and v->>'tag'~'^[A-Za-z0-9_-]{22}$' and length(v->>'ciphertext') between 2 and 8192 and v->>'ciphertext'~'^[A-Za-z0-9_-]+$',false);
$$;
revoke all on function app_private.valid_google_mail_envelope(jsonb) from public,anon,authenticated,service_role;
create function public.begin_google_mail_connection(p_sender text,p_version integer,p_state_sha256 text,p_client_id_sha256 text,p_redirect_uri text,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare operator_actor uuid:=app_private.require_strada_administrator();a app_private.fulfillment_google_mail_authorizations;c app_private.fulfillment_staff_mail_connection;
begin
 if p_request is null or p_version is null or p_version<0 or p_version>=2147483647 or p_sender is null or p_sender<>lower(btrim(p_sender)) or length(p_sender)>254
  or p_sender!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or p_state_sha256 is null or p_state_sha256!~'^[a-f0-9]{64}$'
  or p_client_id_sha256 is null or p_client_id_sha256!~'^[a-f0-9]{64}$' or p_redirect_uri is distinct from 'https://solsealos.com/api/mail/google/callback' then raise exception 'google_mail_configuration_invalid' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('staff_mail_connection',0));
 select * into a from app_private.fulfillment_google_mail_authorizations where actor_user_id=operator_actor and request_id=p_request;
 if a.id is not null then
  if a.sender<>p_sender or a.expected_version<>p_version or a.state_sha256<>p_state_sha256 or a.client_id_sha256<>p_client_id_sha256 or a.redirect_uri<>p_redirect_uri then raise exception 'google_mail_request_reused' using errcode='23505';end if;
  if a.status<>'pending' or a.expires_at<=clock_timestamp() then raise exception 'google_mail_authorization_changed' using errcode='40001';end if;
  return jsonb_build_object('authorization_id',a.id,'expires_at',a.expires_at);
 end if;
 select * into c from app_private.fulfillment_staff_mail_connection where singleton for share;
 if coalesce(c.version,0)<>p_version then raise exception 'google_mail_connection_changed' using errcode='40001';end if;
 if (select count(*) from app_private.fulfillment_google_mail_authorizations where actor_user_id=operator_actor and created_at>now()-interval '10 minutes')>=10 then raise exception 'google_mail_connection_rate_limited' using errcode='54000';end if;
 insert into app_private.fulfillment_google_mail_authorizations(actor_user_id,request_id,state_sha256,sender,client_id_sha256,redirect_uri,expected_version,expires_at)
 values(operator_actor,p_request,p_state_sha256,p_sender,p_client_id_sha256,p_redirect_uri,p_version,clock_timestamp()+interval '10 minutes') returning * into a;
 return jsonb_build_object('authorization_id',a.id,'expires_at',a.expires_at);
end$$;
create function public.claim_google_mail_connection(p_state_sha256 text,p_client_id_sha256 text,p_redirect_uri text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare operator_actor uuid:=app_private.require_strada_administrator();a app_private.fulfillment_google_mail_authorizations;
begin
 select * into a from app_private.fulfillment_google_mail_authorizations where state_sha256=p_state_sha256 and actor_user_id=operator_actor for update nowait;
 if a.id is null or a.client_id_sha256 is distinct from p_client_id_sha256 or a.redirect_uri is distinct from p_redirect_uri then raise exception 'google_mail_authorization_required' using errcode='42501';end if;
 if a.status<>'pending' or a.expires_at<=clock_timestamp() then raise exception 'google_mail_authorization_changed' using errcode='40001';end if;
 update app_private.fulfillment_google_mail_authorizations set status='exchanging',lease_until=clock_timestamp()+interval '90 seconds' where id=a.id;
 return jsonb_build_object('authorization_id',a.id,'actor_user_id',operator_actor,'sender',a.sender,'version',a.expected_version);
exception when lock_not_available then raise exception 'google_mail_authorization_busy' using errcode='40001';end$$;
create function public.fail_google_mail_connection(p_state_sha256 text) returns void
language plpgsql security definer set search_path='' as $$
declare operator_actor uuid:=app_private.require_strada_administrator();
begin
 update app_private.fulfillment_google_mail_authorizations set status='failed' where state_sha256=p_state_sha256 and actor_user_id=operator_actor and status in('pending','exchanging');
end$$;
create function public.save_google_mail_connection(p_authorization uuid,p_credential jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a app_private.fulfillment_google_mail_authorizations;c app_private.fulfillment_staff_mail_connection;receipt jsonb;fingerprint text;
begin
 if not app_private.valid_google_mail_envelope(p_credential) then raise exception 'google_mail_credential_invalid' using errcode='22023';end if;
 select * into a from app_private.fulfillment_google_mail_authorizations where id=p_authorization for update nowait;
 if a.id is null then raise exception 'google_mail_authorization_required' using errcode='42501';end if;
 perform app_private.lock_strada_administrator(a.actor_user_id);
 if a.client_id_sha256 is distinct from p_credential->>'client_id_sha256' then raise exception 'google_mail_application_changed' using errcode='42501';end if;
 -- This fingerprint detects identical encrypted-save replays; it is not an encryption key.
 fingerprint:=encode(sha256(convert_to(p_credential::text,'UTF8')),'hex');
 if a.status='completed' then
  if a.credential_sha256 is distinct from fingerprint then raise exception 'google_mail_save_reused' using errcode='23505';end if;
  return a.result;
 end if;
 if a.status<>'exchanging' or a.expires_at<=clock_timestamp() or a.lease_until is null or a.lease_until<=clock_timestamp() then raise exception 'google_mail_authorization_expired' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('staff_mail_connection',0));
 if a.expires_at<=clock_timestamp() or a.lease_until is null or a.lease_until<=clock_timestamp() then raise exception 'google_mail_authorization_expired' using errcode='42501';end if;
 select * into c from app_private.fulfillment_staff_mail_connection where singleton for update;
 if coalesce(c.version,0)<>a.expected_version then raise exception 'google_mail_connection_changed' using errcode='40001';end if;
 insert into app_private.fulfillment_staff_mail_connection(sender,credential,version,enabled,verified_at,updated_by)
 values(a.sender,p_credential,a.expected_version+1,true,clock_timestamp(),a.actor_user_id)
 on conflict(singleton) do update set sender=excluded.sender,credential=excluded.credential,version=excluded.version,enabled=true,verified_at=excluded.verified_at,updated_at=clock_timestamp(),updated_by=excluded.updated_by;
 receipt:=jsonb_build_object('configured',true,'sender',a.sender,'version',a.expected_version+1,'method','google_oauth');
 update app_private.fulfillment_google_mail_authorizations set status='completed',credential_sha256=fingerprint,result=receipt where id=a.id;
 insert into app_private.fulfillment_staff_mail_events(actor_user_id,event_kind,details)values(a.actor_user_id,'sender_google_connected',receipt||jsonb_build_object('authorization_id',a.id));
 return receipt;
exception when lock_not_available then raise exception 'google_mail_connection_busy' using errcode='40001';end$$;
create function public.rotate_google_mail_refresh_token(p_version integer,p_previous jsonb,p_credential jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c app_private.fulfillment_staff_mail_connection;
begin
 if not app_private.valid_google_mail_envelope(p_previous) or not app_private.valid_google_mail_envelope(p_credential)
  or p_previous->>'subject' is distinct from p_credential->>'subject' or p_previous->>'client_id_sha256' is distinct from p_credential->>'client_id_sha256' then raise exception 'google_mail_rotation_invalid' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('staff_mail_connection',0));
 select * into c from app_private.fulfillment_staff_mail_connection where singleton and enabled for update;
 if c.version is null or c.version is distinct from p_version then raise exception 'google_mail_connection_changed' using errcode='40001';end if;
 if c.credential=p_credential then return jsonb_build_object('rotated',true,'version',c.version);end if;
 if c.credential is distinct from p_previous then raise exception 'google_mail_credential_changed' using errcode='40001';end if;
 update app_private.fulfillment_staff_mail_connection set credential=p_credential,updated_at=clock_timestamp() where singleton;
 insert into app_private.fulfillment_staff_mail_events(event_kind,details)values('sender_google_refresh_rotated',jsonb_build_object('source','server_google_refresh','version',c.version));
 return jsonb_build_object('rotated',true,'version',c.version);
end$$;
create function public.read_google_mail_connection() returns jsonb language plpgsql security definer set search_path='' as $$
declare c app_private.fulfillment_staff_mail_connection;
begin
 perform app_private.require_strada_administrator();select * into c from app_private.fulfillment_staff_mail_connection where singleton;
 return jsonb_build_object('configured',coalesce(c.enabled,false),'sender',c.sender,'version',coalesce(c.version,0),'verified_at',c.verified_at,
 'method',case when not coalesce(c.enabled,false) then 'none' when c.credential->>'kind'='google_oauth' then 'google_oauth' else 'google_app_password' end);
end$$;
-- Legacy SMTP payloads stay unchanged; Google workers also bind connection version.
create or replace function public.acquire_staff_invitation_delivery(p_attempt uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a app_private.fulfillment_staff_mail_attempts;i public.fulfillment_staff_invitations;c app_private.fulfillment_staff_mail_connection;company text;
begin
 select * into a from app_private.fulfillment_staff_mail_attempts where id=p_attempt;
 if a.id is null then return null;end if;
 -- Same lock order as the user claim: invitation before attempt.
 select * into i from public.fulfillment_staff_invitations where id=a.invitation_id for share nowait;
 select * into a from app_private.fulfillment_staff_mail_attempts where id=p_attempt for update nowait;
 if a.state<>'claimed' or a.lease_until<=clock_timestamp() then return null;end if;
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
 return jsonb_build_object('attempt_id',a.id,'invitation_id',i.id,'sender',c.sender,'recipient',a.recipient,'company',company,'credential',c.credential)||case when c.credential->>'kind'='google_oauth' then jsonb_build_object('connection_version',c.version) else '{}'::jsonb end;
end$$;
create or replace function public.acquire_client_owner_invitation_delivery(p_attempt uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a app_private.fulfillment_client_owner_mail_attempts;i app_private.fulfillment_client_onboardings;c app_private.fulfillment_staff_mail_connection;company text;
begin
 select * into a from app_private.fulfillment_client_owner_mail_attempts where id=p_attempt;
 if a.id is null then return null;end if;
 -- Same lock order as the user claim: invitation before attempt.
 select * into i from app_private.fulfillment_client_onboardings where id=a.invitation_id for share nowait;
 select * into a from app_private.fulfillment_client_owner_mail_attempts where id=p_attempt for update nowait;
 if a.state<>'claimed' or a.lease_until<=clock_timestamp() then return null;end if;
 select * into c from app_private.fulfillment_staff_mail_connection where singleton and enabled and version=a.connection_version for share;
 if c.version is null or i.status<>'pending' or i.expires_at<=now() or i.version<>a.invitation_version or i.owner_email<>a.recipient or not app_private.can_manage_client_owner_mail(a.actor_user_id,i) then
  update app_private.fulfillment_client_owner_mail_attempts set state='failed',finished_at=clock_timestamp() where id=a.id;
  insert into app_private.fulfillment_client_owner_mail_events(attempt_id,actor_user_id,event_kind,details)values(a.id,a.actor_user_id,'delivery_cancelled','{}');return null;
 end if;
 begin
  perform app_private.lock_client_owner_mail_sender(a.actor_user_id,i);
 exception when lock_not_available or insufficient_privilege or serialization_failure then
  update app_private.fulfillment_client_owner_mail_attempts set state='failed',finished_at=clock_timestamp() where id=a.id;
  insert into app_private.fulfillment_client_owner_mail_events(attempt_id,actor_user_id,event_kind,details)values(a.id,a.actor_user_id,'delivery_cancelled','{}');return null;
 end;
 select name into company from public.tenants where id=i.client_tenant_id;
 update app_private.fulfillment_client_owner_mail_attempts set state='sending' where id=a.id;
 insert into app_private.fulfillment_client_owner_mail_events(attempt_id,actor_user_id,event_kind,details)values(a.id,a.actor_user_id,'delivery_started','{}');
 return jsonb_build_object('attempt_id',a.id,'invitation_id',i.id,'sender',c.sender,'recipient',a.recipient,'company',company,'credential',c.credential)||case when c.credential->>'kind'='google_oauth' then jsonb_build_object('connection_version',c.version) else '{}'::jsonb end;
end$$;

revoke all on function public.begin_google_mail_connection(text,integer,text,text,text,uuid),public.claim_google_mail_connection(text,text,text),public.fail_google_mail_connection(text),public.read_google_mail_connection() from public,anon,authenticated,service_role;
grant execute on function public.begin_google_mail_connection(text,integer,text,text,text,uuid),public.claim_google_mail_connection(text,text,text),public.fail_google_mail_connection(text),public.read_google_mail_connection() to authenticated;
revoke all on function public.save_google_mail_connection(uuid,jsonb),public.rotate_google_mail_refresh_token(integer,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.save_google_mail_connection(uuid,jsonb),public.rotate_google_mail_refresh_token(integer,jsonb,jsonb) to service_role;
commit;
