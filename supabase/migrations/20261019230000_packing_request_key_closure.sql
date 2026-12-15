-- LOCAL ONLY. Explicitly close an own, unregistered packing request key.
-- Absence is not failure; the immutable fence prevents a delayed registration
-- or confirmation. No package, stock release, payment or replacement key.
begin;
create table app_private.fulfillment_packing_key_closures(
 id uuid primary key,owner_tenant_id uuid not null references public.tenants(id),order_id uuid not null references public.orders(id),
 custodian_provider_id uuid references public.fulfillment_provider_accounts(id),location_id uuid not null references public.fulfillment_locations(id),
 actor_user_id uuid not null references auth.users(id),request_id uuid not null,reason text not null,
 audit_id uuid not null unique references public.bulk_buyer_audit(id),created_at timestamptz not null,unique(actor_user_id,request_id)
);
alter table app_private.fulfillment_packing_key_closures enable row level security;
revoke all on app_private.fulfillment_packing_key_closures from public,anon,authenticated,service_role;
create trigger protect_fulfillment_packing_key_closures before update or delete on app_private.fulfillment_packing_key_closures
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.packing_key_closure_projection(p_id uuid)
returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object('id',c.id,'owner_tenant_id',c.owner_tenant_id,'order_id',c.order_id,'custodian_provider_id',c.custodian_provider_id,
  'location_id',c.location_id,'actor_user_id',c.actor_user_id,'request_id',c.request_id,'audit_id',c.audit_id,'reason',c.reason,
  'recorded_at',to_char(c.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'request_closed',true,'packing_saved',false,'inventory_changed',false,'closed_unregistered',true)
 from app_private.fulfillment_packing_key_closures c where c.id=p_id
$$;
revoke all on function app_private.packing_key_closure_projection(uuid) from public,anon,authenticated,service_role;

create function public.read_fulfillment_packing_key_closure(p_owner uuid,p_order uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid;source jsonb;c app_private.fulfillment_packing_key_closures;
begin
 source:=public.read_fulfillment_packing_order_source(p_owner,p_order);actor:=app_private.require_fulfillment_actor();
 if p_request is null then raise exception 'fulfillment_packing_closure_invalid' using errcode='22023';end if;
 if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0)) then
  raise exception 'fulfillment_packing_closure_busy' using errcode='40001';end if;
 select * into c from app_private.fulfillment_packing_key_closures where actor_user_id=actor and request_id=p_request;
 if c.id is not null and (c.owner_tenant_id is distinct from p_owner or c.order_id is distinct from p_order or
  c.location_id is distinct from (source->>'location_id')::uuid or c.custodian_provider_id is distinct from (source->>'custodian_provider_id')::uuid) then
  raise exception 'fulfillment_packing_closure_scope_denied' using errcode='42501';end if;
 if public.read_fulfillment_packing_order_source(p_owner,p_order) is distinct from source then
  raise exception 'fulfillment_packing_closure_source_changed' using errcode='40001';end if;
 return jsonb_build_object('owner_tenant_id',p_owner,'order_id',p_order,'actor_user_id',actor,'request_id',p_request,
  'read_only',true,'inventory_changed',false,'closure',app_private.packing_key_closure_projection(c.id));
