-- LOCAL ONLY. Unpublished stock-hold core; packing/payment integration is separate.
begin;
do $$begin
 if to_regprocedure('public.preview_fulfillment_warehouse_booking(uuid,uuid,uuid)') is null then
  raise exception 'warehouse_booking_review_prerequisite_missing';end if;
end $$;
create table app_private.warehouse_bookings(
 id uuid primary key,client_tenant_id uuid not null references public.tenants(id) on delete restrict,
 order_id uuid not null unique references public.orders(id) on delete restrict,
 location_id uuid not null references public.fulfillment_locations(id) on delete restrict,
 provider_id uuid not null references public.fulfillment_provider_accounts(id) on delete restrict,
 status text not null check(status in('reserved','released')),version integer not null check(version in(1,2)),
 review jsonb not null check(jsonb_typeof(review)='object'),
 created_by uuid not null references auth.users(id),request_id uuid not null,
 released_by uuid references auth.users(id),release_request uuid,
 created_at timestamptz not null default clock_timestamp(),
 unique(created_by,request_id),
 check((status='reserved' and version=1 and released_by is null and release_request is null)
   or(status='released' and version=2 and released_by is not null and release_request is not null))
);
create table app_private.warehouse_booking_lines(
 booking_id uuid not null references app_private.warehouse_bookings(id) on delete restrict,
 order_item_id uuid not null unique references public.order_items(id) on delete restrict,
 reservation_id uuid not null unique references public.order_inventory_reservations(id) on delete restrict,
 batch_id uuid not null references public.batches(id) on delete restrict,
 quantity integer not null check(quantity>0),primary key(booking_id,order_item_id)
);
create table app_private.warehouse_booking_events(
 booking_id uuid not null references app_private.warehouse_bookings(id) on delete restrict,
 version integer not null check(version in(1,2)),event_type text not null check(event_type in('reserved','released')),
 actor_user_id uuid not null references auth.users(id),request_id uuid not null,evidence jsonb not null,
 created_at timestamptz not null default clock_timestamp(),primary key(booking_id,version),unique(actor_user_id,request_id)
);
alter table app_private.warehouse_bookings enable row level security;
alter table app_private.warehouse_booking_lines enable row level security;
alter table app_private.warehouse_booking_events enable row level security;
revoke all on app_private.warehouse_bookings,app_private.warehouse_booking_lines,app_private.warehouse_booking_events from public,anon,authenticated,service_role;
create trigger protect_warehouse_booking_lines before update or delete on app_private.warehouse_booking_lines
 for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger protect_warehouse_booking_events before update or delete on app_private.warehouse_booking_events
 for each row execute function app_private.reject_fulfillment_immutable_change();

-- New holds already debit their exact warehouse balance. Withhold only the
-- older/ambiguous reservations again; otherwise one hold would hide stock twice.
create function app_private.unlocated_warehouse_hold_quantity(p_batch uuid)
returns bigint language sql stable security definer set search_path='' as $$
 select coalesce(sum(reservation.quantity),0) from public.order_inventory_reservations reservation
 where reservation.batch_id=p_batch and reservation.status in('reserved','allocated')
  and not exists(select 1 from app_private.warehouse_booking_lines line
   join app_private.warehouse_bookings booking on booking.id=line.booking_id and booking.status='reserved'
   where line.reservation_id=reservation.id and line.batch_id=reservation.batch_id and line.quantity=reservation.quantity
    and booking.order_id=reservation.order_id and booking.client_tenant_id=reservation.tenant_id)
$$;
revoke all on function app_private.unlocated_warehouse_hold_quantity(uuid) from public,anon,authenticated,service_role;
do $availability_adapter$
declare signature text;definition text;pattern text:=
 $pattern$coalesce\(\(select sum\(reservation.quantity\) from public.order_inventory_reservations reservation\s+where reservation.batch_id=batch.id and reservation.status in \('reserved','allocated'\)\),0\)$pattern$;
begin
 foreach signature in array array['public.read_fulfillment_order_route(uuid,uuid)','public.preview_fulfillment_warehouse_booking(uuid,uuid,uuid)'] loop
  definition:=pg_get_functiondef(signature::regprocedure);
  if (select count(*) from regexp_matches(definition,pattern,'g'))<>1 then
   raise exception 'warehouse_booking_availability_predecessor_changed';end if;
  execute regexp_replace(definition,pattern,'app_private.unlocated_warehouse_hold_quantity(batch.id)');
 end loop;
