-- LOCAL ONLY. Durable reviewed scans; no hosted installation authorized here.
-- Compatibility foundation: unregistered legacy scans remain available until
-- the connected scanner and its mandatory-registration transition are reviewed.
begin;
create table app_private.fulfillment_packing_intents(
 id uuid primary key,owner_tenant_id uuid not null references public.tenants(id),order_id uuid not null references public.orders(id),
 custodian_provider_id uuid references public.fulfillment_provider_accounts(id),location_id uuid not null references public.fulfillment_locations(id),
 actor_user_id uuid not null references auth.users(id),request_id uuid not null,input jsonb not null,snapshot jsonb not null,
 audit_id uuid not null unique references public.bulk_buyer_audit(id),created_at timestamptz not null,unique(actor_user_id,request_id)
);
create index fulfillment_packing_intent_discovery on app_private.fulfillment_packing_intents(owner_tenant_id,order_id,actor_user_id,id);
create table app_private.fulfillment_packing_intent_terminals(
 intent_id uuid primary key references app_private.fulfillment_packing_intents(id),status text not null check(status in('saved','abandoned')),
 packing_event_id uuid unique references app_private.fulfillment_packing_events(id),result jsonb,reason text,
 audit_id uuid references public.bulk_buyer_audit(id),created_at timestamptz not null,
 check((status='saved' and packing_event_id is not null and result is not null and reason is null and audit_id is null) or
       (status='abandoned' and packing_event_id is null and result is null and reason is not null and audit_id is not null))
);
alter table app_private.fulfillment_packing_intents enable row level security;
alter table app_private.fulfillment_packing_intent_terminals enable row level security;
revoke all on app_private.fulfillment_packing_intents,app_private.fulfillment_packing_intent_terminals from public,anon,authenticated,service_role;
create trigger protect_fulfillment_packing_intents before update or delete on app_private.fulfillment_packing_intents
 for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger protect_fulfillment_packing_intent_terminals before update or delete on app_private.fulfillment_packing_intent_terminals
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.packing_scan_input(s jsonb,l jsonb)
returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('reservation_id',l->'reservation_id','order_item_id',l->'order_item_id','variant_id',l->'variant_id',
  'batch_id',l->'batch_id','sku',l->'sku','expected_packed_packages',l->'packed_packages',
  'expected_reservation_updated_at',l->'reservation_updated_at','expected_item_updated_at',l->'item_updated_at',
  'expected_batch_updated_at',l->'batch_updated_at','expected_balance_version',l->'balance_version',
  'expected_link_version',s->'linked_order_version','identity_checked',true,'lot_checked',true)
$$;
revoke all on function app_private.packing_scan_input(jsonb,jsonb) from public,anon,authenticated,service_role;

