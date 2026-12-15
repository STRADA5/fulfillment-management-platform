-- PACKING REGISTRATION GATEWAY. LOCAL REVIEW CANDIDATE ONLY.
-- Hosted installation requires exact scoped authorization and backup review.
-- Genuine pre-upgrade history is classified once; new packing needs review.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
-- Drain existing event writers, but allow historical readers. A late old
-- function body must still pass the new insert trigger after this lock releases.
lock table app_private.fulfillment_packing_events in share mode;
create table app_private.fulfillment_packing_legacy_replays(
 event_id uuid primary key references app_private.fulfillment_packing_events(id),
 actor_user_id uuid not null references auth.users(id),request_id uuid not null,
 unique(actor_user_id,request_id)
);
alter table app_private.fulfillment_packing_legacy_replays enable row level security;
revoke all on app_private.fulfillment_packing_legacy_replays from public,anon,authenticated,service_role;
-- Enrollment is a one-time classification of genuine, already-bound events.
-- No invented intent, rewritten receipt/event/audit or timestamp grandfathering.
insert into app_private.fulfillment_packing_legacy_replays(event_id,actor_user_id,request_id)
 select e.id,e.actor_user_id,e.request_id from app_private.fulfillment_packing_events e
 where app_private.packing_confirmation_request_bound(e)
  and not exists(select 1 from app_private.fulfillment_packing_intents i where i.actor_user_id=e.actor_user_id and i.request_id=e.request_id);
create trigger freeze_packing_legacy_replays before insert or update or delete on app_private.fulfillment_packing_legacy_replays
 for each row execute function app_private.reject_fulfillment_immutable_change();

create or replace function public.confirm_fulfillment_packing_scan(p_owner uuid,p_custodian uuid,p_location uuid,p_order uuid,p_data jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid;i app_private.fulfillment_packing_intents;e app_private.fulfillment_packing_events;
begin
 actor:=app_private.require_fulfillment_packing_source(p_owner,p_custodian,p_location);
 if p_request is null then raise exception 'fulfillment_packing_closure_invalid' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0));
 perform app_private.require_fulfillment_packing_source(p_owner,p_custodian,p_location);
 if exists(select 1 from app_private.fulfillment_packing_key_closures where actor_user_id=actor and request_id=p_request) then
  raise exception 'fulfillment_packing_request_closed' using errcode='23514';end if;
 select * into i from app_private.fulfillment_packing_intents where actor_user_id=actor and request_id=p_request;
 if i.id is not null then
  -- The unchanged registered core binds source/order/input, rejects abandoned
  -- reviews and atomically saves the exact terminal alongside event/receipt.
  return app_private.confirm_registered_packing_core(p_owner,p_custodian,p_location,p_order,p_data,p_request);
 end if;
 select event.* into e from app_private.fulfillment_packing_events event
  join app_private.fulfillment_packing_legacy_replays legacy on legacy.event_id=event.id
   and legacy.actor_user_id=event.actor_user_id and legacy.request_id=event.request_id
  where event.actor_user_id=actor and event.request_id=p_request;
 if e.id is null then raise exception 'fulfillment_packing_registered_review_required' using errcode='23514';end if;
 if e.owner_tenant_id is distinct from p_owner or e.order_id is distinct from p_order or e.location_id is distinct from p_location
  or e.custodian_provider_id is distinct from p_custodian or e.evidence->'input' is distinct from p_data then
  raise exception 'fulfillment_packing_original_request_conflict' using errcode='23505';end if;
 if app_private.packing_confirmation_request_bound(e) is distinct from true then
  raise exception 'fulfillment_packing_original_evidence_required' using errcode='23514';end if;
 -- Only an immutable pre-upgrade exact receipt can reach this existing replay
 -- branch. It returns original historical evidence, not a new safety release.
 return app_private.confirm_registered_packing_core(p_owner,p_custodian,p_location,p_order,p_data,p_request);
end $$;
revoke all on function public.confirm_fulfillment_packing_scan(uuid,uuid,uuid,uuid,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.confirm_fulfillment_packing_scan(uuid,uuid,uuid,uuid,jsonb,uuid) to authenticated;

create function app_private.require_registered_packing_event()
returns trigger language plpgsql security definer set search_path='' as $$
declare i app_private.fulfillment_packing_intents;
begin
 perform pg_advisory_xact_lock(hashtextextended(new.actor_user_id::text||':'||new.request_id::text,0));
 select * into i from app_private.fulfillment_packing_intents where actor_user_id=new.actor_user_id and request_id=new.request_id;
 if i.id is null then raise exception 'fulfillment_packing_registered_review_required' using errcode='23514';end if;
 if i.owner_tenant_id is distinct from new.owner_tenant_id or i.order_id is distinct from new.order_id or
  i.location_id is distinct from new.location_id or i.custodian_provider_id is distinct from new.custodian_provider_id or
  i.input is distinct from new.evidence->'input' then raise exception 'fulfillment_packing_intent_conflict' using errcode='23505';end if;
 if exists(select 1 from app_private.fulfillment_packing_intent_terminals where intent_id=i.id) then
  raise exception 'fulfillment_packing_review_already_terminal' using errcode='23514';end if;
 -- Existing deferred binding checks still demand the exact saved terminal,
 -- immutable receipt, input, source, event and actor before commit.
 return new;
end $$;
revoke all on function app_private.require_registered_packing_event() from public,anon,authenticated,service_role;
create trigger require_registered_packing_event before insert on app_private.fulfillment_packing_events
 for each row execute function app_private.require_registered_packing_event();

-- Exact own-key historical lookup is now a separate ordered read-only
-- prerequisite: migrations/20261020083000_packing_original_request_read.sql.
-- The gateway does not redefine it or enroll arbitrary new legacy records.
commit;
