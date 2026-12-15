-- LOCAL ONLY. New scoped hosted approval/backup/ACL review required.
-- One package per explicitly confirmed scan. No stock/payment/dispatch write.
begin;
create table app_private.fulfillment_packing_events (
 id uuid primary key, owner_tenant_id uuid not null references public.tenants(id),
 custodian_provider_id uuid references public.fulfillment_provider_accounts(id), location_id uuid not null references public.fulfillment_locations(id),
 order_id uuid not null references public.orders(id), reservation_id uuid not null references public.order_inventory_reservations(id),
 actor_user_id uuid not null references auth.users(id), request_id uuid not null,
 packed_packages_after integer not null check(packed_packages_after>0),
 evidence jsonb not null check(jsonb_typeof(evidence)='object'), created_at timestamptz not null,
 unique(actor_user_id,request_id),unique(reservation_id,packed_packages_after)
);
alter table app_private.fulfillment_packing_events enable row level security;
revoke all on app_private.fulfillment_packing_events from public,anon,authenticated,service_role;
create trigger protect_fulfillment_packing_events before update or delete on app_private.fulfillment_packing_events
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function public.read_fulfillment_packing_order_source(p_owner uuid,p_order uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare link public.fulfillment_linked_orders;
begin
 perform app_private.require_fulfillment_workspace(p_owner);
 select l.* into link from public.fulfillment_linked_orders l join public.orders o on o.id=l.retail_order_id
   where l.retail_order_id=p_order and l.client_tenant_id=p_owner and o.tenant_id=p_owner and o.deleted_at is null
     and exists(select 1 from public.bulk_buyer_orders where order_id=p_order and tenant_id=p_owner);
 if link.id is null then raise exception 'fulfillment_packing_order_denied' using errcode='42501'; end if;
 perform app_private.require_fulfillment_packing_source(p_owner,link.provider_id,link.stock_source_location_id);
 return jsonb_build_object('owner_tenant_id',p_owner,'order_id',p_order,'custodian_provider_id',link.provider_id,'location_id',link.stock_source_location_id);
end $$;
revoke all on function public.read_fulfillment_packing_order_source(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_packing_order_source(uuid,uuid) to authenticated;

-- V1 remains unchanged and cannot claim counters it never implemented.
create function public.read_fulfillment_packing_verification(p_owner uuid,p_custodian uuid,p_location uuid,p_order uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare snapshot jsonb; line jsonb; lines jsonb:='[]'; packed integer;
begin
 snapshot:=public.read_fulfillment_packing_snapshot(p_owner,p_custodian,p_location,p_order);
 for line in select value from jsonb_array_elements(snapshot->'lines') loop
   select count(*)::integer into packed from app_private.fulfillment_packing_events where reservation_id=(line->>'reservation_id')::uuid;
   if packed>(line->>'allocated_packages')::integer then raise exception 'fulfillment_packing_evidence_invalid' using errcode='23514'; end if;
   lines:=lines||jsonb_build_array(line||jsonb_build_object('packed_packages',packed,'remaining_packages',(line->>'allocated_packages')::integer-packed));
 end loop;
 return snapshot||jsonb_build_object('confirmation_supported',true,'lines',lines);
end $$;
revoke all on function public.read_fulfillment_packing_verification(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_packing_verification(uuid,uuid,uuid,uuid) to authenticated;

create function public.confirm_fulfillment_packing_scan(p_owner uuid,p_custodian uuid,p_location uuid,p_order uuid,p_data jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid; payload jsonb; replay jsonb; snapshot jsonb; line jsonb; result jsonb;
 event_id uuid:=gen_random_uuid(); recorded timestamptz:=clock_timestamp(); count_before integer; row_order public.orders;
begin
 actor:=app_private.require_fulfillment_packing_source(p_owner,p_custodian,p_location);
 if p_data is null or jsonb_typeof(p_data)<>'object' or not(p_data ?& array['reservation_id','order_item_id','variant_id','batch_id','sku',
   'expected_packed_packages','expected_reservation_updated_at','expected_item_updated_at','expected_batch_updated_at','expected_balance_version','expected_link_version','identity_checked','lot_checked']) or
   p_data-array['reservation_id','order_item_id','variant_id','batch_id','sku','expected_packed_packages','expected_reservation_updated_at',
     'expected_item_updated_at','expected_batch_updated_at','expected_balance_version','expected_link_version','identity_checked','lot_checked']<>'{}'::jsonb or
   p_data->'identity_checked'<>'true'::jsonb or p_data->'lot_checked'<>'true'::jsonb then
   raise exception 'fulfillment_packing_input_invalid' using errcode='22023'; end if;
 if exists(select 1 from jsonb_each(p_data) e where e.key in ('reservation_id','order_item_id','variant_id','batch_id') and
     (jsonb_typeof(e.value)<>'string' or (e.value#>>'{}')!~'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')) or
   jsonb_typeof(p_data->'sku')<>'string' or char_length(p_data->>'sku')>36 or
   exists(select 1 from jsonb_each(p_data) e where e.key in ('expected_packed_packages','expected_balance_version','expected_link_version') and
     (jsonb_typeof(e.value)<>'number' or (e.value#>>'{}')!~'^(0|[1-9][0-9]{0,9})$' or (e.value#>>'{}')::numeric>2147483647)) or
   exists(select 1 from jsonb_each(p_data) e where e.key in ('expected_reservation_updated_at','expected_item_updated_at','expected_batch_updated_at') and
     (jsonb_typeof(e.value)<>'string' or not isfinite((e.value#>>'{}')::timestamptz))) then
   raise exception 'fulfillment_packing_input_invalid' using errcode='22023'; end if;
 -- Serializes all packers on the canonical order; no reverse-order waits.
 select * into row_order from public.orders where id=p_order and tenant_id=p_owner for update nowait;
 if row_order.id is null or row_order.deleted_at is not null or not exists(select 1 from public.fulfillment_linked_orders
   where retail_order_id=p_order and client_tenant_id=p_owner and provider_id is not distinct from p_custodian and stock_source_location_id=p_location) then
   raise exception 'fulfillment_packing_order_denied' using errcode='42501'; end if;
 payload:=jsonb_build_object('owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,'order_id',p_order,'data',p_data);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'confirm_packing_scan',payload);
 if replay is not null then return replay||jsonb_build_object('replayed',true); end if;
 snapshot:=public.read_fulfillment_packing_verification(p_owner,p_custodian,p_location,p_order);
 select value into line from jsonb_array_elements(snapshot->'lines') where value->>'reservation_id'=p_data->>'reservation_id';
 if line is null or line->>'order_item_id'<>p_data->>'order_item_id' or line->>'batch_id'<>p_data->>'batch_id' or
   line->>'variant_id'<>p_data->>'variant_id' or line->>'sku'<>p_data->>'sku' then
   raise exception 'fulfillment_packing_scan_mismatch' using errcode='23514'; end if;
 count_before:=(line->>'packed_packages')::integer;
 if count_before<>(p_data->>'expected_packed_packages')::integer or
   (line->>'reservation_updated_at')::timestamptz<>(p_data->>'expected_reservation_updated_at')::timestamptz or
   (line->>'item_updated_at')::timestamptz<>(p_data->>'expected_item_updated_at')::timestamptz or
   (line->>'batch_updated_at')::timestamptz<>(p_data->>'expected_batch_updated_at')::timestamptz or
   (line->>'balance_version')::integer<>(p_data->>'expected_balance_version')::integer or
   (snapshot->>'linked_order_version')::integer<>(p_data->>'expected_link_version')::integer then
   raise exception 'fulfillment_packing_changed' using errcode='40001'; end if;
 if (line->>'remaining_packages')::integer<1 then raise exception 'fulfillment_packing_already_counted' using errcode='23514'; end if;
 result:=jsonb_build_object('packing_event_id',event_id,'owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,
   'order_id',p_order,'reservation_id',line->'reservation_id','order_item_id',line->'order_item_id','variant_id',line->'variant_id','batch_id',line->'batch_id',
   'sku',line->'sku','units_per_pack',line->'units_per_pack','package_count',1,'packed_packages_after',count_before+1,
   'remaining_packages_after',(line->>'remaining_packages')::integer-1,'allocated_packages',line->'allocated_packages',
   'source_available_packages_at_confirmation',line->'source_available_packages','batch_available_packages_at_confirmation',line->'batch_available_packages',
   'lot_number',line->'lot_number','supplier_lot_number',line->'supplier_lot_number','expires_at',line->'expires_at',
   'actor_user_id',actor,'recorded_at',recorded,'inventory_changed',false,'packing_saved',true,'replayed',false);
 insert into app_private.fulfillment_packing_events(id,owner_tenant_id,custodian_provider_id,location_id,order_id,reservation_id,actor_user_id,request_id,packed_packages_after,evidence,created_at)
 values(event_id,p_owner,p_custodian,p_location,p_order,(line->>'reservation_id')::uuid,actor,p_request,count_before+1,
   jsonb_build_object('input',p_data,'before_line',line,'result',result),recorded);
 perform app_private.require_fulfillment_packing_source(p_owner,p_custodian,p_location);
 return app_private.finish_fulfillment_access_request(actor,p_request,'confirm_packing_scan',payload,result);
exception when lock_not_available then raise exception 'fulfillment_packing_busy' using errcode='40001';
 when invalid_text_representation or datetime_field_overflow or invalid_datetime_format then
   raise exception 'fulfillment_packing_input_invalid' using errcode='22023';
end $$;
revoke all on function public.confirm_fulfillment_packing_scan(uuid,uuid,uuid,uuid,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.confirm_fulfillment_packing_scan(uuid,uuid,uuid,uuid,jsonb,uuid) to authenticated;

create function app_private.verify_fulfillment_packing_event()
returns trigger language plpgsql security definer set search_path='' as $$
declare reservation public.order_inventory_reservations; line jsonb:=new.evidence->'before_line'; result jsonb:=new.evidence->'result';
begin
 select * into reservation from public.order_inventory_reservations where id=new.reservation_id;
 if reservation.id is null or reservation.order_id<>new.order_id or reservation.tenant_id<>new.owner_tenant_id or
   line->>'reservation_id' is distinct from new.reservation_id::text or line->>'batch_id' is distinct from reservation.batch_id::text or
   (line->>'packed_packages')::integer is distinct from new.packed_packages_after-1 or
   result->>'packing_event_id' is distinct from new.id::text or result->>'actor_user_id' is distinct from new.actor_user_id::text or
   (result->>'packed_packages_after')::integer is distinct from new.packed_packages_after or
   (select count(*) from app_private.fulfillment_packing_events where reservation_id=new.reservation_id)<>(select max(packed_packages_after) from app_private.fulfillment_packing_events where reservation_id=new.reservation_id) or
   (select max(packed_packages_after) from app_private.fulfillment_packing_events where reservation_id=new.reservation_id)>reservation.quantity or
   not exists(select 1 from public.fulfillment_access_request_receipts receipt where receipt.actor_user_id=new.actor_user_id and receipt.request_id=new.request_id
     and receipt.action='confirm_packing_scan' and receipt.result=new.evidence->'result' and receipt.payload=jsonb_build_object('owner_tenant_id',new.owner_tenant_id,
       'custodian_provider_id',new.custodian_provider_id,'location_id',new.location_id,'order_id',new.order_id,'data',new.evidence->'input')) then
   raise exception 'fulfillment_packing_event_unbound' using errcode='23514'; end if;
 return null;
end $$;
revoke all on function app_private.verify_fulfillment_packing_event() from public,anon,authenticated,service_role;
create constraint trigger verify_fulfillment_packing_event after insert on app_private.fulfillment_packing_events
 deferrable initially deferred for each row execute function app_private.verify_fulfillment_packing_event();

create function public.read_fulfillment_packing_confirmation(p_owner uuid,p_custodian uuid,p_location uuid,p_order uuid,p_event uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare event app_private.fulfillment_packing_events;
begin
 perform app_private.require_fulfillment_packing_source(p_owner,p_custodian,p_location);
 select * into event from app_private.fulfillment_packing_events where id=p_event and owner_tenant_id=p_owner and
   custodian_provider_id is not distinct from p_custodian and location_id=p_location and order_id=p_order;
 if event.id is null then raise exception 'fulfillment_packing_event_denied' using errcode='42501'; end if;
 return jsonb_build_object('event_id',event.id,'actor_user_id',event.actor_user_id,'request_id',event.request_id,
   'recorded_at',event.created_at,'input',event.evidence->'input','result',event.evidence->'result','historical',true);
end $$;
revoke all on function public.read_fulfillment_packing_confirmation(uuid,uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_packing_confirmation(uuid,uuid,uuid,uuid,uuid) to authenticated;
commit;