create function app_private.packing_intent_projection(p_id uuid)
returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object('id',i.id,'owner_tenant_id',i.owner_tenant_id,'order_id',i.order_id,'custodian_provider_id',i.custodian_provider_id,
  'location_id',i.location_id,'actor_user_id',i.actor_user_id,'request_id',i.request_id,'input',i.input,'snapshot',i.snapshot,
  'audit_id',i.audit_id,'created_at',to_char(i.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'terminal',case when t.intent_id is not null then jsonb_build_object('status',t.status,'packing_event_id',t.packing_event_id,
   'result',t.result,'reason',t.reason,'audit_id',t.audit_id,'created_at',to_char(t.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) end)
 from app_private.fulfillment_packing_intents i left join app_private.fulfillment_packing_intent_terminals t on t.intent_id=i.id where i.id=p_id
$$;
revoke all on function app_private.packing_intent_projection(uuid) from public,anon,authenticated,service_role;

create function public.read_fulfillment_packing_intent(p_owner uuid,p_order uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid;source jsonb;i app_private.fulfillment_packing_intents;
begin
 source:=public.read_fulfillment_packing_order_source(p_owner,p_order);actor:=app_private.require_fulfillment_actor();
 if p_request is null then raise exception 'fulfillment_packing_intent_invalid' using errcode='22023';end if;
 if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0)) then
  raise exception 'fulfillment_packing_intent_busy' using errcode='40001';end if;
 select * into i from app_private.fulfillment_packing_intents where owner_tenant_id=p_owner and order_id=p_order and actor_user_id=actor and request_id=p_request;
 if i.id is not null and (i.location_id is distinct from (source->>'location_id')::uuid or
  i.custodian_provider_id is distinct from (source->>'custodian_provider_id')::uuid) then
  raise exception 'fulfillment_packing_intent_source_changed' using errcode='42501';end if;
 if public.read_fulfillment_packing_order_source(p_owner,p_order) is distinct from source then
  raise exception 'fulfillment_packing_intent_source_changed' using errcode='40001';end if;
 return jsonb_build_object('owner_tenant_id',p_owner,'order_id',p_order,'actor_user_id',actor,'request_id',p_request,
  'read_only',true,'inventory_changed',false,'intent',app_private.packing_intent_projection(i.id));
end $$;
revoke all on function public.read_fulfillment_packing_intent(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_packing_intent(uuid,uuid,uuid) to authenticated;

create function public.register_fulfillment_packing_intent(p_owner uuid,p_custodian uuid,p_location uuid,p_order uuid,p_data jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid;source jsonb;i app_private.fulfillment_packing_intents;s jsonb;l jsonb;
 intent_id uuid:=gen_random_uuid();audit_id uuid;recorded timestamptz;
begin
 actor:=app_private.require_fulfillment_packing_source(p_owner,p_custodian,p_location);
 if p_request is null or jsonb_typeof(p_data) is distinct from 'object' then
  raise exception 'fulfillment_packing_intent_invalid' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0));
 -- Recheck current actor/source after a possible wait, including exact replay.
 perform app_private.require_fulfillment_packing_source(p_owner,p_custodian,p_location);
 source:=public.read_fulfillment_packing_order_source(p_owner,p_order);
 if (source->>'location_id')::uuid is distinct from p_location or (source->>'custodian_provider_id')::uuid is distinct from p_custodian then
  raise exception 'fulfillment_packing_intent_source_changed' using errcode='42501';end if;
 select * into i from app_private.fulfillment_packing_intents where actor_user_id=actor and request_id=p_request;
 if i.id is not null then
  if i.owner_tenant_id is distinct from p_owner or i.order_id is distinct from p_order or i.location_id is distinct from p_location or
   i.custodian_provider_id is distinct from p_custodian or i.input is distinct from p_data then
   raise exception 'fulfillment_packing_intent_conflict' using errcode='23505';end if;
  return public.read_fulfillment_packing_intent(p_owner,p_order,p_request);
 end if;
 if exists(select 1 from public.fulfillment_access_request_receipts where actor_user_id=actor and request_id=p_request) or
  exists(select 1 from app_private.fulfillment_packing_events where actor_user_id=actor and request_id=p_request) then
  raise exception 'fulfillment_packing_intent_key_used' using errcode='23505';end if;
 -- A preparation is a fresh reviewed released snapshot, never a packing event.
 s:=public.read_fulfillment_packing_verification(p_owner,p_custodian,p_location,p_order);
 select value into l from jsonb_array_elements(s->'lines') where value->>'reservation_id'=p_data->>'reservation_id';
 if l is null or (l->>'remaining_packages')::integer<1 or p_data is distinct from app_private.packing_scan_input(s,l) then
  raise exception 'fulfillment_packing_intent_review_changed' using errcode='40001';end if;
 recorded:=clock_timestamp();
 insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id,created_at)
  values(p_owner,actor,'packing_scan_prepared',intent_id,recorded) returning id into audit_id;
 insert into app_private.fulfillment_packing_intents(id,owner_tenant_id,order_id,custodian_provider_id,location_id,actor_user_id,request_id,input,snapshot,audit_id,created_at)
  values(intent_id,p_owner,p_order,p_custodian,p_location,actor,p_request,p_data,s,audit_id,recorded);
 return public.read_fulfillment_packing_intent(p_owner,p_order,p_request);
