-- LOCAL ONLY. Durable account-scoped drafts precede reviewed stock-source changes.
begin;
create table app_private.buyer_account_source_intents(
 id uuid primary key,owner_tenant_id uuid not null references public.tenants(id),account_id uuid not null,actor_user_id uuid not null references auth.users(id),
 request_id uuid not null,audit_id uuid not null unique references public.bulk_buyer_audit(id),input jsonb not null,context jsonb not null,
 review jsonb not null,created_at timestamptz not null,unique(actor_user_id,request_id),
 foreign key(account_id,owner_tenant_id) references public.bulk_buyer_accounts(id,tenant_id)
);
create index buyer_account_source_intent_discovery on app_private.buyer_account_source_intents(owner_tenant_id,account_id,actor_user_id,id);
create table app_private.buyer_account_source_intent_terminals(
 intent_id uuid primary key references app_private.buyer_account_source_intents(id),status text not null check(status in('saved','abandoned')),
 audit_id uuid not null references public.bulk_buyer_audit(id),source_event_id uuid unique references app_private.buyer_account_source_events(id),
 reason text,result jsonb,created_at timestamptz not null,
 check((status='saved' and source_event_id is not null and result is not null and reason is null) or
       (status='abandoned' and source_event_id is null and result is null and reason is not null))
);
alter table app_private.buyer_account_source_intents enable row level security;
alter table app_private.buyer_account_source_intent_terminals enable row level security;
revoke all on app_private.buyer_account_source_intents,app_private.buyer_account_source_intent_terminals from public,anon,authenticated,service_role;
create trigger protect_buyer_account_source_intents before update or delete on app_private.buyer_account_source_intents
 for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger protect_buyer_account_source_intent_terminals before update or delete on app_private.buyer_account_source_intent_terminals
 for each row execute function app_private.reject_fulfillment_immutable_change();
create function app_private.buyer_account_source_intent_projection(p_intent uuid)
returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object('id',i.id,'owner_tenant_id',i.owner_tenant_id,'account_id',i.account_id,'actor_user_id',i.actor_user_id,'request_id',i.request_id,'audit_id',i.audit_id,
  'input',i.input,'context',i.context,'review',i.review,'created_at',to_char(i.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'terminal',case when t.intent_id is not null then jsonb_build_object('status',t.status,'audit_id',t.audit_id,'source_event_id',t.source_event_id,
   'reason',t.reason,'result',t.result,'created_at',to_char(t.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) end)
 from app_private.buyer_account_source_intents i left join app_private.buyer_account_source_intent_terminals t on t.intent_id=i.id where i.id=p_intent
$$;
revoke all on function app_private.buyer_account_source_intent_projection(uuid) from public,anon,authenticated,service_role;
create function public.read_fulfillment_buyer_account_source_intent(p_owner uuid,p_account uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();intent_id uuid;begin
 perform app_private.require_bulk_seller(p_owner);
 if p_account is null or p_request is null then raise exception 'buyer_account_source_intent_invalid' using errcode='22023';end if;
 if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0)) then raise exception 'buyer_account_source_busy' using errcode='40001';end if;
 perform app_private.lock_customer_access_approval_actor(p_owner);
 select id into intent_id from app_private.buyer_account_source_intents where owner_tenant_id=p_owner and account_id=p_account and actor_user_id=actor and request_id=p_request;
 return jsonb_build_object('owner_tenant_id',p_owner,'account_id',p_account,'actor_user_id',actor,'request_id',p_request,'read_only',true,'intent',app_private.buyer_account_source_intent_projection(intent_id));
end $$;
revoke all on function public.read_fulfillment_buyer_account_source_intent(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_buyer_account_source_intent(uuid,uuid,uuid) to authenticated;
create function public.register_fulfillment_buyer_account_source_intent(p_owner uuid,p_input jsonb,p_context jsonb,p_review jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();existing app_private.buyer_account_source_intents;current_context jsonb;
 intent_id uuid:=gen_random_uuid();audit_id uuid;recorded timestamptz;
begin
 perform app_private.require_bulk_seller(p_owner);
 if p_request is null or not app_private.valid_buyer_account_source_input(p_input) or not app_private.valid_buyer_account_source_review(p_review)
  or jsonb_typeof(p_context) is distinct from 'object' then raise exception 'buyer_account_source_explicit_review_required' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0));
 perform app_private.lock_customer_access_approval_actor(p_owner);
 select * into existing from app_private.buyer_account_source_intents where actor_user_id=actor and request_id=p_request;
 if existing.id is not null then
  if existing.owner_tenant_id is distinct from p_owner or existing.input is distinct from p_input or existing.context is distinct from p_context or existing.review is distinct from p_review then
   raise exception 'buyer_account_source_intent_conflict' using errcode='23505';end if;
  return public.read_fulfillment_buyer_account_source_intent(p_owner,(p_input->>'account_id')::uuid,p_request);
 end if;
 if exists(select 1 from public.fulfillment_access_request_receipts where actor_user_id=actor and request_id=p_request) then
  raise exception 'buyer_account_source_intent_key_used' using errcode='23505';end if;
 current_context:=app_private.buyer_account_source_context(p_owner,(p_input->>'account_id')::uuid,(p_input->>'fulfillment_location_id')::uuid);
 if current_context is distinct from p_context then raise exception 'buyer_account_source_review_changed' using errcode='40001';end if;
 if current_context->'account'->>'fulfillment_location_id'=p_input->>'fulfillment_location_id' then raise exception 'buyer_source_no_change' using errcode='22023';end if;
 if (current_context->'account'->>'commercial_version')::integer=2147483647 then raise exception 'buyer_source_version_limit' using errcode='23514';end if;
 recorded:=clock_timestamp();
 insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id,created_at)
  values(p_owner,actor,'account_source_prepared',intent_id,recorded) returning id into audit_id;
 insert into app_private.buyer_account_source_intents(id,owner_tenant_id,account_id,actor_user_id,request_id,audit_id,input,context,review,created_at)
  values(intent_id,p_owner,(p_input->>'account_id')::uuid,actor,p_request,audit_id,p_input,current_context,p_review,recorded);
 return public.read_fulfillment_buyer_account_source_intent(p_owner,(p_input->>'account_id')::uuid,p_request);