end $availability_adapter$;

-- Extend only the two single-column ledger checks, retaining their complete
-- effective expressions. Never substitute an older extraction's allowlist.
do $$declare kind text; constraint_name text; expression text; column_number smallint; addition text;
begin
 foreach kind in array array['event_type','source_type'] loop
  constraint_name:='fulfillment_stock_ledger_'||kind||'_check';
  select attnum into column_number from pg_attribute where attrelid='public.fulfillment_stock_ledger'::regclass and attname=kind;
  select pg_get_expr(conbin,conrelid) into expression from pg_constraint
   where conrelid='public.fulfillment_stock_ledger'::regclass and conname=constraint_name
     and contype='c' and convalidated and conkey=array[column_number];
  if expression is null then raise exception 'warehouse_booking_ledger_predecessor_changed';end if;
  addition:=case when kind='event_type' then 'event_type in (''warehouse_order_reserve'',''warehouse_order_release'')' else 'source_type=''warehouse_booking''' end;
  execute format('alter table public.fulfillment_stock_ledger drop constraint %I',constraint_name);
  execute format('alter table public.fulfillment_stock_ledger add constraint %I check ((%s) or (%s))',constraint_name,expression,addition);
 end loop;
end $$;
create unique index warehouse_booking_ledger_once on public.fulfillment_stock_ledger(source_id,event_type,batch_id)
 where source_type='warehouse_booking';

