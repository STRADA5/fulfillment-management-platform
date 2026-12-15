-- LOCAL REVIEW CANDIDATE ONLY. Hosted installation needs exact scoped approval.
-- Historical own-key lookup; no packing/registration/replay/stock mutation.
begin;
create function public.read_fulfillment_packing_confirmation_request(p_owner uuid,p_order uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid;source jsonb;event app_private.fulfillment_packing_events;proof jsonb;
begin
 actor:=app_private.require_fulfillment_actor();
 if p_request is null then raise exception 'fulfillment_packing_request_invalid' using errcode='22023';end if;
 source:=public.read_fulfillment_packing_order_source(p_owner,p_order);
 if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0)) then
  raise exception 'fulfillment_packing_busy' using errcode='40001';end if;
 select * into event from app_private.fulfillment_packing_events where actor_user_id=actor and request_id=p_request;
 if event.id is not null then
  if event.owner_tenant_id is distinct from p_owner or event.order_id is distinct from p_order or
   event.location_id is distinct from (source->>'location_id')::uuid or
   event.custodian_provider_id is distinct from (source->>'custodian_provider_id')::uuid then
   raise exception 'fulfillment_packing_event_denied' using errcode='42501';end if;
  if app_private.packing_confirmation_request_bound(event) is distinct from true then
   raise exception 'fulfillment_packing_original_evidence_required' using errcode='23514';end if;
  proof:=public.read_fulfillment_packing_confirmation(p_owner,event.custodian_provider_id,event.location_id,p_order,event.id);
 end if;
 -- Reauthorize and rederive current custody even for a negative result.
 if public.read_fulfillment_packing_order_source(p_owner,p_order) is distinct from source then
  raise exception 'fulfillment_packing_source_changed' using errcode='40001';end if;
 return jsonb_build_object('owner_tenant_id',p_owner,'order_id',p_order,'actor_user_id',actor,'request_id',p_request,
  'read_only',true,'inventory_changed',false,'event',proof);
end $$;
revoke all on function public.read_fulfillment_packing_confirmation_request(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_packing_confirmation_request(uuid,uuid,uuid) to authenticated;
commit;