end $$;
revoke all on function public.register_fulfillment_buyer_account_source_intent(uuid,jsonb,jsonb,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.register_fulfillment_buyer_account_source_intent(uuid,jsonb,jsonb,jsonb,uuid) to authenticated;

-- The original transaction remains byte-pinned in increment68. Fresh changes
-- require registration; already committed pre-intent results remain replayable.
alter function public.confirm_fulfillment_buyer_account_source(uuid,jsonb,jsonb,jsonb,uuid) set schema app_private;
alter function app_private.confirm_fulfillment_buyer_account_source(uuid,jsonb,jsonb,jsonb,uuid) rename to apply_reviewed_buyer_account_source_core;
revoke all on function app_private.apply_reviewed_buyer_account_source_core(uuid,jsonb,jsonb,jsonb,uuid) from public,anon,authenticated,service_role;
create function public.confirm_fulfillment_buyer_account_source(p_owner uuid,p_input jsonb,p_context jsonb,p_review jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();intent app_private.buyer_account_source_intents;terminal app_private.buyer_account_source_intent_terminals;result jsonb;
begin
 perform app_private.require_bulk_seller(p_owner);
 if p_request is null or not app_private.valid_buyer_account_source_input(p_input) or not app_private.valid_buyer_account_source_review(p_review)
  or jsonb_typeof(p_context) is distinct from 'object' then raise exception 'buyer_account_source_explicit_review_required' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0));perform app_private.lock_customer_access_approval_actor(p_owner);
 select * into intent from app_private.buyer_account_source_intents where actor_user_id=actor and request_id=p_request;
 if intent.id is null then
  -- Preserve committed prefix history without backfilling a fabricated draft.
  if exists(select 1 from app_private.buyer_account_source_events e
   join public.fulfillment_access_request_receipts r on r.actor_user_id=e.actor_user_id and r.request_id=e.request_id
   where e.owner_tenant_id=p_owner and e.actor_user_id=actor and e.request_id=p_request and e.input=p_input and e.context=p_context and e.review=p_review
    and e.account_id=(p_input->>'account_id')::uuid and r.action='reviewed_buyer_account_source' and r.payload=jsonb_build_object('owner_tenant_id',p_owner,'input',p_input,'context',p_context,'review',p_review) and r.result=e.result) then
   return app_private.apply_reviewed_buyer_account_source_core(p_owner,p_input,p_context,p_review,p_request);
  end if;
  raise exception 'buyer_account_source_preparation_required' using errcode='23514';
 end if;
 if intent.owner_tenant_id is distinct from p_owner or intent.account_id is distinct from (p_input->>'account_id')::uuid or intent.input is distinct from p_input or intent.context is distinct from p_context or intent.review is distinct from p_review then
  raise exception 'buyer_account_source_intent_conflict' using errcode='23505';end if;
 select * into terminal from app_private.buyer_account_source_intent_terminals where intent_id=intent.id;
 if terminal.status='abandoned' then raise exception 'buyer_account_source_intent_abandoned' using errcode='23514';end if;
 result:=app_private.apply_reviewed_buyer_account_source_core(p_owner,p_input,p_context,p_review,p_request);
 if terminal.intent_id is null then
  insert into app_private.buyer_account_source_intent_terminals(intent_id,status,audit_id,source_event_id,result,created_at)
   values(intent.id,'saved',(result->>'audit_id')::uuid,(result->>'source_event_id')::uuid,result,(result->>'recorded_at')::timestamptz);
 end if;return result;