create function app_private.lock_warehouse_booking_scope(p_actor uuid,p_client uuid,p_provider uuid,p_location uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from auth.users where id=p_actor and deleted_at is null and (banned_until is null or banned_until<=now()) for share nowait;
 if not found then raise exception 'warehouse_booking_access_required' using errcode='42501';end if;
 perform 1 from public.tenants where id in(p_client,(select operator_tenant_id from public.fulfillment_provider_accounts where id=p_provider)) order by id for share nowait;
 perform 1 from public.fulfillment_client_entitlements where client_tenant_id=p_client for share nowait;
 perform 1 from public.fulfillment_client_members where client_tenant_id=p_client and user_id=p_actor order by id for share nowait;
 perform 1 from app_private.installation_administrators where user_id=p_actor for share nowait;
 perform 1 from public.fulfillment_provider_accounts where id=p_provider for share nowait;
 perform 1 from public.fulfillment_provider_software_entitlements where provider_id=p_provider for share nowait;
 perform 1 from public.fulfillment_provider_services where provider_id=p_provider and service_key='fulfillment' for share nowait;
 perform 1 from public.fulfillment_locations where id=p_location for share nowait;
 perform 1 from public.fulfillment_location_addresses where id=(select address_id from public.fulfillment_locations where id=p_location) for share nowait;
 perform 1 from public.fulfillment_client_relationships where provider_id=p_provider and client_tenant_id=p_client order by id for share nowait;
 perform 1 from public.fulfillment_client_services where relationship_id in(select id from public.fulfillment_client_relationships where provider_id=p_provider and client_tenant_id=p_client) and service_key='fulfillment' for share nowait;
 if not app_private.has_fulfillment_client_capability(p_actor,p_client,'client.orders.create') then
  raise exception 'warehouse_booking_access_required' using errcode='42501';end if;
end $$;
revoke all on function app_private.lock_warehouse_booking_scope(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function app_private.check_warehouse_booking_ledger()
returns trigger language plpgsql security definer set search_path='' as $$
declare booking app_private.warehouse_bookings; expected integer;
begin
 if new.source_type<>'warehouse_booking' and new.event_type not in('warehouse_order_reserve','warehouse_order_release') then return new;end if;
 select * into booking from app_private.warehouse_bookings where id=new.source_id;
 select sum(quantity)::integer into expected from app_private.warehouse_booking_lines where booking_id=booking.id and batch_id=new.batch_id;
 if new.source_type<>'warehouse_booking' or booking.id is null or expected is null
  or new.stock_owner_tenant_id<>booking.client_tenant_id or new.custodian_provider_id is distinct from booking.provider_id
  or new.location_id<>booking.location_id
  or not((new.event_type='warehouse_order_reserve' and booking.status='reserved' and new.quantity_delta=-expected
    and new.request_id=booking.request_id and new.actor_user_id=booking.created_by)
   or(new.event_type='warehouse_order_release' and booking.status='released' and new.quantity_delta=expected
    and new.request_id=booking.release_request and new.actor_user_id=booking.released_by)) then
   raise exception 'warehouse_booking_ledger_binding_invalid' using errcode='23514';end if;
 return new;
end $$;
revoke all on function app_private.check_warehouse_booking_ledger() from public,anon,authenticated,service_role;
create trigger check_warehouse_booking_ledger before insert on public.fulfillment_stock_ledger
 for each row execute function app_private.check_warehouse_booking_ledger();

create function public.reserve_fulfillment_warehouse_booking(p_client uuid,p_order uuid,p_location uuid,p_review jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_warehouse_booking_actor();provider uuid;payload jsonb;replay jsonb;actual jsonb;
 booking uuid:=gen_random_uuid();saved app_private.warehouse_bookings;line jsonb;reservation uuid;stock record;result jsonb;
begin
 if not app_private.has_fulfillment_client_capability(actor,p_client,'client.orders.create') then
  raise exception 'warehouse_booking_access_required' using errcode='42501';end if;
 if jsonb_typeof(p_review) is distinct from 'object' or jsonb_typeof(p_review->'allocations') is distinct from 'array'
  or jsonb_array_length(p_review->'allocations') not between 1 and 100
  or p_request is null then raise exception 'warehouse_booking_review_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('client',p_client,'order',p_order,'location',p_location,'review',p_review);
 if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0)) then
  raise exception 'warehouse_booking_busy' using errcode='40001';end if;
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'reserve_warehouse_booking',payload);
 if replay is not null then
  select * into saved from app_private.warehouse_bookings where id=(replay->>'booking_id')::uuid and client_tenant_id=p_client and order_id=p_order;
  if saved.id is null then raise exception 'warehouse_booking_recovery_required' using errcode='40001';end if;
  return replay||jsonb_build_object('status',saved.status,'version',saved.version,'stock_reserved',saved.status='reserved');
 end if;
 perform 1 from public.orders where id=p_order and tenant_id=p_client and deleted_at is null for update nowait;
 if not found then raise exception 'warehouse_booking_order_unavailable' using errcode='42501';end if;
 -- Establish approved custody before locking any provider/location records.
 select location.provider_id into provider from public.fulfillment_locations location
  join public.fulfillment_provider_accounts account on account.id=location.provider_id and account.status='active'
  join public.tenants operator on operator.id=account.operator_tenant_id and operator.status='active' and operator.deleted_at is null
  join public.fulfillment_provider_software_entitlements software on software.provider_id=account.id and software.status='active'
  join public.fulfillment_provider_services service on service.provider_id=account.id and service.service_key='fulfillment' and service.status='enabled'
  where location.id=p_location and location.kind='warehouse' and location.status='active'
   and exists(select 1 from public.fulfillment_stock_balances balance where balance.stock_owner_tenant_id=p_client
     and balance.location_id=location.id and balance.custodian_provider_id=account.id and balance.quantity_on_hand>0)
   and(account.operator_tenant_id=p_client or exists(select 1 from public.fulfillment_client_relationships relation
     join public.fulfillment_client_services client_service on client_service.relationship_id=relation.id and client_service.service_key='fulfillment' and client_service.status='enabled'
     where relation.provider_id=account.id and relation.client_tenant_id=p_client and relation.status='active'));
 if provider is null then raise exception 'warehouse_booking_stock_unavailable' using errcode='23514';end if;
 perform app_private.lock_warehouse_booking_scope(actor,p_client,provider,p_location);
 perform 1 from public.order_items where order_id=p_order order by id for update nowait;
 -- Untrusted IDs cannot cause locks on another company's batches or balances.
 perform 1 from public.batches batch where tenant_id=p_client
  and id in(select (value->'stock'->>'batch_id')::uuid from jsonb_array_elements(p_review->'allocations'))
  and exists(select 1 from public.fulfillment_stock_balances balance where balance.batch_id=batch.id and balance.stock_owner_tenant_id=p_client and balance.location_id=p_location and balance.custodian_provider_id=provider)
  order by id for update nowait;
 perform 1 from public.fulfillment_stock_balances where stock_owner_tenant_id=p_client and custodian_provider_id=provider and location_id=p_location
  and batch_id in(select (value->'stock'->>'batch_id')::uuid from jsonb_array_elements(p_review->'allocations')) order by batch_id for update nowait;
 actual:=public.preview_fulfillment_warehouse_booking(p_client,p_order,p_location);
 if actual is distinct from p_review then raise exception 'warehouse_booking_review_changed' using errcode='40001';end if;
 insert into app_private.warehouse_bookings(id,client_tenant_id,order_id,location_id,provider_id,status,version,review,created_by,request_id)
 values(booking,p_client,p_order,p_location,provider,'reserved',1,actual,actor,p_request);
 for line in select value from jsonb_array_elements(actual->'allocations') loop
  reservation:=gen_random_uuid();
  insert into public.order_inventory_reservations(id,tenant_id,order_id,order_item_id,batch_id,quantity,status,expires_at)
   values(reservation,p_client,p_order,(line->>'order_item_id')::uuid,(line->'stock'->>'batch_id')::uuid,(line->>'quantity')::integer,'allocated','infinity');
  insert into app_private.warehouse_booking_lines(booking_id,order_item_id,reservation_id,batch_id,quantity)
   values(booking,(line->>'order_item_id')::uuid,reservation,(line->'stock'->>'batch_id')::uuid,(line->>'quantity')::integer);
  update public.order_items set batch_id=(line->'stock'->>'batch_id')::uuid where id=(line->>'order_item_id')::uuid;
 end loop;
 for stock in select batch_id,sum(quantity)::integer quantity from app_private.warehouse_booking_lines where booking_id=booking group by batch_id order by batch_id loop
  update public.batches set quantity_available=quantity_available-stock.quantity,updated_at=clock_timestamp()
   where id=stock.batch_id and tenant_id=p_client and quantity_available>=stock.quantity;
  if not found then raise exception 'warehouse_booking_stock_changed' using errcode='40001';end if;
  perform app_private.apply_fulfillment_stock_delta(p_client,provider,p_location,stock.batch_id,-stock.quantity,
    'warehouse_order_reserve','warehouse_booking',booking,p_request,actor);
 end loop;
 insert into app_private.warehouse_booking_events(booking_id,version,event_type,actor_user_id,request_id,evidence)
  values(booking,1,'reserved',actor,p_request,jsonb_build_object('order_fingerprint',actual->>'order_fingerprint','location',p_location));
 result:=jsonb_build_object('booking_id',booking,'client_tenant_id',p_client,'order_id',p_order,'location_id',p_location,
  'status','reserved','version',1,'stock_reserved',true,'ready_for_packing',false);
 return app_private.finish_fulfillment_access_request(actor,p_request,'reserve_warehouse_booking',payload,result);
