-- LOCAL ONLY. Separate scoped hosted installation/backup/ACL approval required.
-- Positive own-actor committed history only; absence never proves a scan failed.
begin;
create index fulfillment_packing_actor_history_idx
 on app_private.fulfillment_packing_events(owner_tenant_id,order_id,actor_user_id,created_at desc,id desc);

create function app_private.packing_confirmation_request_bound(e app_private.fulfillment_packing_events)
returns boolean language sql stable set search_path='' as $$
 select e.evidence->'result'->>'packing_event_id'=e.id::text
  and e.evidence->'result'->>'actor_user_id'=e.actor_user_id::text
  and e.evidence->'result'->>'order_id'=e.order_id::text
  and e.evidence->'result'->>'owner_tenant_id'=e.owner_tenant_id::text
  and exists(select 1 from public.fulfillment_access_request_receipts r
   where r.actor_user_id=e.actor_user_id and r.request_id=e.request_id and r.action='confirm_packing_scan'
    and r.payload=jsonb_build_object('owner_tenant_id',e.owner_tenant_id,'custodian_provider_id',e.custodian_provider_id,
     'location_id',e.location_id,'order_id',e.order_id,'data',e.evidence->'input')
    and r.result=e.evidence->'result')
$$;
revoke all on function app_private.packing_confirmation_request_bound(app_private.fulfillment_packing_events) from public,anon,authenticated,service_role;

create function public.list_fulfillment_packing_confirmations(p_owner uuid,p_order uuid,p_before_at timestamptz default null,p_before_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid; source jsonb; items jsonb; more boolean; last_item jsonb;
begin
 if p_owner is null or p_order is null or (p_before_at is null)<>(p_before_id is null) or
  (p_before_at is not null and (not isfinite(p_before_at) or p_before_at<'0001-01-01T00:00:00Z'::timestamptz or p_before_at>='10000-01-01T00:00:00Z'::timestamptz)) then
  raise exception 'fulfillment_packing_recovery_input_invalid' using errcode='22023';end if;
 source:=public.read_fulfillment_packing_order_source(p_owner,p_order);
 actor:=app_private.require_fulfillment_actor();
 with candidates as materialized (
  select e.* from app_private.fulfillment_packing_events e
  where e.owner_tenant_id=p_owner and e.order_id=p_order and e.actor_user_id=actor
   and e.location_id=(source->>'location_id')::uuid
   and e.custodian_provider_id is not distinct from (source->>'custodian_provider_id')::uuid
   and (p_before_at is null or (e.created_at,e.id)<(p_before_at,p_before_id))
   and app_private.packing_confirmation_request_bound(e)
  order by e.created_at desc,e.id desc limit 51
 ),page as (select * from candidates order by created_at desc,id desc limit 50)
 select coalesce((select jsonb_agg(jsonb_build_object('event_id',id,'request_id',request_id,
   'recorded_at',to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
   'sku',evidence->'result'->'sku','units_per_pack',evidence->'result'->'units_per_pack','lot_number',evidence->'result'->'lot_number',
   'packed_packages_after',evidence->'result'->'packed_packages_after','remaining_packages_after',evidence->'result'->'remaining_packages_after',
   'allocated_packages',evidence->'result'->'allocated_packages') order by created_at desc,id desc) from page),'[]'::jsonb),
   (select count(*)>50 from candidates) into items,more;
 if public.read_fulfillment_packing_order_source(p_owner,p_order) is distinct from source then
  raise exception 'fulfillment_packing_recovery_source_changed' using errcode='40001';end if;
 last_item:=items->-1;
 return jsonb_build_object('owner_tenant_id',p_owner,'order_id',p_order,'actor_user_id',actor,'read_only',true,'inventory_changed',false,
  'items',items,'next_cursor',case when more then jsonb_build_object('recorded_at',last_item->>'recorded_at','event_id',last_item->>'event_id') else null end);
end $$;
revoke all on function public.list_fulfillment_packing_confirmations(uuid,uuid,timestamptz,uuid) from public,anon,authenticated,service_role;
grant execute on function public.list_fulfillment_packing_confirmations(uuid,uuid,timestamptz,uuid) to authenticated;
commit;
