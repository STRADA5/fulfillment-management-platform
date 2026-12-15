-- Emailed bearer offers, immutable acceptance and recoverable owner notifications.
-- Does not create orders, reserve stock, provision accounts or collect payment.
begin;
create table app_private.fulfillment_quote_offer_links(
 token_hash text primary key check(token_hash~'^[a-f0-9]{64}$'),
 attempt_id uuid not null unique references app_private.fulfillment_quote_mail_attempts(id),
 quote_id uuid not null references app_private.fulfillment_client_quotes(id),
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null default clock_timestamp()+interval '30 days'
);
create table app_private.fulfillment_quote_acceptances(
 id uuid primary key default gen_random_uuid(),quote_id uuid not null unique references app_private.fulfillment_client_quotes(id),
 token_hash text not null references app_private.fulfillment_quote_offer_links(token_hash),
 accepted_at timestamptz not null default clock_timestamp(),acceptance_method text not null default 'emailed_link' check(acceptance_method='emailed_link')
);
create table app_private.fulfillment_quote_acceptance_notifications(
 id uuid primary key default gen_random_uuid(),acceptance_id uuid not null references app_private.fulfillment_quote_acceptances(id),
 state text not null check(state in ('sending','sent','failed','unconfirmed')),recipient text not null,
 sender text not null,connection_version integer not null,provider_message_id text,
 started_at timestamptz not null default clock_timestamp(),finished_at timestamptz
);
create unique index quote_acceptance_one_sending on app_private.fulfillment_quote_acceptance_notifications(acceptance_id)where state='sending';
create index quote_acceptance_notification_history on app_private.fulfillment_quote_acceptance_notifications(acceptance_id,started_at desc,id desc);
create index quote_acceptance_recent on app_private.fulfillment_quote_acceptances(accepted_at desc,quote_id);
create table app_private.fulfillment_quote_acceptance_mail_events(
 id uuid primary key default gen_random_uuid(),attempt_id uuid not null references app_private.fulfillment_quote_acceptance_notifications(id),
 state text not null check(state in ('sending','sent','failed','unconfirmed')),recorded_at timestamptz not null default clock_timestamp()
);
alter table app_private.fulfillment_quote_offer_links enable row level security;
alter table app_private.fulfillment_quote_acceptances enable row level security;
alter table app_private.fulfillment_quote_acceptance_notifications enable row level security;
alter table app_private.fulfillment_quote_acceptance_mail_events enable row level security;
revoke all on app_private.fulfillment_quote_offer_links,app_private.fulfillment_quote_acceptances,app_private.fulfillment_quote_acceptance_notifications,app_private.fulfillment_quote_acceptance_mail_events from public,anon,authenticated,service_role;
create trigger protect_quote_offer_link before update or delete on app_private.fulfillment_quote_offer_links for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger protect_quote_acceptance before update or delete on app_private.fulfillment_quote_acceptances for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger protect_quote_acceptance_mail_event before update or delete on app_private.fulfillment_quote_acceptance_mail_events for each row execute function app_private.reject_fulfillment_immutable_change();

create function public.prepare_fulfillment_quote_offer(p_attempt uuid,p_token_hash text)returns jsonb
language plpgsql security definer set search_path='' as $f$
declare a app_private.fulfillment_quote_mail_attempts;q app_private.fulfillment_client_quotes;l app_private.fulfillment_quote_offer_links;
begin
 if auth.role()is distinct from 'service_role' then raise exception 'quote_offer_worker_required'using errcode='42501';end if;
 if p_token_hash is null or p_token_hash!~'^[a-f0-9]{64}$'then raise exception 'quote_offer_token_invalid'using errcode='22023';end if;
 select * into a from app_private.fulfillment_quote_mail_attempts where id=p_attempt for update nowait;
 if a.id is null or a.state not in ('sending','sent','unconfirmed')or not app_private.company_quote_actor_available(a.actor_user_id,a.tenant_id)then return jsonb_build_object('ready',false);end if;
 select * into q from app_private.fulfillment_client_quotes where id=a.quote_id for update nowait;
 if app_private.quote_is_deleted(q.tenant_id,q.id)or exists(select 1 from app_private.fulfillment_quote_revisions where previous_quote_id=q.id)then return jsonb_build_object('ready',false);end if;
 select * into l from app_private.fulfillment_quote_offer_links where attempt_id=p_attempt;
 if l.attempt_id is not null then
  if l.token_hash<>p_token_hash then raise exception 'quote_offer_original_conflict'using errcode='23505';end if;
 else insert into app_private.fulfillment_quote_offer_links(token_hash,attempt_id,quote_id)values(p_token_hash,p_attempt,q.id)returning * into l;end if;
 return jsonb_build_object('ready',true,'quote_id',q.id,'expires_at',l.expires_at);
