-- LOCAL ONLY. Manual tracking for fully checked booked orders; no label purchase.
-- Booking/stock history stays allocated, just as in the existing bulk shipping lane.
begin;
do $$begin
 if to_regprocedure('public.prepare_warehouse_booking_packing(uuid,uuid,uuid,uuid)') is null then
  raise exception 'warehouse_dispatch_packing_prerequisite_missing';end if;
 if strpos(pg_get_functiondef('app_private.warehouse_booking_payment_proof(uuid,uuid)'::regprocedure),'provider.environment=''live''')=0 then
  raise exception 'warehouse_dispatch_live_payment_gate_required';end if;
end $$;
create table app_private.warehouse_dispatches(
 booking_id uuid primary key references app_private.warehouse_bookings(id) on delete restrict,
 shipment_id uuid not null unique references public.shipments(id) on delete restrict deferrable initially deferred,
 actor_user_id uuid not null references auth.users(id) on delete restrict,request_id uuid not null,
 carrier text not null,tracking_number text not null,review jsonb not null check(jsonb_typeof(review)='object'),
 result jsonb not null check(jsonb_typeof(result)='object'),created_at timestamptz not null default clock_timestamp(),unique(actor_user_id,request_id)
);
alter table app_private.warehouse_dispatches enable row level security;
revoke all on app_private.warehouse_dispatches from public,anon,authenticated,service_role;
create trigger freeze_warehouse_dispatches before update or delete on app_private.warehouse_dispatches
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.warehouse_dispatch_shipment_bound(p_shipment jsonb)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from app_private.warehouse_dispatches dispatched join app_private.warehouse_bookings booking on booking.id=dispatched.booking_id
  where dispatched.shipment_id::text=p_shipment->>'id' and booking.order_id::text=p_shipment->>'order_id'
   and booking.client_tenant_id::text=p_shipment->>'tenant_id' and dispatched.carrier=p_shipment->>'carrier'
   and dispatched.tracking_number=p_shipment->>'tracking_number' and booking.status='reserved' and booking.version=1)
$$;
revoke all on function app_private.warehouse_dispatch_shipment_bound(jsonb) from public,anon,authenticated,service_role;
create function app_private.warehouse_dispatch_order_bound(p_order uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from app_private.warehouse_dispatches dispatched join app_private.warehouse_bookings booking on booking.id=dispatched.booking_id
  join public.shipments shipment on shipment.id=dispatched.shipment_id and shipment.order_id=booking.order_id and shipment.tenant_id=booking.client_tenant_id
  where booking.order_id=p_order and booking.status='reserved' and booking.version=1
   and app_private.warehouse_dispatch_shipment_bound(to_jsonb(shipment)))
$$;
revoke all on function app_private.warehouse_dispatch_order_bound(uuid) from public,anon,authenticated,service_role;
do $$declare body text;needle text;begin
 body:=pg_get_functiondef('app_private.guard_warehouse_booking_fulfillment()'::regprocedure);
 needle:='if (tg_table_name<>''orders'' and not(tg_table_name=''fulfillment_linked_orders'' and app_private.warehouse_booking_link_bound(jsonb_populate_record(null::public.fulfillment_linked_orders,to_jsonb(new))))) or (tg_table_name=''orders'' and new.status in(''shipped'',''delivered'',''fulfilled'',''completed'')) then';
 if length(body)-length(replace(body,needle,''))<>length(needle) then raise exception 'warehouse_dispatch_guard_predecessor_changed';end if;
 execute replace(body,needle,E'if tg_table_name=''orders'' and exists(select 1 from app_private.warehouse_dispatches sent where sent.booking_id=booking.id) and new.status<>''shipped'' then raise exception ''warehouse_dispatch_order_closed'' using errcode=''23514'';end if;\n if tg_table_name=''shipments'' and app_private.warehouse_dispatch_shipment_bound(to_jsonb(new)) then return new;end if;\n if tg_table_name=''orders'' and new.status=''shipped'' and app_private.warehouse_dispatch_order_bound((to_jsonb(new)->>''id'')::uuid) then return new;end if;\n '||needle);
end $$;

