-- Owner invitation delivery is separate from staff invitations; never grants membership.
begin;
create table app_private.fulfillment_client_owner_mail_attempts(
 id uuid primary key default gen_random_uuid(),invitation_id uuid not null references app_private.fulfillment_client_onboardings(id),
 actor_user_id uuid not null references auth.users(id),request_id uuid not null,payload jsonb not null,
 invitation_version integer not null,connection_version integer not null,sender text not null,recipient text not null,
 state text not null check(state in('claimed','sending','sent','failed','unconfirmed')),
 created_at timestamptz not null default now(),lease_until timestamptz not null,finished_at timestamptz,message_id text,
 unique(actor_user_id,request_id),check(state<>'sent' or (message_id is not null and length(message_id) between 1 and 512))
);
create index client_owner_mail_invitation_attempts on app_private.fulfillment_client_owner_mail_attempts(invitation_id,created_at desc,id);
create table app_private.fulfillment_client_owner_mail_events(
 id uuid primary key default gen_random_uuid(),attempt_id uuid references app_private.fulfillment_client_owner_mail_attempts(id),
 actor_user_id uuid references auth.users(id),event_kind text not null,details jsonb not null,recorded_at timestamptz not null default now()
);
alter table app_private.fulfillment_client_owner_mail_attempts enable row level security;
alter table app_private.fulfillment_client_owner_mail_events enable row level security;
revoke all on app_private.fulfillment_client_owner_mail_attempts,app_private.fulfillment_client_owner_mail_events from public,anon,authenticated,service_role;
create trigger protect_client_owner_mail_events before update or delete on app_private.fulfillment_client_owner_mail_events for each row execute function app_private.reject_fulfillment_immutable_change();
create function app_private.can_manage_client_owner_mail(p_actor uuid,i app_private.fulfillment_client_onboardings) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u where u.id=p_actor and u.email_confirmed_at is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()))
 and exists(select 1 from public.fulfillment_provider_accounts p
  join public.tenants t on t.id=p.operator_tenant_id and t.status='active' and t.deleted_at is null
  join public.fulfillment_provider_members m on m.provider_id=p.id and m.user_id=p_actor and m.role='provider_manager' and m.status='active'
  join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled'
  join public.fulfillment_client_relationships r on r.id=i.relationship_id and r.provider_id=p.id and r.client_tenant_id=i.client_tenant_id
  join public.tenants c on c.id=i.client_tenant_id and c.deleted_at is null
  where p.id=i.provider_id and p.status='active');
$$;
revoke all on function app_private.can_manage_client_owner_mail(uuid,app_private.fulfillment_client_onboardings) from public,anon,authenticated,service_role;
create function app_private.lock_client_owner_mail_sender(actor uuid,i app_private.fulfillment_client_onboardings) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not app_private.can_manage_client_owner_mail(actor,i) then raise exception 'client_owner_mail_denied' using errcode='42501';end if;
 perform 1 from public.fulfillment_provider_members m join public.fulfillment_provider_accounts p on p.id=m.provider_id where m.provider_id=i.provider_id and m.user_id=actor for share of m,p nowait;
 perform 1 from auth.users where id=actor for share nowait;
 perform 1 from public.tenants t where t.id=i.client_tenant_id or t.id=(select operator_tenant_id from public.fulfillment_provider_accounts where id=i.provider_id) order by t.id for share nowait;
 perform 1 from public.fulfillment_client_relationships where id=i.relationship_id for share nowait;
 perform 1 from public.fulfillment_provider_services where provider_id=i.provider_id and service_key='fulfillment' for share nowait;
 if not app_private.can_manage_client_owner_mail(actor,i) or not public.client_workspace_invitation_eligible(i.id,i.owner_email) then raise exception 'client_owner_mail_denied' using errcode='42501';end if;