exception when lock_not_available then raise exception 'warehouse_booking_busy' using errcode='40001';
end $$;
revoke all on function public.reserve_fulfillment_warehouse_booking(uuid,uuid,uuid,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.reserve_fulfillment_warehouse_booking(uuid,uuid,uuid,jsonb,uuid) to authenticated;

create function public.cancel_unpaid_warehouse_booking(p_client uuid,p_booking uuid,p_order uuid,p_expected integer,p_reason text,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_warehouse_booking_actor();booking app_private.warehouse_bookings;sale public.orders;
 payload jsonb;replay jsonb;stock record;result jsonb;
begin
 if not app_private.has_fulfillment_client_capability(actor,p_client,'client.orders.create') then
  raise exception 'warehouse_booking_access_required' using errcode='42501';end if;
 if p_request is null or p_expected is distinct from 1 or length(btrim(coalesce(p_reason,''))) not between 1 and 500 then
  raise exception 'warehouse_booking_release_invalid' using errcode='22023';end if;
 payload:=jsonb_build_object('client',p_client,'booking',p_booking,'order',p_order,'version',p_expected,'reason',btrim(p_reason));
 if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0)) then
  raise exception 'warehouse_booking_busy' using errcode='40001';end if;
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'cancel_unpaid_warehouse_booking',payload);
 if replay is not null then return replay;end if;
 select * into booking from app_private.warehouse_bookings where id=p_booking and client_tenant_id=p_client and order_id=p_order;
 if booking.id is null then raise exception 'warehouse_booking_access_required' using errcode='42501';end if;
 select * into sale from public.orders where id=booking.order_id and tenant_id=p_client for update nowait;
 perform app_private.lock_warehouse_booking_scope(actor,p_client,booking.provider_id,booking.location_id);
 select * into booking from app_private.warehouse_bookings where id=p_booking for update nowait;
 if booking.status<>'reserved' or booking.version<>p_expected then raise exception 'warehouse_booking_changed' using errcode='40001';end if;
 -- Payment attempts can have uncertain external outcomes. Never infer a refund
 -- or cancel a checkout here, and never restock a dispatched order.
 if sale.status not in('draft','awaiting_payment') or sale.payment_status<>'pending'
  or exists(select 1 from public.payment_transactions where order_id=sale.id)
  or exists(select 1 from public.shipments where order_id=sale.id)
  or exists(select 1 from public.fulfillment_linked_orders where retail_order_id=sale.id) then
   raise exception 'warehouse_booking_payment_or_dispatch_review_required' using errcode='23514';end if;
 perform 1 from public.batches where id in(select batch_id from app_private.warehouse_booking_lines where booking_id=p_booking) order by id for update nowait;
 perform 1 from public.fulfillment_stock_balances where stock_owner_tenant_id=p_client and custodian_provider_id=booking.provider_id and location_id=booking.location_id
  and batch_id in(select batch_id from app_private.warehouse_booking_lines where booking_id=p_booking) order by batch_id for update nowait;
 perform 1 from public.order_inventory_reservations where id in(select reservation_id from app_private.warehouse_booking_lines where booking_id=p_booking) order by id for update nowait;
 if exists(select 1 from app_private.warehouse_booking_lines line left join public.order_inventory_reservations reservation on reservation.id=line.reservation_id
  where line.booking_id=p_booking and (reservation.id is null or reservation.tenant_id<>p_client or reservation.order_id<>sale.id
   or reservation.order_item_id<>line.order_item_id or reservation.batch_id<>line.batch_id or reservation.quantity<>line.quantity or reservation.status<>'allocated')) then
  raise exception 'warehouse_booking_reconciliation_required' using errcode='40001';end if;
 update app_private.warehouse_bookings set status='released',version=2,released_by=actor,release_request=p_request where id=p_booking;
 for stock in select batch_id,sum(quantity)::integer quantity from app_private.warehouse_booking_lines where booking_id=p_booking group by batch_id order by batch_id loop
  update public.batches set quantity_available=quantity_available+stock.quantity,updated_at=clock_timestamp()
   where id=stock.batch_id and tenant_id=p_client and deleted_at is null and quantity_available<=quantity_received-stock.quantity;
  if not found then raise exception 'warehouse_booking_reconciliation_required' using errcode='40001';end if;
  perform app_private.apply_fulfillment_stock_delta(p_client,booking.provider_id,booking.location_id,stock.batch_id,stock.quantity,
    'warehouse_order_release','warehouse_booking',p_booking,p_request,actor);
 end loop;
 update public.order_inventory_reservations set status='released',updated_at=clock_timestamp()
  where id in(select reservation_id from app_private.warehouse_booking_lines where booking_id=p_booking);
 update public.orders set status='cancelled',updated_at=clock_timestamp() where id=sale.id;
 insert into app_private.warehouse_booking_events(booking_id,version,event_type,actor_user_id,request_id,evidence)
  values(p_booking,2,'released',actor,p_request,jsonb_build_object('reason',btrim(p_reason),'unpaid_only',true));
 result:=jsonb_build_object('booking_id',p_booking,'client_tenant_id',p_client,'order_id',sale.id,'location_id',booking.location_id,
   'status','released','version',2,'stock_reserved',false,'ready_for_packing',false);
 return app_private.finish_fulfillment_access_request(actor,p_request,'cancel_unpaid_warehouse_booking',payload,result);