create function public.read_warehouse_booking_dispatch(p_client uuid,p_order uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_warehouse_booking_actor();booking app_private.warehouse_bookings;sent app_private.warehouse_dispatches;
 snapshot jsonb;workspace jsonb;relation uuid;number text;warehouse text;
begin
 workspace:=app_private.require_fulfillment_workspace(p_client);
 if (workspace->>'can_ship')::boolean is distinct from true then raise exception 'warehouse_dispatch_access_denied' using errcode='42501';end if;
 select * into booking from app_private.warehouse_bookings where client_tenant_id=p_client and order_id=p_order;
 if booking.id is null or booking.status<>'reserved' then raise exception 'warehouse_dispatch_source_required' using errcode='23514';end if;
 perform app_private.require_fulfillment_packing_source(p_client,booking.provider_id,booking.location_id);
 perform app_private.lock_warehouse_packing_source(p_client,booking.provider_id,booking.location_id);
 select relationship_id into relation from app_private.warehouse_packing_handoffs where booking_id=booking.id;
 perform app_private.require_active_fulfillment_relationship(relation,booking.provider_id,p_client,'fulfillment');
 select * into sent from app_private.warehouse_dispatches where booking_id=booking.id;
 if sent.booking_id is not null then return jsonb_build_object('client_tenant_id',p_client,'order_id',p_order,'state','recorded','shipment',sent.result,'historical',true,'read_only',true);end if;
 snapshot:=public.read_fulfillment_packing_verification(p_client,booking.provider_id,booking.location_id,p_order);
 if exists(select 1 from jsonb_array_elements(snapshot->'lines') line where (line->>'remaining_packages')::integer<>0) then
  raise exception 'warehouse_dispatch_all_packages_required' using errcode='23514';end if;
 select order_number into number from public.orders where id=p_order and tenant_id=p_client;
 select name into warehouse from public.fulfillment_locations where id=booking.location_id;
 return jsonb_build_object('client_tenant_id',p_client,'order_id',p_order,'booking_id',booking.id,'state','review','review',snapshot,'order_number',number,'warehouse_name',warehouse,'read_only',true);
exception when lock_not_available then raise exception 'warehouse_dispatch_busy' using errcode='40001';end $$;
revoke all on function public.read_warehouse_booking_dispatch(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_warehouse_booking_dispatch(uuid,uuid) to authenticated;

create function public.dispatch_warehouse_booking(p_client uuid,p_order uuid,p_review jsonb,p_carrier text,p_tracking text,p_dispatched boolean,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_warehouse_booking_actor();booking app_private.warehouse_bookings;saved app_private.warehouse_dispatches;
 current jsonb;payload jsonb;replay jsonb;result jsonb;shipment uuid:=gen_random_uuid();workspace jsonb;relationship uuid;
begin
 if p_request is null or p_dispatched is distinct from true or jsonb_typeof(p_review) is distinct from 'object'
  or p_carrier is null or p_tracking is null or char_length(btrim(p_carrier)) not between 2 and 80 or char_length(btrim(p_tracking)) not between 4 and 120
  or p_carrier~'[[:cntrl:]]' or p_tracking~'[[:cntrl:]]' then raise exception 'warehouse_dispatch_input_invalid' using errcode='22023';end if;
 workspace:=app_private.require_fulfillment_workspace(p_client);
 if (workspace->>'can_ship')::boolean is distinct from true then raise exception 'warehouse_dispatch_access_denied' using errcode='42501';end if;
 if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0)) then raise exception 'warehouse_dispatch_busy' using errcode='40001';end if;
 select * into booking from app_private.warehouse_bookings where client_tenant_id=p_client and order_id=p_order;
 if booking.id is null then raise exception 'warehouse_dispatch_access_denied' using errcode='42501';end if;
 perform 1 from public.orders where id=p_order and tenant_id=p_client for update nowait;
 perform app_private.require_fulfillment_packing_source(p_client,booking.provider_id,booking.location_id);
 perform app_private.lock_warehouse_packing_source(p_client,booking.provider_id,booking.location_id);
 select relationship_id into relationship from app_private.warehouse_packing_handoffs where booking_id=booking.id;
 perform app_private.require_active_fulfillment_relationship(relationship,booking.provider_id,p_client,'fulfillment');
 payload:=jsonb_build_object('client',p_client,'order',p_order,'review',p_review,'carrier',btrim(p_carrier),'tracking',btrim(p_tracking),'dispatched',true);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'dispatch_warehouse_booking',payload);
 select * into saved from app_private.warehouse_dispatches where booking_id=booking.id;
 if saved.booking_id is not null then
  if replay is null or saved.actor_user_id<>actor or saved.request_id<>p_request then raise exception 'warehouse_dispatch_already_recorded' using errcode='40001';end if;
  return replay;
 end if;
 current:=public.read_warehouse_booking_dispatch(p_client,p_order);
 if current->>'state' is distinct from 'review' or current->'review' is distinct from p_review then raise exception 'warehouse_dispatch_review_changed' using errcode='40001';end if;
 if exists(select 1 from public.shipments where order_id=p_order) then raise exception 'warehouse_dispatch_shipment_exists' using errcode='23514';end if;
 result:=jsonb_build_object('client_tenant_id',p_client,'order_id',p_order,'booking_id',booking.id,'shipment_id',shipment,'request_id',p_request,
  'carrier',btrim(p_carrier),'tracking_number',btrim(p_tracking),'status','in_transit','inventory_changed',false,'label_purchased',false);
 insert into app_private.warehouse_dispatches(booking_id,shipment_id,actor_user_id,request_id,carrier,tracking_number,review,result)
  values(booking.id,shipment,actor,p_request,btrim(p_carrier),btrim(p_tracking),p_review,result);
 insert into public.shipments(id,tenant_id,order_id,carrier,tracking_number,status,shipped_at)
  values(shipment,p_client,p_order,btrim(p_carrier),btrim(p_tracking),'in_transit',clock_timestamp());
 update public.orders set status='shipped',updated_at=clock_timestamp() where id=p_order and tenant_id=p_client;
 insert into public.shipment_events(tenant_id,shipment_id,status,details) values(p_client,shipment,'in_transit','Manual tracking recorded after verified payment and complete package checks. No platform label was purchased.');
 insert into public.order_status_events(tenant_id,order_id,status,note,actor_user_id,actor_label)
  values(p_client,p_order,'shipped','Recorded carrier handoff; existing stock allocation preserved.',actor,'Assigned warehouse');
 return app_private.finish_fulfillment_access_request(actor,p_request,'dispatch_warehouse_booking',payload,result);