end $$;
revoke all on function public.register_fulfillment_packing_intent(uuid,uuid,uuid,uuid,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.register_fulfillment_packing_intent(uuid,uuid,uuid,uuid,jsonb,uuid) to authenticated;

-- All confirmation entries share this lock, so a delayed direct retry cannot
-- bypass a registered abandonment. Original unregistered history is not backfilled.
alter function public.confirm_fulfillment_packing_scan(uuid,uuid,uuid,uuid,jsonb,uuid) set schema app_private;
alter function app_private.confirm_fulfillment_packing_scan(uuid,uuid,uuid,uuid,jsonb,uuid) rename to apply_packing_scan_core;
revoke all on function app_private.apply_packing_scan_core(uuid,uuid,uuid,uuid,jsonb,uuid) from public,anon,authenticated,service_role;
create function public.confirm_fulfillment_packing_scan(p_owner uuid,p_custodian uuid,p_location uuid,p_order uuid,p_data jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid;i app_private.fulfillment_packing_intents;t app_private.fulfillment_packing_intent_terminals;r jsonb;
begin
 actor:=app_private.require_fulfillment_packing_source(p_owner,p_custodian,p_location);
 if p_request is null then raise exception 'fulfillment_packing_intent_invalid' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0));
 perform app_private.require_fulfillment_packing_source(p_owner,p_custodian,p_location);
 select * into i from app_private.fulfillment_packing_intents where actor_user_id=actor and request_id=p_request;
 if i.id is not null then
  if i.owner_tenant_id is distinct from p_owner or i.order_id is distinct from p_order or i.location_id is distinct from p_location or
   i.custodian_provider_id is distinct from p_custodian or i.input is distinct from p_data then
   raise exception 'fulfillment_packing_intent_conflict' using errcode='23505';end if;
  select * into t from app_private.fulfillment_packing_intent_terminals where intent_id=i.id;
  if t.status='abandoned' then raise exception 'fulfillment_packing_intent_abandoned' using errcode='23514';end if;
 end if;
 r:=app_private.apply_packing_scan_core(p_owner,p_custodian,p_location,p_order,p_data,p_request);
 if i.id is not null and t.intent_id is null then
  insert into app_private.fulfillment_packing_intent_terminals(intent_id,status,packing_event_id,result,created_at)
   values(i.id,'saved',(r->>'packing_event_id')::uuid,r-'replayed'||jsonb_build_object('replayed',false),(r->>'recorded_at')::timestamptz);
 end if;
 return r;
end $$;
revoke all on function public.confirm_fulfillment_packing_scan(uuid,uuid,uuid,uuid,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.confirm_fulfillment_packing_scan(uuid,uuid,uuid,uuid,jsonb,uuid) to authenticated;

create function public.abandon_fulfillment_packing_intent(p_owner uuid,p_order uuid,p_request uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid;source jsonb;i app_private.fulfillment_packing_intents;t app_private.fulfillment_packing_intent_terminals;a uuid;recorded timestamptz;
begin
 source:=public.read_fulfillment_packing_order_source(p_owner,p_order);actor:=app_private.require_fulfillment_actor();
 if p_request is null or not app_private.buyer_setup_clean_text(to_jsonb(p_reason),1,120) then
  raise exception 'fulfillment_packing_abandon_review_required' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0));
 -- This guarded own-operation read runs AFTER the blocking lock.
 perform public.read_fulfillment_packing_intent(p_owner,p_order,p_request);
 select * into i from app_private.fulfillment_packing_intents where owner_tenant_id=p_owner and order_id=p_order and actor_user_id=actor and request_id=p_request;
 if i.id is null then raise exception 'fulfillment_packing_intent_missing' using errcode='40400';end if;
 select * into t from app_private.fulfillment_packing_intent_terminals where intent_id=i.id;
 if t.status='saved' then raise exception 'fulfillment_packing_already_saved' using errcode='23514';end if;
 if t.status='abandoned' then
  if t.reason is distinct from p_reason then raise exception 'fulfillment_packing_abandon_conflict' using errcode='23505';end if;
  return public.read_fulfillment_packing_intent(p_owner,p_order,p_request);
 end if;
 if exists(select 1 from public.fulfillment_access_request_receipts where actor_user_id=actor and request_id=p_request) or
  exists(select 1 from app_private.fulfillment_packing_events where actor_user_id=actor and request_id=p_request) then
  raise exception 'fulfillment_packing_original_evidence_required' using errcode='23514';end if;
 recorded:=clock_timestamp();insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id,created_at)
  values(p_owner,actor,'packing_scan_abandoned',i.id,recorded) returning id into a;
 insert into app_private.fulfillment_packing_intent_terminals(intent_id,status,reason,audit_id,created_at) values(i.id,'abandoned',p_reason,a,recorded);
 return public.read_fulfillment_packing_intent(p_owner,p_order,p_request);