end $$;
revoke all on function public.confirm_fulfillment_buyer_account_source(uuid,jsonb,jsonb,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.confirm_fulfillment_buyer_account_source(uuid,jsonb,jsonb,jsonb,uuid) to authenticated;
create function public.abandon_fulfillment_buyer_account_source_intent(p_owner uuid,p_account uuid,p_request uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();intent app_private.buyer_account_source_intents;terminal app_private.buyer_account_source_intent_terminals;
 audit_id uuid;recorded timestamptz;
begin
 perform app_private.require_bulk_seller(p_owner);
 if p_account is null or p_request is null or not app_private.buyer_setup_clean_text(to_jsonb(p_reason),1,120) then raise exception 'buyer_account_source_abandon_review_required' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0));perform app_private.lock_customer_access_approval_actor(p_owner);
 select * into intent from app_private.buyer_account_source_intents where owner_tenant_id=p_owner and account_id=p_account and actor_user_id=actor and request_id=p_request;
 if intent.id is null then raise exception 'buyer_account_source_intent_missing' using errcode='40400';end if;
 select * into terminal from app_private.buyer_account_source_intent_terminals where intent_id=intent.id;
 if terminal.status='saved' then raise exception 'buyer_account_source_already_saved' using errcode='23514';end if;
 if terminal.status='abandoned' then
  if terminal.reason is distinct from p_reason then raise exception 'buyer_account_source_abandon_conflict' using errcode='23505';end if;
  return public.read_fulfillment_buyer_account_source_intent(p_owner,p_account,p_request);
 end if;
 if exists(select 1 from public.fulfillment_access_request_receipts where actor_user_id=actor and request_id=p_request) or
  exists(select 1 from app_private.buyer_account_source_events where actor_user_id=actor and request_id=p_request) then
  raise exception 'buyer_account_source_original_evidence_required' using errcode='23514';end if;
 recorded:=clock_timestamp();insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id,created_at)
  values(p_owner,actor,'account_source_abandoned',intent.id,recorded) returning id into audit_id;
 insert into app_private.buyer_account_source_intent_terminals(intent_id,status,audit_id,reason,created_at) values(intent.id,'abandoned',audit_id,p_reason,recorded);
 return public.read_fulfillment_buyer_account_source_intent(p_owner,p_account,p_request);