exception when lock_not_available then raise exception 'warehouse_booking_busy' using errcode='40001';
end $$;
revoke all on function public.cancel_unpaid_warehouse_booking(uuid,uuid,uuid,integer,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.cancel_unpaid_warehouse_booking(uuid,uuid,uuid,integer,text,uuid) to authenticated;

create function public.read_warehouse_booking_request(p_client uuid,p_order uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_warehouse_booking_actor();booking app_private.warehouse_bookings;
begin
 if not app_private.has_fulfillment_client_capability(actor,p_client,'client.orders.create') then
  raise exception 'warehouse_booking_access_required' using errcode='42501';end if;
 if p_request is null then raise exception 'warehouse_booking_request_invalid' using errcode='22023';end if;
 if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0)) then
  raise exception 'warehouse_booking_busy' using errcode='40001';end if;
 select * into booking from app_private.warehouse_bookings where client_tenant_id=p_client and order_id=p_order
  and((created_by=actor and request_id=p_request)or(released_by=actor and release_request=p_request));
 if booking.id is null then return jsonb_build_object('client_tenant_id',p_client,'order_id',p_order,'booking',null);end if;
 return jsonb_build_object('client_tenant_id',p_client,'order_id',p_order,'booking',jsonb_build_object(
  'booking_id',booking.id,'client_tenant_id',p_client,'order_id',p_order,'location_id',booking.location_id,
  'status',booking.status,'version',booking.version,'stock_reserved',booking.status='reserved','ready_for_packing',false));