end $$;
revoke all on function public.read_fulfillment_packing_key_closure(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_packing_key_closure(uuid,uuid,uuid) to authenticated;

create function public.close_unregistered_fulfillment_packing_key(p_owner uuid,p_order uuid,p_request uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid;source jsonb;c app_private.fulfillment_packing_key_closures;closure_id uuid:=gen_random_uuid();a uuid;recorded timestamptz;
begin
 source:=public.read_fulfillment_packing_order_source(p_owner,p_order);actor:=app_private.require_fulfillment_actor();
 if p_request is null or not app_private.buyer_setup_clean_text(to_jsonb(p_reason),1,120) then
  raise exception 'fulfillment_packing_closure_review_required' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0));
 -- Reauthorize after a possible wait; do not treat a failed/missing read as proof.
 perform public.read_fulfillment_packing_key_closure(p_owner,p_order,p_request);
 source:=public.read_fulfillment_packing_order_source(p_owner,p_order);
 select * into c from app_private.fulfillment_packing_key_closures where actor_user_id=actor and request_id=p_request;
 if c.id is not null then
  if c.reason is distinct from p_reason then raise exception 'fulfillment_packing_closure_conflict' using errcode='23505';end if;
  return public.read_fulfillment_packing_key_closure(p_owner,p_order,p_request);
 end if;
 if exists(select 1 from app_private.fulfillment_packing_intents where actor_user_id=actor and request_id=p_request) then
  raise exception 'fulfillment_packing_registered_review_required' using errcode='23514';end if;
 if exists(select 1 from app_private.fulfillment_packing_events where actor_user_id=actor and request_id=p_request) or
  exists(select 1 from public.fulfillment_access_request_receipts where actor_user_id=actor and request_id=p_request) then
  raise exception 'fulfillment_packing_original_evidence_required' using errcode='23514';end if;
 recorded:=clock_timestamp();
 insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id,created_at)
  values(p_owner,actor,'packing_key_closed',closure_id,recorded) returning id into a;
 insert into app_private.fulfillment_packing_key_closures(id,owner_tenant_id,order_id,custodian_provider_id,location_id,actor_user_id,request_id,reason,audit_id,created_at)
  values(closure_id,p_owner,p_order,(source->>'custodian_provider_id')::uuid,(source->>'location_id')::uuid,actor,p_request,p_reason,a,recorded);
 return public.read_fulfillment_packing_key_closure(p_owner,p_order,p_request);
end $$;
revoke all on function public.close_unregistered_fulfillment_packing_key(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.close_unregistered_fulfillment_packing_key(uuid,uuid,uuid,text) to authenticated;

-- Fence BOTH late preparation and direct legacy confirmation. Unfenced legacy
-- compatibility is unchanged; global mandatory preparation is a later gate.
alter function public.register_fulfillment_packing_intent(uuid,uuid,uuid,uuid,jsonb,uuid) set schema app_private;
alter function app_private.register_fulfillment_packing_intent(uuid,uuid,uuid,uuid,jsonb,uuid) rename to register_packing_intent_core;
revoke all on function app_private.register_packing_intent_core(uuid,uuid,uuid,uuid,jsonb,uuid) from public,anon,authenticated,service_role;
create function public.register_fulfillment_packing_intent(p_owner uuid,p_custodian uuid,p_location uuid,p_order uuid,p_data jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid;begin
 actor:=app_private.require_fulfillment_packing_source(p_owner,p_custodian,p_location);
 if p_request is null then raise exception 'fulfillment_packing_closure_invalid' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0));
 perform app_private.require_fulfillment_packing_source(p_owner,p_custodian,p_location);
 if exists(select 1 from app_private.fulfillment_packing_key_closures where actor_user_id=actor and request_id=p_request) then
  raise exception 'fulfillment_packing_request_closed' using errcode='23514';end if;
 return app_private.register_packing_intent_core(p_owner,p_custodian,p_location,p_order,p_data,p_request);
end $$;
revoke all on function public.register_fulfillment_packing_intent(uuid,uuid,uuid,uuid,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.register_fulfillment_packing_intent(uuid,uuid,uuid,uuid,jsonb,uuid) to authenticated;
alter function public.confirm_fulfillment_packing_scan(uuid,uuid,uuid,uuid,jsonb,uuid) set schema app_private;
alter function app_private.confirm_fulfillment_packing_scan(uuid,uuid,uuid,uuid,jsonb,uuid) rename to confirm_registered_packing_core;
revoke all on function app_private.confirm_registered_packing_core(uuid,uuid,uuid,uuid,jsonb,uuid) from public,anon,authenticated,service_role;
create function public.confirm_fulfillment_packing_scan(p_owner uuid,p_custodian uuid,p_location uuid,p_order uuid,p_data jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid;begin
 actor:=app_private.require_fulfillment_packing_source(p_owner,p_custodian,p_location);
 if p_request is null then raise exception 'fulfillment_packing_closure_invalid' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0));
 perform app_private.require_fulfillment_packing_source(p_owner,p_custodian,p_location);
 if exists(select 1 from app_private.fulfillment_packing_key_closures where actor_user_id=actor and request_id=p_request) then
  raise exception 'fulfillment_packing_request_closed' using errcode='23514';end if;
 return app_private.confirm_registered_packing_core(p_owner,p_custodian,p_location,p_order,p_data,p_request);
