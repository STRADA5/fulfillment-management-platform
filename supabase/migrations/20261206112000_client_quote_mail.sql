-- Quote email attempts are separate from quote, order and invoice history.
begin;
create table app_private.fulfillment_quote_mail_attempts(id uuid primary key default gen_random_uuid(),tenant_id uuid not null references public.tenants(id),quote_id uuid not null references app_private.fulfillment_client_quotes(id),actor_user_id uuid not null,request_id uuid not null,resend boolean not null,unconfirmed_ack boolean not null,state text not null check(state in ('prepared','sending','sent','failed','unconfirmed')),provider_message_id text,created_at timestamptz not null default clock_timestamp(),started_at timestamptz,finished_at timestamptz,unique(actor_user_id,request_id));
create unique index one_quote_mail_in_progress on app_private.fulfillment_quote_mail_attempts(quote_id) where state in ('prepared','sending');
create index quote_mail_history on app_private.fulfillment_quote_mail_attempts(quote_id,created_at desc,id desc);
create table app_private.fulfillment_quote_mail_events(id uuid primary key default gen_random_uuid(),attempt_id uuid not null references app_private.fulfillment_quote_mail_attempts(id),event_kind text not null,recorded_at timestamptz not null default clock_timestamp());
alter table app_private.fulfillment_quote_mail_attempts enable row level security;alter table app_private.fulfillment_quote_mail_events enable row level security;
revoke all on app_private.fulfillment_quote_mail_attempts,app_private.fulfillment_quote_mail_events from public,anon,authenticated,service_role;
create trigger protect_quote_mail_event before update or delete on app_private.fulfillment_quote_mail_events for each row execute function app_private.reject_fulfillment_immutable_change();
create function app_private.quote_mail_summary(p_quote uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce((select jsonb_build_object('state',case when a.state='sending' and a.started_at<now()-interval '5 minutes' then 'unconfirmed' when a.state='prepared' and a.created_at<now()-interval '5 minutes' then 'failed' else a.state end,'attempt_id',a.id,'recorded_at',coalesce(a.finished_at,a.started_at,a.created_at)) from app_private.fulfillment_quote_mail_attempts a where a.quote_id=p_quote order by a.created_at desc,a.id desc limit 1),jsonb_build_object('state','not_sent'));
$$;
revoke all on function app_private.quote_mail_summary(uuid) from public,anon,authenticated,service_role;
create function public.read_fulfillment_quote_email(p_tenant uuid,p_quote uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin perform app_private.require_company_quote_actor(p_tenant);if not exists(select 1 from app_private.fulfillment_client_quotes where id=p_quote and tenant_id=p_tenant) then raise exception 'client_quote_unavailable' using errcode='42501';end if;return app_private.quote_mail_summary(p_quote);end$$;
revoke all on function public.read_fulfillment_quote_email(uuid,uuid) from public,anon,service_role;grant execute on function public.read_fulfillment_quote_email(uuid,uuid) to authenticated;
create function public.begin_fulfillment_quote_email(p_tenant uuid,p_quote uuid,p_request uuid,p_resend boolean,p_unconfirmed_ack boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_company_quote_actor(p_tenant);quote app_private.fulfillment_client_quotes;old app_private.fulfillment_quote_mail_attempts;latest app_private.fulfillment_quote_mail_attempts;attempt uuid;
begin
 if p_quote is null or p_request is null or p_resend is null or p_unconfirmed_ack is null then raise exception 'quote_mail_input_invalid' using errcode='22023';end if;
 if not pg_try_advisory_xact_lock(hashtextextended('quote-mail:'||p_quote::text,0)) then raise exception 'quote_mail_busy' using errcode='40001';end if;
 select * into quote from app_private.fulfillment_client_quotes where id=p_quote and tenant_id=p_tenant;if not found then raise exception 'client_quote_unavailable' using errcode='42501';end if;
 select * into old from app_private.fulfillment_quote_mail_attempts where actor_user_id=actor and request_id=p_request;
 if found then if old.quote_id<>p_quote or old.tenant_id<>p_tenant or old.resend<>p_resend or old.unconfirmed_ack<>p_unconfirmed_ack then raise exception 'quote_mail_request_conflict' using errcode='23505';end if;return jsonb_build_object('state',old.state,'attempt_id',old.id,'recorded_at',coalesce(old.finished_at,old.started_at,old.created_at));end if;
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
end$$;
revoke all on function public.begin_fulfillment_quote_email(uuid,uuid,uuid,boolean,boolean) from public,anon,service_role;grant execute on function public.begin_fulfillment_quote_email(uuid,uuid,uuid,boolean,boolean) to authenticated;
create function public.acquire_fulfillment_quote_email(p_attempt uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a app_private.fulfillment_quote_mail_attempts;c app_private.fulfillment_staff_mail_connection;q app_private.fulfillment_client_quotes;
begin
 if auth.role()<>'service_role' then raise exception 'quote_mail_worker_required' using errcode='42501';end if;
 select * into a from app_private.fulfillment_quote_mail_attempts where id=p_attempt for update nowait;
 if a.id is null or a.state<>'prepared' or a.created_at<now()-interval '5 minutes' or not app_private.company_quote_actor_available(a.actor_user_id,a.tenant_id) then return jsonb_build_object('acquired',false);end if;
 select * into c from app_private.fulfillment_staff_mail_connection where singleton and enabled and verified_at is not null and credential->'version'='2'::jsonb for share nowait;
 if c.singleton is null then return jsonb_build_object('acquired',false);end if;
 select * into q from app_private.fulfillment_client_quotes where id=a.quote_id and tenant_id=a.tenant_id;
 if q.id is null or q.customer_email is null then return jsonb_build_object('acquired',false);end if;
 update app_private.fulfillment_quote_mail_attempts set state='sending',started_at=clock_timestamp() where id=a.id;insert into app_private.fulfillment_quote_mail_events(attempt_id,event_kind) values(a.id,'sending');
 return jsonb_build_object('acquired',true,'attempt_id',a.id,'quote_id',q.id,'sender',c.sender,'credential',c.credential,'connection_version',c.version,'quote',q.result);
exception when lock_not_available then raise exception 'quote_mail_busy' using errcode='40001';end$$;
revoke all on function public.acquire_fulfillment_quote_email(uuid) from public,anon,authenticated;grant execute on function public.acquire_fulfillment_quote_email(uuid) to service_role;
create function public.finish_fulfillment_quote_email(p_attempt uuid,p_state text,p_message_id text) returns jsonb language plpgsql security definer set search_path='' as $$
declare a app_private.fulfillment_quote_mail_attempts;begin
 if auth.role()<>'service_role' then raise exception 'quote_mail_worker_required' using errcode='42501';end if;
 if p_state is null or p_state not in ('sent','failed','unconfirmed') or (p_state='sent' and (p_message_id is null or p_message_id!~'^gmail:[a-fA-F0-9]{1,64}$')) or (p_state<>'sent' and p_message_id is not null) then raise exception 'quote_mail_proof_invalid' using errcode='22023';end if;
 select * into a from app_private.fulfillment_quote_mail_attempts where id=p_attempt for update nowait;if a.id is null then raise exception 'quote_mail_attempt_unavailable' using errcode='42501';end if;
 if a.state in ('sent','failed','unconfirmed') then if a.state<>p_state or a.provider_message_id is distinct from p_message_id then raise exception 'quote_mail_terminal_conflict' using errcode='23505';end if;return app_private.quote_mail_summary(a.quote_id);end if;
 if a.state<>'sending' then raise exception 'quote_mail_not_acquired' using errcode='23514';end if;
 update app_private.fulfillment_quote_mail_attempts set state=p_state,provider_message_id=p_message_id,finished_at=clock_timestamp() where id=a.id;insert into app_private.fulfillment_quote_mail_events(attempt_id,event_kind) values(a.id,p_state);return app_private.quote_mail_summary(a.quote_id);
exception when lock_not_available then raise exception 'quote_mail_busy' using errcode='40001';end$$;
revoke all on function public.finish_fulfillment_quote_email(uuid,text,text) from public,anon,authenticated;grant execute on function public.finish_fulfillment_quote_email(uuid,text,text) to service_role;
commit;