end $$;
revoke all on function public.abandon_fulfillment_packing_intent(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.abandon_fulfillment_packing_intent(uuid,uuid,uuid,text) to authenticated;

create function public.list_fulfillment_packing_intents(p_owner uuid,p_order uuid,p_after uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid;source jsonb;items jsonb;more boolean;next_id uuid;
begin
 source:=public.read_fulfillment_packing_order_source(p_owner,p_order);actor:=app_private.require_fulfillment_actor();
 with candidates as materialized(select i.id,i.request_id,i.input->>'sku' as sku,i.created_at,coalesce(t.status,'prepared') as status
  from app_private.fulfillment_packing_intents i left join app_private.fulfillment_packing_intent_terminals t on t.intent_id=i.id
  where i.owner_tenant_id=p_owner and i.order_id=p_order and i.actor_user_id=actor and i.location_id=(source->>'location_id')::uuid
   and i.custodian_provider_id is not distinct from (source->>'custodian_provider_id')::uuid and (p_after is null or i.id>p_after) order by i.id limit 51),
 page as(select * from candidates order by id limit 50)
 select coalesce((select jsonb_agg(jsonb_build_object('id',id,'request_id',request_id,'sku',sku,'status',status,
  'created_at',to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) order by id) from page),'[]'::jsonb),
  (select count(*)>50 from candidates),(select id from page order by id desc limit 1) into items,more,next_id;
 if public.read_fulfillment_packing_order_source(p_owner,p_order) is distinct from source then
  raise exception 'fulfillment_packing_intent_source_changed' using errcode='40001';end if;
 return jsonb_build_object('owner_tenant_id',p_owner,'order_id',p_order,'actor_user_id',actor,'read_only',true,'inventory_changed',false,
  'items',items,'next_cursor',case when more then next_id end);
end $$;
revoke all on function public.list_fulfillment_packing_intents(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.list_fulfillment_packing_intents(uuid,uuid,uuid) to authenticated;

create function app_private.verify_packing_intent_binding()
returns trigger language plpgsql security definer set search_path='' as $$
declare i app_private.fulfillment_packing_intents;t app_private.fulfillment_packing_intent_terminals;e app_private.fulfillment_packing_events;l jsonb;
begin
 if tg_table_name='fulfillment_packing_intents' then
  select value into l from jsonb_array_elements(new.snapshot->'lines') where value->>'reservation_id'=new.input->>'reservation_id';
  if l is null or (l->>'remaining_packages')::integer<1 or new.input is distinct from app_private.packing_scan_input(new.snapshot,l) or
   new.snapshot->>'owner_tenant_id' is distinct from new.owner_tenant_id::text or new.snapshot->>'order_id' is distinct from new.order_id::text or
   new.snapshot->>'location_id' is distinct from new.location_id::text or new.snapshot->>'custodian_provider_id' is distinct from new.custodian_provider_id::text or
   not exists(select 1 from public.bulk_buyer_audit a where a.id=new.audit_id and a.tenant_id=new.owner_tenant_id and a.actor_id=new.actor_user_id
    and a.action='packing_scan_prepared' and a.subject_id=new.id and a.created_at=new.created_at) then
   raise exception 'fulfillment_packing_intent_unbound' using errcode='23514';end if;return null;
 end if;
 if tg_table_name='fulfillment_packing_events' then
  select * into i from app_private.fulfillment_packing_intents where actor_user_id=new.actor_user_id and request_id=new.request_id;
  if i.id is null then return null;end if; -- Explicit legacy compatibility, no fabricated draft.
  select * into t from app_private.fulfillment_packing_intent_terminals where intent_id=i.id;
  if t.status is distinct from 'saved' or t.packing_event_id is distinct from new.id then
   raise exception 'fulfillment_packing_intent_terminal_required' using errcode='23514';end if;return null;
 end if;
 select * into i from app_private.fulfillment_packing_intents where id=new.intent_id;
 if i.id is null or new.created_at<i.created_at then raise exception 'fulfillment_packing_intent_unbound' using errcode='23514';end if;
 if new.status='saved' then
  select * into e from app_private.fulfillment_packing_events where id=new.packing_event_id;
  if e.id is null or e.owner_tenant_id is distinct from i.owner_tenant_id or e.order_id is distinct from i.order_id or
   e.location_id is distinct from i.location_id or e.custodian_provider_id is distinct from i.custodian_provider_id or
   e.actor_user_id is distinct from i.actor_user_id or e.request_id is distinct from i.request_id or e.evidence->'input' is distinct from i.input or
   e.evidence->'result' is distinct from new.result or e.created_at is distinct from new.created_at or not app_private.packing_confirmation_request_bound(e) then
   raise exception 'fulfillment_packing_intent_unbound' using errcode='23514';end if;
 elsif exists(select 1 from public.fulfillment_access_request_receipts where actor_user_id=i.actor_user_id and request_id=i.request_id) or
  exists(select 1 from app_private.fulfillment_packing_events where actor_user_id=i.actor_user_id and request_id=i.request_id) or
  not app_private.buyer_setup_clean_text(to_jsonb(new.reason),1,120) or not exists(select 1 from public.bulk_buyer_audit a where a.id=new.audit_id
   and a.tenant_id=i.owner_tenant_id and a.actor_id=i.actor_user_id and a.action='packing_scan_abandoned' and a.subject_id=i.id and a.created_at=new.created_at) then
  raise exception 'fulfillment_packing_intent_unbound' using errcode='23514';end if;
 return null;
end $$;
revoke all on function app_private.verify_packing_intent_binding() from public,anon,authenticated,service_role;
create constraint trigger packing_intent_binding after insert on app_private.fulfillment_packing_intents deferrable initially deferred
 for each row execute function app_private.verify_packing_intent_binding();
create constraint trigger packing_intent_terminal_binding after insert on app_private.fulfillment_packing_intent_terminals deferrable initially deferred
 for each row execute function app_private.verify_packing_intent_binding();
create constraint trigger packing_intent_event_binding after insert on app_private.fulfillment_packing_events deferrable initially deferred
 for each row execute function app_private.verify_packing_intent_binding();
create function app_private.protect_packing_intent_audit()
returns trigger language plpgsql security definer set search_path='' as $$begin
 if exists(select 1 from app_private.fulfillment_packing_intents where audit_id=old.id) or
  exists(select 1 from app_private.fulfillment_packing_intent_terminals where audit_id=old.id) then
  raise exception 'fulfillment_immutable_record' using errcode='42501';end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
revoke all on function app_private.protect_packing_intent_audit() from public,anon,authenticated,service_role;
create trigger protect_packing_intent_audit before update or delete on public.bulk_buyer_audit for each row execute function app_private.protect_packing_intent_audit();
commit;