exception when lock_not_available then raise exception 'quote_offer_busy'using errcode='40001';end$f$;
revoke all on function public.prepare_fulfillment_quote_offer(uuid,text)from public,anon,authenticated;
grant execute on function public.prepare_fulfillment_quote_offer(uuid,text)to service_role;

create function public.read_emailed_fulfillment_quote(p_token_hash text)returns jsonb
language plpgsql stable security definer set search_path='' as $f$
declare l app_private.fulfillment_quote_offer_links;q app_private.fulfillment_client_quotes;a app_private.fulfillment_quote_acceptances;safe_quote jsonb;
begin
 if auth.role()is distinct from 'service_role'then raise exception 'quote_offer_worker_required'using errcode='42501';end if;
 if p_token_hash is null or p_token_hash!~'^[a-f0-9]{64}$'then return jsonb_build_object('state','unavailable');end if;
 select * into l from app_private.fulfillment_quote_offer_links where token_hash=p_token_hash;
 if l.token_hash is null or l.expires_at<=now()then return jsonb_build_object('state','unavailable');end if;
 select * into q from app_private.fulfillment_client_quotes where id=l.quote_id;
 if not app_private.company_quote_actor_available(q.actor_user_id,q.tenant_id)then return jsonb_build_object('state','unavailable');end if;
 select * into a from app_private.fulfillment_quote_acceptances where quote_id=q.id;
 if a.id is null and(app_private.quote_is_deleted(q.tenant_id,q.id)or exists(select 1 from app_private.fulfillment_quote_revisions where previous_quote_id=q.id))then return jsonb_build_object('state','unavailable');end if;
 select jsonb_object_agg(k,v)into safe_quote from jsonb_each(q.result)as x(k,v)where k=any(array['quote_number','company_name','customer_name','notes','lines','subtotal_cents','currency','discount','shipping','shipping_extra_cents','discount_cents','shipping_cents','total_cents']);
 -- The recipient gets product descriptions and quoted amounts, never internal book/cost/source authority.
 safe_quote:=safe_quote||jsonb_build_object('lines',(select jsonb_agg(jsonb_build_object('name',x->>'name','specification',x->>'specification','units_per_pack',x->'units_per_pack','quantity',x->'quantity','unit_price_cents',x->'unit_price_cents','line_total_cents',x->'line_total_cents'))from jsonb_array_elements(q.lines)x));
 return jsonb_build_object('state',case when a.id is null then 'offered'else 'accepted'end,'quote',safe_quote,'expires_at',l.expires_at,'accepted_at',a.accepted_at);
end$f$;
revoke all on function public.read_emailed_fulfillment_quote(text)from public,anon,authenticated;
grant execute on function public.read_emailed_fulfillment_quote(text)to service_role;

create function public.accept_emailed_fulfillment_quote(p_token_hash text)returns jsonb
language plpgsql security definer set search_path='' as $f$
declare l app_private.fulfillment_quote_offer_links;q app_private.fulfillment_client_quotes;a app_private.fulfillment_quote_acceptances;
begin
 if auth.role()is distinct from 'service_role'then raise exception 'quote_offer_worker_required'using errcode='42501';end if;
 if p_token_hash is null or p_token_hash!~'^[a-f0-9]{64}$'then return jsonb_build_object('state','unavailable');end if;
 select * into l from app_private.fulfillment_quote_offer_links where token_hash=p_token_hash;
 if l.token_hash is null or l.expires_at<=now()then return jsonb_build_object('state','unavailable');end if;
 select * into q from app_private.fulfillment_client_quotes where id=l.quote_id for update nowait;
 if not app_private.company_quote_actor_available(q.actor_user_id,q.tenant_id)then return jsonb_build_object('state','unavailable');end if;
 select * into a from app_private.fulfillment_quote_acceptances where quote_id=q.id;
 if a.id is not null then return jsonb_build_object('state','accepted','quote_id',q.id,'accepted_at',a.accepted_at,'newly_accepted',false);end if;
 if app_private.quote_is_deleted(q.tenant_id,q.id)or exists(select 1 from app_private.fulfillment_quote_revisions where previous_quote_id=q.id)then return jsonb_build_object('state','unavailable');end if;
 insert into app_private.fulfillment_quote_acceptances(quote_id,token_hash)values(q.id,p_token_hash)returning * into a;
 return jsonb_build_object('state','accepted','quote_id',q.id,'accepted_at',a.accepted_at,'newly_accepted',true);