end$$;
revoke all on function app_private.lock_client_owner_mail_sender(uuid,app_private.fulfillment_client_onboardings) from public,anon,authenticated,service_role;
create function app_private.client_owner_mail_summary(a app_private.fulfillment_client_owner_mail_attempts) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('state',case when a.state='sending' and a.lease_until<=now() then 'unconfirmed' when a.state='claimed' and a.lease_until<=now() then 'failed' when a.state in('claimed','sending') then 'sending' else a.state end,'attempt_id',a.id,'sent_at',case when a.state='sent' then a.finished_at end);
$$;
revoke all on function app_private.client_owner_mail_summary(app_private.fulfillment_client_owner_mail_attempts) from public,anon,authenticated,service_role;
create function public.begin_client_owner_invitation_delivery(p_invitation uuid,p_version integer,p_request uuid,p_resend boolean,p_unconfirmed_ack boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();i app_private.fulfillment_client_onboardings;c app_private.fulfillment_staff_mail_connection;a app_private.fulfillment_client_owner_mail_attempts;payload jsonb;
begin
 if coalesce(auth.jwt()->>'role','')<>'authenticated' or p_request is null or p_resend is null or p_unconfirmed_ack is null then raise exception 'staff_mail_delivery_invalid' using errcode='22023';end if;
 select * into i from app_private.fulfillment_client_onboardings where id=p_invitation for update nowait;
 if i.id is null or not app_private.can_manage_client_owner_mail(actor,i) then raise exception 'staff_mail_delivery_denied' using errcode='42501';end if;
 perform app_private.lock_client_owner_mail_sender(actor,i);
 if i.status<>'pending' or i.expires_at<=now() or i.version is distinct from p_version then raise exception 'staff_invitation_changed' using errcode='40001';end if;
 perform pg_advisory_xact_lock(hashtextextended('client_owner_mail_delivery_rate',0));
 payload:=jsonb_build_object('invitation',p_invitation,'version',p_version,'resend',p_resend,'unconfirmed_ack',p_unconfirmed_ack);
 select * into a from app_private.fulfillment_client_owner_mail_attempts where actor_user_id=actor and request_id=p_request;
 if a.id is not null then
  if a.payload<>payload then raise exception 'staff_mail_request_reused' using errcode='23505';end if;
  return app_private.client_owner_mail_summary(a)||jsonb_build_object('can_send',a.state='claimed' and a.lease_until>now());
 end if;
 select * into c from app_private.fulfillment_staff_mail_connection where singleton and enabled for share nowait;
 if c.version is null then return jsonb_build_object('state','setup_required','can_send',false);end if;
 select * into a from app_private.fulfillment_client_owner_mail_attempts where invitation_id=i.id order by created_at desc,id desc limit 1 for update;
 if a.id is not null then
  if a.state in('claimed','sending') and a.lease_until>now() then return app_private.client_owner_mail_summary(a)||jsonb_build_object('can_send',false);end if;
  if (a.state='unconfirmed' or (a.state='sending' and a.lease_until<=now())) and not p_unconfirmed_ack then return jsonb_build_object('state','unconfirmed','can_send',false);end if;
  if a.state='sent' and not p_resend then return app_private.client_owner_mail_summary(a)||jsonb_build_object('can_send',false);end if;
  if a.state='sent' and a.finished_at>now()-interval '30 seconds' then return jsonb_build_object('state','rate_limited','can_send',false);end if;
 end if;
 if (select count(*) from app_private.fulfillment_client_owner_mail_attempts where actor_user_id=actor and created_at>now()-interval '10 minutes')>=50 or
  (select count(*) from app_private.fulfillment_client_owner_mail_attempts where created_at>now()-interval '1 hour')>=200 then return jsonb_build_object('state','rate_limited','can_send',false);end if;
 insert into app_private.fulfillment_client_owner_mail_attempts(invitation_id,actor_user_id,request_id,payload,invitation_version,connection_version,sender,recipient,state,lease_until)
 values(i.id,actor,p_request,payload,i.version,c.version,c.sender,i.owner_email,'claimed',clock_timestamp()+interval '90 seconds') returning * into a;
 insert into app_private.fulfillment_client_owner_mail_events(attempt_id,actor_user_id,event_kind,details)values(a.id,actor,'delivery_claimed',jsonb_build_object('invitation_id',i.id));
 return app_private.client_owner_mail_summary(a)||jsonb_build_object('can_send',true);
exception when lock_not_available then raise exception 'staff_mail_delivery_busy' using errcode='40001';end$$;

create function public.acquire_client_owner_invitation_delivery(p_attempt uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a app_private.fulfillment_client_owner_mail_attempts;i app_private.fulfillment_client_onboardings;c app_private.fulfillment_staff_mail_connection;company text;
begin
 select * into a from app_private.fulfillment_client_owner_mail_attempts where id=p_attempt;
 if a.id is null then return null;end if;
 -- Same lock order as the user claim: invitation before attempt.
 select * into i from app_private.fulfillment_client_onboardings where id=a.invitation_id for share nowait;
 select * into a from app_private.fulfillment_client_owner_mail_attempts where id=p_attempt for update nowait;
 if a.state<>'claimed' or a.lease_until<=now() then return null;end if;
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
 return jsonb_build_object('attempt_id',a.id,'invitation_id',i.id,'sender',c.sender,'recipient',a.recipient,'company',company,'credential',c.credential);
end$$;
create function public.finish_client_owner_invitation_delivery(p_attempt uuid,p_state text,p_message_id text) returns jsonb language plpgsql security definer set search_path='' as $$
declare a app_private.fulfillment_client_owner_mail_attempts;
begin
 if p_state is null or p_state not in('sent','failed','unconfirmed') or (p_state='sent' and (p_message_id is null or length(p_message_id) not between 1 and 512 or p_message_id~'[[:cntrl:]]')) or (p_state<>'sent' and p_message_id is not null) then raise exception 'staff_mail_result_invalid' using errcode='22023';end if;
 select * into a from app_private.fulfillment_client_owner_mail_attempts where id=p_attempt for update;
 if a.id is null then raise exception 'staff_mail_attempt_required' using errcode='42501';end if;
 if a.state in('sent','failed','unconfirmed') then
  if a.state<>p_state or a.message_id is distinct from p_message_id then raise exception 'staff_mail_result_changed' using errcode='23505';end if;
  return app_private.client_owner_mail_summary(a);
 end if;
 if a.state<>'sending' then raise exception 'staff_mail_attempt_not_started' using errcode='42501';end if;
 update app_private.fulfillment_client_owner_mail_attempts set state=p_state,message_id=p_message_id,finished_at=clock_timestamp() where id=a.id returning * into a;
 insert into app_private.fulfillment_client_owner_mail_events(attempt_id,actor_user_id,event_kind,details)values(a.id,a.actor_user_id,'delivery_'||p_state,jsonb_build_object('message_id',p_message_id));
 return app_private.client_owner_mail_summary(a);
end$$;
create function public.read_client_owner_invitation_delivery(p_invitation uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();i app_private.fulfillment_client_onboardings;a app_private.fulfillment_client_owner_mail_attempts;
begin
 select * into i from app_private.fulfillment_client_onboardings where id=p_invitation;
 if i.id is null or not app_private.can_manage_client_owner_mail(actor,i) then raise exception 'staff_mail_delivery_denied' using errcode='42501';end if;
 select * into a from app_private.fulfillment_client_owner_mail_attempts where invitation_id=i.id order by created_at desc,id desc limit 1;
 return case when a.id is null then jsonb_build_object('state','not_sent') else app_private.client_owner_mail_summary(a) end;
end$$;

revoke all on function public.begin_client_owner_invitation_delivery(uuid,integer,uuid,boolean,boolean),public.read_client_owner_invitation_delivery(uuid) from public,anon,authenticated,service_role;
grant execute on function public.begin_client_owner_invitation_delivery(uuid,integer,uuid,boolean,boolean),public.read_client_owner_invitation_delivery(uuid) to authenticated;
revoke all on function public.acquire_client_owner_invitation_delivery(uuid),public.finish_client_owner_invitation_delivery(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.acquire_client_owner_invitation_delivery(uuid),public.finish_client_owner_invitation_delivery(uuid,text,text) to service_role;
commit;