end $$;
revoke all on function public.abandon_fulfillment_buyer_account_source_intent(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.abandon_fulfillment_buyer_account_source_intent(uuid,uuid,uuid,text) to authenticated;
create function public.list_fulfillment_buyer_account_source_intents(p_owner uuid,p_account uuid,p_after uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid;items jsonb;has_more boolean;next_id uuid;begin
 actor:=app_private.lock_customer_access_approval_actor(p_owner);
 with page as(select i.id,i.request_id,i.context->'account'->>'name' as name,i.created_at,coalesce(t.status,'prepared') as status
  from app_private.buyer_account_source_intents i left join app_private.buyer_account_source_intent_terminals t on t.intent_id=i.id
  where i.owner_tenant_id=p_owner and i.account_id=p_account and i.actor_user_id=actor and (p_after is null or i.id>p_after) order by i.id limit 51),
 visible as(select * from page order by id limit 50)
 select coalesce((select jsonb_agg(jsonb_build_object('id',id,'request_id',request_id,'name',name,'status',status,
  'created_at',to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) order by id) from visible),'[]'::jsonb),
 (select count(*)>50 from page),(select id from visible order by id desc limit 1) into items,has_more,next_id;
 return jsonb_build_object('owner_tenant_id',p_owner,'account_id',p_account,'actor_user_id',actor,'read_only',true,'items',items,'next_cursor',case when has_more then next_id end);
end $$;
revoke all on function public.list_fulfillment_buyer_account_source_intents(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.list_fulfillment_buyer_account_source_intents(uuid,uuid,uuid) to authenticated;
create function app_private.check_buyer_account_source_intent_binding()
returns trigger language plpgsql security definer set search_path='' as $$
declare i app_private.buyer_account_source_intents;t app_private.buyer_account_source_intent_terminals;e app_private.buyer_account_source_events;
begin
 if tg_table_name='buyer_account_source_intents' then
  if not app_private.valid_buyer_account_source_input(new.input) or not app_private.valid_buyer_account_source_review(new.review) or
   new.input->>'account_id' is distinct from new.account_id::text or new.context->'account'->>'id' is distinct from new.account_id::text or
   new.context->'account'->>'tenant_id' is distinct from new.owner_tenant_id::text or new.context->'target_source'->>'id' is distinct from new.input->>'fulfillment_location_id' or
   new.context->>'owner_tenant_id' is distinct from new.owner_tenant_id::text or new.context->>'reviewing_actor_id' is distinct from new.actor_user_id::text or
   not exists(select 1 from public.bulk_buyer_audit a where a.id=new.audit_id and a.tenant_id=new.owner_tenant_id and a.actor_id=new.actor_user_id
    and a.subject_id=new.id and a.action='account_source_prepared' and a.created_at=new.created_at) then
   raise exception 'buyer_account_source_intent_binding_required' using errcode='23514';end if;return null;
 end if;
 if tg_table_name='buyer_account_source_events' then
  select * into i from app_private.buyer_account_source_intents where actor_user_id=new.actor_user_id and request_id=new.request_id;
  select * into t from app_private.buyer_account_source_intent_terminals where intent_id=i.id;
  if i.id is null or t.status is distinct from 'saved' or t.source_event_id is distinct from new.id or t.result is distinct from new.result then
   raise exception 'buyer_account_source_intent_terminal_required' using errcode='23514';end if;return null;
 end if;
 select * into i from app_private.buyer_account_source_intents where id=new.intent_id;
 if i.id is null or new.created_at<i.created_at then raise exception 'buyer_account_source_intent_terminal_required' using errcode='23514';end if;
 if new.status='saved' then
  select * into e from app_private.buyer_account_source_events where id=new.source_event_id;
  if e.id is null or e.account_id is distinct from i.account_id or e.owner_tenant_id is distinct from i.owner_tenant_id or e.actor_user_id is distinct from i.actor_user_id or e.request_id is distinct from i.request_id or
   e.input is distinct from i.input or e.context is distinct from i.context or e.review is distinct from i.review or e.result is distinct from new.result or
   e.audit_id is distinct from new.audit_id or e.created_at is distinct from new.created_at then
   raise exception 'buyer_account_source_intent_terminal_required' using errcode='23514';end if;
 elsif not app_private.buyer_setup_clean_text(to_jsonb(new.reason),1,120) or
  exists(select 1 from app_private.buyer_account_source_events where actor_user_id=i.actor_user_id and request_id=i.request_id) or
  exists(select 1 from public.fulfillment_access_request_receipts where actor_user_id=i.actor_user_id and request_id=i.request_id) or
  not exists(select 1 from public.bulk_buyer_audit a where a.id=new.audit_id and a.tenant_id=i.owner_tenant_id and a.actor_id=i.actor_user_id
   and a.subject_id=i.id and a.action='account_source_abandoned' and a.created_at=new.created_at) then
  raise exception 'buyer_account_source_intent_terminal_required' using errcode='23514';end if;return null;
end $$;
revoke all on function app_private.check_buyer_account_source_intent_binding() from public,anon,authenticated,service_role;
create constraint trigger buyer_account_source_intent_binding after insert on app_private.buyer_account_source_intents deferrable initially deferred
 for each row execute function app_private.check_buyer_account_source_intent_binding();
create constraint trigger buyer_account_source_terminal_binding after insert on app_private.buyer_account_source_intent_terminals deferrable initially deferred
 for each row execute function app_private.check_buyer_account_source_intent_binding();
create constraint trigger buyer_account_source_core_terminal_binding after insert on app_private.buyer_account_source_events deferrable initially deferred
 for each row execute function app_private.check_buyer_account_source_intent_binding();
create function app_private.protect_buyer_account_source_intent_audit()
returns trigger language plpgsql security definer set search_path='' as $$begin
 if exists(select 1 from app_private.buyer_account_source_intents where audit_id=old.id) or
  exists(select 1 from app_private.buyer_account_source_intent_terminals where audit_id=old.id) then raise exception 'fulfillment_immutable_record' using errcode='42501';end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
revoke all on function app_private.protect_buyer_account_source_intent_audit() from public,anon,authenticated,service_role;
create trigger protect_buyer_account_source_intent_audit before update or delete on public.bulk_buyer_audit for each row execute function app_private.protect_buyer_account_source_intent_audit();
-- The connected reviewed replacement is the only fresh authenticated source path.
revoke execute on function public.set_bulk_buyer_account_source(uuid,uuid,integer) from authenticated;
commit;