end $$;
revoke all on function public.read_warehouse_booking_request(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_warehouse_booking_request(uuid,uuid,uuid) to authenticated;

create function app_private.guard_warehouse_booking_projection()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'warehouse_booking_history_immutable' using errcode='23514';end if;
 if (to_jsonb(new)-array['status','version','released_by','release_request']) is distinct from (to_jsonb(old)-array['status','version','released_by','release_request'])
  or old.status<>'reserved' or new.status<>'released' or old.version<>1 or new.version<>2
  or new.released_by is null or new.release_request is null then
   raise exception 'warehouse_booking_projection_invalid' using errcode='23514';end if;
 return new;
end $$;
revoke all on function app_private.guard_warehouse_booking_projection() from public,anon,authenticated,service_role;
create trigger guard_warehouse_booking_projection before update or delete on app_private.warehouse_bookings
 for each row execute function app_private.guard_warehouse_booking_projection();

create function app_private.guard_warehouse_booking_reservation()
returns trigger language plpgsql security definer set search_path='' as $$
declare line app_private.warehouse_booking_lines;booking app_private.warehouse_bookings;
begin
 if tg_op='INSERT' then
  select * into booking from app_private.warehouse_bookings where order_id=new.order_id;
  if booking.id is null then return new;end if;
  if booking.status<>'reserved' or new.status<>'allocated' or new.tenant_id<>booking.client_tenant_id
   or exists(select 1 from app_private.warehouse_booking_events where booking_id=booking.id)
   or not exists(select 1 from jsonb_array_elements(booking.review->'allocations') allocation
      where (allocation->>'order_item_id')::uuid=new.order_item_id and (allocation->'stock'->>'batch_id')::uuid=new.batch_id
       and (allocation->>'quantity')::integer=new.quantity) then
    raise exception 'warehouse_booking_reservation_binding_invalid' using errcode='23514';end if;
  return new;
 end if;
 select * into line from app_private.warehouse_booking_lines where reservation_id=old.id;
 if line.booking_id is null then return case when tg_op='DELETE' then old else new end;end if;
 if tg_op='DELETE' then raise exception 'warehouse_booking_history_immutable' using errcode='23514';end if;
 select * into booking from app_private.warehouse_bookings where id=line.booking_id;
 if (to_jsonb(new)-array['status','updated_at']) is distinct from (to_jsonb(old)-array['status','updated_at'])
  or not(new.status=old.status or(booking.status='released' and old.status='allocated' and new.status='released')) then
   raise exception 'warehouse_booking_reservation_binding_invalid' using errcode='23514';end if;
 return new;
end $$;
revoke all on function app_private.guard_warehouse_booking_reservation() from public,anon,authenticated,service_role;
create trigger guard_warehouse_booking_reservation before insert or update or delete on public.order_inventory_reservations
 for each row execute function app_private.guard_warehouse_booking_reservation();

create function app_private.guard_warehouse_booking_order_item()
returns trigger language plpgsql security definer set search_path='' as $$
declare line app_private.warehouse_booking_lines;
begin
 if tg_op='INSERT' then
  if exists(select 1 from app_private.warehouse_bookings where order_id=new.order_id) then
   raise exception 'warehouse_booking_order_item_binding_invalid' using errcode='23514';end if;
  return new;
 end if;
 select * into line from app_private.warehouse_booking_lines where order_item_id=old.id;
 if line.booking_id is null then return case when tg_op='DELETE' then old else new end;end if;
 if tg_op='DELETE' then raise exception 'warehouse_booking_history_immutable' using errcode='23514';end if;
 if (to_jsonb(new)-array['batch_id','updated_at']) is distinct from (to_jsonb(old)-array['batch_id','updated_at'])
  or(new.batch_id is distinct from old.batch_id and not(old.batch_id is null and new.batch_id=line.batch_id
    and not exists(select 1 from app_private.warehouse_booking_events where booking_id=line.booking_id))) then
   raise exception 'warehouse_booking_order_item_binding_invalid' using errcode='23514';end if;
 return new;
end $$;
revoke all on function app_private.guard_warehouse_booking_order_item() from public,anon,authenticated,service_role;
create trigger guard_warehouse_booking_order_item before insert or update or delete on public.order_items
 for each row execute function app_private.guard_warehouse_booking_order_item();

-- Deliberate scoped gate: this local increment holds stock but cannot be passed
-- into the old packing/shipping path as if that integration were finished.
create function app_private.guard_warehouse_booking_fulfillment()
returns trigger language plpgsql security definer set search_path='' as $$
declare target uuid;booking app_private.warehouse_bookings;
begin
 target:=case when tg_table_name='fulfillment_linked_orders' then (to_jsonb(new)->>'retail_order_id')::uuid
   when tg_table_name='shipments' then (to_jsonb(new)->>'order_id')::uuid else (to_jsonb(new)->>'id')::uuid end;
 select * into booking from app_private.warehouse_bookings where order_id=target;
 if booking.id is null then return new;end if;
 if tg_table_name='orders' then
  if row(new.tenant_id,new.currency,new.subtotal_cents,new.discount_cents,new.tax_cents,new.total_cents,
    new.taxable_amount_cents,new.sales_tax_rate_millionths,new.shipping_address)
    is distinct from row(old.tenant_id,old.currency,old.subtotal_cents,old.discount_cents,old.tax_cents,old.total_cents,
    old.taxable_amount_cents,old.sales_tax_rate_millionths,old.shipping_address) then
   raise exception 'warehouse_booking_order_binding_invalid' using errcode='23514';end if;
  if booking.status='released' and new.status<>'cancelled' then
   raise exception 'warehouse_booking_released_order_closed' using errcode='23514';end if;
 end if;
 if tg_table_name<>'orders' or new.status in('shipped','delivered','fulfilled','completed') then
  raise exception 'warehouse_booking_packing_integration_required' using errcode='23514';end if;
 if new.status='cancelled' and booking.status='reserved' then
  raise exception 'warehouse_booking_cancellation_required' using errcode='23514';end if;
 return new;
end $$;
revoke all on function app_private.guard_warehouse_booking_fulfillment() from public,anon,authenticated,service_role;
create trigger guard_warehouse_booking_order_status before update on public.orders for each row execute function app_private.guard_warehouse_booking_fulfillment();
create trigger guard_warehouse_booking_link before insert or update on public.fulfillment_linked_orders for each row execute function app_private.guard_warehouse_booking_fulfillment();
create trigger guard_warehouse_booking_shipment before insert or update on public.shipments for each row execute function app_private.guard_warehouse_booking_fulfillment();

create function app_private.verify_warehouse_booking()
returns trigger language plpgsql security definer set search_path='' as $$
declare booking app_private.warehouse_bookings;stock record;expected_count integer;
begin
 select * into booking from app_private.warehouse_bookings where id=new.id;
 if jsonb_typeof(booking.review->'allocations') is distinct from 'array' then
  raise exception 'warehouse_booking_commit_proof_invalid' using errcode='23514';end if;
 expected_count:=jsonb_array_length(booking.review->'allocations');
 if expected_count not between 1 and 100
  or booking.review->>'client_tenant_id' is distinct from booking.client_tenant_id::text
  or booking.review->>'order_id' is distinct from booking.order_id::text
  or booking.review->>'location_id' is distinct from booking.location_id::text
  or booking.review->>'provider_id' is distinct from booking.provider_id::text
  or booking.review->'reserved' is distinct from 'false'::jsonb
  or expected_count<>(select count(*) from public.order_items where order_id=booking.order_id)
  or expected_count<>(select count(*) from app_private.warehouse_booking_lines where booking_id=booking.id)
  or expected_count<>(select count(*) from public.order_inventory_reservations where order_id=booking.order_id)
  or booking.version<>(select count(*) from app_private.warehouse_booking_events where booking_id=booking.id)
  or not exists(select 1 from app_private.warehouse_booking_events where booking_id=booking.id and version=1 and event_type='reserved'
    and actor_user_id=booking.created_by and request_id=booking.request_id)
  or(booking.status='released' and not exists(select 1 from app_private.warehouse_booking_events where booking_id=booking.id and version=2 and event_type='released'
    and actor_user_id=booking.released_by and request_id=booking.release_request))
  or exists(select 1 from app_private.warehouse_booking_lines line
    join public.order_inventory_reservations reservation on reservation.id=line.reservation_id
    join public.order_items item on item.id=line.order_item_id
    where line.booking_id=booking.id and (reservation.tenant_id<>booking.client_tenant_id or reservation.order_id<>booking.order_id
     or reservation.order_item_id<>item.id or reservation.batch_id<>line.batch_id or reservation.quantity<>line.quantity
     or reservation.status<>case when booking.status='reserved' then 'allocated' else 'released' end
     or item.tenant_id<>booking.client_tenant_id or item.order_id<>booking.order_id
     or item.batch_id is distinct from line.batch_id or item.quantity<>line.quantity
     or not exists(select 1 from public.batches batch where batch.id=line.batch_id and batch.tenant_id=booking.client_tenant_id and batch.variant_id=item.variant_id)
     or not exists(select 1 from jsonb_array_elements(booking.review->'allocations') reviewed
       where (reviewed->>'order_item_id')::uuid=item.id and (reviewed->>'variant_id')::uuid=item.variant_id
        and (reviewed->>'quantity')::integer=line.quantity and (reviewed->'stock'->>'batch_id')::uuid=line.batch_id))) then
   raise exception 'warehouse_booking_commit_proof_invalid' using errcode='23514';end if;
 for stock in select batch_id,sum(quantity)::integer quantity from app_private.warehouse_booking_lines where booking_id=booking.id group by batch_id loop
  if not exists(select 1 from public.fulfillment_stock_ledger where source_type='warehouse_booking' and source_id=booking.id
    and event_type='warehouse_order_reserve' and batch_id=stock.batch_id and quantity_delta=-stock.quantity)
   or(booking.status='released' and not exists(select 1 from public.fulfillment_stock_ledger where source_type='warehouse_booking' and source_id=booking.id
    and event_type='warehouse_order_release' and batch_id=stock.batch_id and quantity_delta=stock.quantity))
   or not exists(select 1 from public.fulfillment_stock_balances balance where stock_owner_tenant_id=booking.client_tenant_id
    and custodian_provider_id=booking.provider_id and location_id=booking.location_id and batch_id=stock.batch_id
    and quantity_on_hand=(select sum(quantity_delta) from public.fulfillment_stock_ledger ledger where ledger.stock_owner_tenant_id=booking.client_tenant_id
     and ledger.custodian_provider_id=booking.provider_id and ledger.location_id=booking.location_id and ledger.batch_id=stock.batch_id)) then
    raise exception 'warehouse_booking_commit_proof_invalid' using errcode='23514';end if;
 end loop;
 return null;
end $$;
revoke all on function app_private.verify_warehouse_booking() from public,anon,authenticated,service_role;
create constraint trigger verify_warehouse_booking after insert or update on app_private.warehouse_bookings
 deferrable initially deferred for each row execute function app_private.verify_warehouse_booking();

create function app_private.guard_released_warehouse_booking_payment()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 -- The payment FK holds the order through commit. Cancellation takes its
 -- conflicting order lock, so either payment is observed first or this check
 -- sees the completed cancellation. No late payment silently reopens stock.
 if exists(select 1 from app_private.warehouse_bookings where order_id=new.order_id and status='released') then
  raise exception 'warehouse_booking_payment_reconciliation_required' using errcode='23514';end if;
 return null;
end $$;
revoke all on function app_private.guard_released_warehouse_booking_payment() from public,anon,authenticated,service_role;
create constraint trigger guard_released_warehouse_booking_payment after insert or update on public.payment_transactions
 deferrable initially deferred for each row execute function app_private.guard_released_warehouse_booking_payment();
commit;