exception when lock_not_available then raise exception 'quote_acceptance_busy'using errcode='40001';end$f$;
revoke all on function public.accept_emailed_fulfillment_quote(text)from public,anon,authenticated;
grant execute on function public.accept_emailed_fulfillment_quote(text)to service_role;

create function app_private.quote_acceptance_notification_status(p_acceptance uuid)returns text language sql stable security definer set search_path=''as $f$
 select coalesce((select case when n.state='sending'and n.started_at<now()-interval '5 minutes'then 'unconfirmed'else n.state end from app_private.fulfillment_quote_acceptance_notifications n where acceptance_id=p_acceptance order by started_at desc,id desc limit 1),'not_sent');
$f$;
revoke all on function app_private.quote_acceptance_notification_status(uuid)from public,anon,authenticated,service_role;
create function public.read_fulfillment_quote_acceptance(p_tenant uuid,p_quote uuid)returns jsonb
language plpgsql stable security definer set search_path=''as $f$
declare a app_private.fulfillment_quote_acceptances;
begin
 perform app_private.require_company_quote_actor(p_tenant);
 if not exists(select 1 from app_private.fulfillment_client_quotes where id=p_quote and tenant_id=p_tenant)then raise exception 'quote_unavailable'using errcode='42501';end if;
 select * into a from app_private.fulfillment_quote_acceptances where quote_id=p_quote;
 return jsonb_build_object('quote_id',p_quote,'tenant_id',p_tenant,'state',case when a.id is null then 'not_accepted'else 'accepted'end,'accepted_at',a.accepted_at,'notification',case when a.id is null then 'not_sent'else app_private.quote_acceptance_notification_status(a.id)end);
end$f$;
revoke all on function public.read_fulfillment_quote_acceptance(uuid,uuid)from public,anon,service_role;
grant execute on function public.read_fulfillment_quote_acceptance(uuid,uuid)to authenticated;
create function public.list_fulfillment_quote_acceptances(p_tenant uuid)returns jsonb
language plpgsql stable security definer set search_path=''as $f$
begin
 perform app_private.require_company_quote_actor(p_tenant);
 return coalesce((select jsonb_agg(t.result order by t.accepted_at desc,t.quote_id)from(select a.accepted_at,a.quote_id,jsonb_build_object('quote_id',q.id,'quote_number',q.quote_number,'customer_name',q.customer_name,'accepted_at',a.accepted_at,'superseded',exists(select 1 from app_private.fulfillment_quote_revisions where previous_quote_id=q.id),'deleted',app_private.quote_is_deleted(q.tenant_id,q.id),'notification',app_private.quote_acceptance_notification_status(a.id))result from app_private.fulfillment_quote_acceptances a join app_private.fulfillment_client_quotes q on q.id=a.quote_id where q.tenant_id=p_tenant order by a.accepted_at desc,a.quote_id limit 20)t),'[]'::jsonb);
end$f$;
revoke all on function public.list_fulfillment_quote_acceptances(uuid)from public,anon,service_role;
grant execute on function public.list_fulfillment_quote_acceptances(uuid)to authenticated;