exception when lock_not_available then raise exception 'warehouse_dispatch_busy' using errcode='40001';end $$;
revoke all on function public.dispatch_warehouse_booking(uuid,uuid,jsonb,text,text,boolean,uuid) from public,anon,authenticated,service_role;
grant execute on function public.dispatch_warehouse_booking(uuid,uuid,jsonb,text,text,boolean,uuid) to authenticated;

create function app_private.verify_warehouse_dispatch()
returns trigger language plpgsql security definer set search_path='' as $$
declare booking app_private.warehouse_bookings;shipment public.shipments;
begin
 select * into booking from app_private.warehouse_bookings where id=new.booking_id;
 select * into shipment from public.shipments where id=new.shipment_id;
 if shipment.id is null or shipment.status<>'in_transit' or app_private.warehouse_dispatch_shipment_bound(to_jsonb(shipment)) is distinct from true
  or new.review->>'owner_tenant_id' is distinct from booking.client_tenant_id::text or new.review->>'order_id' is distinct from booking.order_id::text
  or new.review->>'location_id' is distinct from booking.location_id::text or new.review->>'custodian_provider_id' is distinct from booking.provider_id::text
  or exists(select 1 from jsonb_array_elements(new.review->'lines') line where (line->>'remaining_packages')::integer<>0)
  or not exists(select 1 from public.fulfillment_access_request_receipts receipt where receipt.actor_user_id=new.actor_user_id and receipt.request_id=new.request_id
   and receipt.action='dispatch_warehouse_booking' and receipt.payload=jsonb_build_object('client',booking.client_tenant_id,'order',booking.order_id,
    'review',new.review,'carrier',new.carrier,'tracking',new.tracking_number,'dispatched',true) and receipt.result=new.result)
  or not exists(select 1 from public.shipment_events where shipment_id=new.shipment_id and tenant_id=booking.client_tenant_id and status='in_transit')
  or not exists(select 1 from public.order_status_events where order_id=booking.order_id and tenant_id=booking.client_tenant_id and status='shipped' and actor_user_id=new.actor_user_id) then
  raise exception 'warehouse_dispatch_commit_proof_invalid' using errcode='23514';end if;
 return null;
end $$;
revoke all on function app_private.verify_warehouse_dispatch() from public,anon,authenticated,service_role;
create constraint trigger verify_warehouse_dispatch after insert on app_private.warehouse_dispatches
 deferrable initially deferred for each row execute function app_private.verify_warehouse_dispatch();
commit;