end $$;
revoke all on function public.confirm_fulfillment_packing_scan(uuid,uuid,uuid,uuid,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.confirm_fulfillment_packing_scan(uuid,uuid,uuid,uuid,jsonb,uuid) to authenticated;

-- The request namespace already is global per actor. Serialize even direct
-- inserts before checking a fence, rather than relying on a racy SELECT alone.
create function app_private.guard_closed_packing_request_key()
returns trigger language plpgsql security definer set search_path='' as $$begin
 perform pg_advisory_xact_lock(hashtextextended(new.actor_user_id::text||':'||new.request_id::text,0));
 if tg_table_name<>'fulfillment_packing_key_closures' and exists(select 1 from app_private.fulfillment_packing_key_closures
  where actor_user_id=new.actor_user_id and request_id=new.request_id) then
  raise exception 'fulfillment_packing_request_closed' using errcode='23514';end if;
 return new;
end $$;
revoke all on function app_private.guard_closed_packing_request_key() from public,anon,authenticated,service_role;
create trigger packing_closed_key_lock before insert on app_private.fulfillment_packing_key_closures
 for each row execute function app_private.guard_closed_packing_request_key();
create trigger packing_intent_closed_key_guard before insert on app_private.fulfillment_packing_intents
 for each row execute function app_private.guard_closed_packing_request_key();
create trigger packing_event_closed_key_guard before insert on app_private.fulfillment_packing_events
 for each row execute function app_private.guard_closed_packing_request_key();
create trigger packing_receipt_closed_key_guard before insert on public.fulfillment_access_request_receipts
 for each row execute function app_private.guard_closed_packing_request_key();

create function app_private.verify_packing_key_closure()
returns trigger language plpgsql security definer set search_path='' as $$begin
 if not app_private.buyer_setup_clean_text(to_jsonb(new.reason),1,120) or
  exists(select 1 from app_private.fulfillment_packing_intents where actor_user_id=new.actor_user_id and request_id=new.request_id) or
  exists(select 1 from app_private.fulfillment_packing_events where actor_user_id=new.actor_user_id and request_id=new.request_id) or
  exists(select 1 from public.fulfillment_access_request_receipts where actor_user_id=new.actor_user_id and request_id=new.request_id) or
  not exists(select 1 from public.bulk_buyer_audit a where a.id=new.audit_id and a.tenant_id=new.owner_tenant_id and a.actor_id=new.actor_user_id
   and a.subject_id=new.id and a.action='packing_key_closed' and a.created_at=new.created_at) or
  not exists(select 1 from public.orders o join public.fulfillment_linked_orders l on l.retail_order_id=o.id where o.id=new.order_id
   and o.tenant_id=new.owner_tenant_id and l.client_tenant_id=new.owner_tenant_id and l.stock_source_location_id=new.location_id
   and l.provider_id is not distinct from new.custodian_provider_id) then
  raise exception 'fulfillment_packing_closure_unbound' using errcode='23514';end if;
 return null;
end $$;
revoke all on function app_private.verify_packing_key_closure() from public,anon,authenticated,service_role;
create constraint trigger packing_key_closure_binding after insert on app_private.fulfillment_packing_key_closures deferrable initially deferred
 for each row execute function app_private.verify_packing_key_closure();
create function app_private.protect_packing_key_closure_audit()
returns trigger language plpgsql security definer set search_path='' as $$begin
 if exists(select 1 from app_private.fulfillment_packing_key_closures where audit_id=old.id) then
  raise exception 'fulfillment_immutable_record' using errcode='42501';end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
revoke all on function app_private.protect_packing_key_closure_audit() from public,anon,authenticated,service_role;
create trigger protect_packing_key_closure_audit before update or delete on public.bulk_buyer_audit
 for each row execute function app_private.protect_packing_key_closure_audit();
commit;