create function public.acquire_quote_acceptance_notification(p_quote uuid,p_retry boolean,p_unconfirmed_ack boolean)returns jsonb
language plpgsql security definer set search_path=''as $f$
declare a app_private.fulfillment_quote_acceptances;q app_private.fulfillment_client_quotes;n app_private.fulfillment_quote_acceptance_notifications;c app_private.fulfillment_staff_mail_connection;recipient_email text;attempt uuid;
begin
 if auth.role()is distinct from 'service_role'then raise exception 'quote_notification_worker_required'using errcode='42501';end if;
 if p_retry is null or p_unconfirmed_ack is null then raise exception 'quote_notification_input_invalid'using errcode='22023';end if;
 select * into a from app_private.fulfillment_quote_acceptances where quote_id=p_quote for update nowait;
 if a.id is null then return jsonb_build_object('acquired',false);end if;
 select * into n from app_private.fulfillment_quote_acceptance_notifications where acceptance_id=a.id order by started_at desc,id desc limit 1 for update nowait;
 if n.state='sending'and n.started_at<now()-interval '5 minutes'then update app_private.fulfillment_quote_acceptance_notifications set state='unconfirmed',finished_at=clock_timestamp()where id=n.id;insert into app_private.fulfillment_quote_acceptance_mail_events(attempt_id,state)values(n.id,'unconfirmed');n.state:='unconfirmed';end if;
 if n.state in ('sending','sent')or(n.id is not null and not p_retry)or(n.state='unconfirmed'and not p_unconfirmed_ack)then return jsonb_build_object('acquired',false);end if;
 select * into q from app_private.fulfillment_client_quotes where id=p_quote;
 if not app_private.company_quote_actor_available(q.actor_user_id,q.tenant_id)then return jsonb_build_object('acquired',false);end if;
 -- Notify an active, confirmed company owner. Provider managers are the fallback for operator companies without a direct owner record.
 select lower(u.email)into recipient_email from auth.users u
 where u.email_confirmed_at is not null and u.deleted_at is null and(u.banned_until is null or u.banned_until<now())
 and app_private.company_quote_actor_available(u.id,q.tenant_id)
 and(app_private.is_direct_tenant_owner(u.id,q.tenant_id)
 or exists(select 1 from public.fulfillment_client_members m where m.client_tenant_id=q.tenant_id and m.user_id=u.id and m.role='client_owner'and m.status='active')
 or exists(select 1 from public.fulfillment_provider_members m join public.fulfillment_provider_accounts p on p.id=m.provider_id where p.operator_tenant_id=q.tenant_id and p.status='active'and m.user_id=u.id and m.status='active'and m.role='provider_manager'))
 order by app_private.is_direct_tenant_owner(u.id,q.tenant_id)desc,(u.id=q.actor_user_id)desc,u.id limit 1;
 if recipient_email is null or recipient_email!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'then return jsonb_build_object('acquired',false);end if;
 select * into c from app_private.fulfillment_staff_mail_connection where singleton and enabled and verified_at is not null and credential->'version'='2'::jsonb for share nowait;
 if c.singleton is null then return jsonb_build_object('acquired',false);end if;
 insert into app_private.fulfillment_quote_acceptance_notifications(acceptance_id,state,recipient,sender,connection_version)values(a.id,'sending',recipient_email,c.sender,c.version)returning id into attempt;
 insert into app_private.fulfillment_quote_acceptance_mail_events(attempt_id,state)values(attempt,'sending');
 return jsonb_build_object('acquired',true,'attempt_id',attempt,'quote_id',q.id,'tenant_id',q.tenant_id,'quote_number',q.quote_number,'customer_name',q.customer_name,'accepted_at',a.accepted_at,'recipient',recipient_email,'sender',c.sender,'credential',c.credential,'connection_version',c.version);
exception when lock_not_available then raise exception 'quote_notification_busy'using errcode='40001';end$f$;
revoke all on function public.acquire_quote_acceptance_notification(uuid,boolean,boolean)from public,anon,authenticated;
grant execute on function public.acquire_quote_acceptance_notification(uuid,boolean,boolean)to service_role;
create function public.finish_quote_acceptance_notification(p_attempt uuid,p_state text,p_message_id text)returns jsonb
language plpgsql security definer set search_path=''as $f$
declare n app_private.fulfillment_quote_acceptance_notifications;
begin
 if auth.role()is distinct from 'service_role'then raise exception 'quote_notification_worker_required'using errcode='42501';end if;
 if p_state is null or p_state not in ('sent','failed','unconfirmed')or(p_state='sent'and(p_message_id is null or p_message_id!~'^gmail:[a-fA-F0-9]{1,64}$'))or(p_state<>'sent'and p_message_id is not null)then raise exception 'quote_notification_proof_invalid'using errcode='22023';end if;
 select * into n from app_private.fulfillment_quote_acceptance_notifications where id=p_attempt for update nowait;
 if n.id is null then raise exception 'quote_notification_missing'using errcode='42501';end if;
 if n.state<>'sending'then
  if n.state<>p_state or n.provider_message_id is distinct from p_message_id then raise exception 'quote_notification_conflict'using errcode='23505';end if;
 else
  update app_private.fulfillment_quote_acceptance_notifications set state=p_state,provider_message_id=p_message_id,finished_at=clock_timestamp()where id=n.id;
  insert into app_private.fulfillment_quote_acceptance_mail_events(attempt_id,state)values(n.id,p_state);
 end if;
 return jsonb_build_object('state',p_state,'attempt_id',n.id);
exception when lock_not_available then raise exception 'quote_notification_busy'using errcode='40001';end$f$;
revoke all on function public.finish_quote_acceptance_notification(uuid,text,text)from public,anon,authenticated;
grant execute on function public.finish_quote_acceptance_notification(uuid,text,text)to service_role;
commit;


