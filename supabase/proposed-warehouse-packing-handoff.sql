-- LOCAL ONLY. Depends on the reviewed booking core and the real packing gateway.
-- Connects reserved packages to existing registered packing scans. Dispatch stays gated.
begin;
do $$begin
 if to_regprocedure('public.read_fulfillment_packing_verification(uuid,uuid,uuid,uuid)') is null
  or to_regclass('app_private.fulfillment_packing_intents') is null
  or to_regclass('app_private.fulfillment_packing_legacy_replays') is null then
  raise exception 'warehouse_packing_gateway_prerequisite_missing';end if;
end $$;
create table app_private.warehouse_packing_handoffs(
 booking_id uuid primary key references app_private.warehouse_bookings(id) on delete restrict,
 linked_order_id uuid not null unique references public.fulfillment_linked_orders(id) on delete restrict deferrable initially deferred,
 relationship_id uuid not null references public.fulfillment_client_relationships(id) on delete restrict,
 payment_proof_id uuid not null references public.payment_transaction_reconciliation_proofs(id) on delete restrict,
 actor_user_id uuid not null references auth.users(id) on delete restrict,request_id uuid not null,
 created_at timestamptz not null default clock_timestamp(),unique(actor_user_id,request_id)
);
alter table app_private.warehouse_packing_handoffs enable row level security;
revoke all on app_private.warehouse_packing_handoffs from public,anon,authenticated,service_role;
create trigger freeze_warehouse_packing_handoffs before update or delete on app_private.warehouse_packing_handoffs
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.warehouse_booking_payment_proof(p_client uuid,p_order uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare sale public.orders;proof uuid;
begin
 -- The order lock also fences new payment/hold FK inserts while a scan is saved.
 select * into sale from public.orders where id=p_order and tenant_id=p_client and deleted_at is null for update nowait;
 perform 1 from public.payment_transactions where order_id=p_order order by id for share nowait;
 perform 1 from public.payment_providers where id in(select provider_id from public.payment_transactions where order_id=p_order) order by id for share nowait;
 if sale.id is null or sale.total_cents<=0 or sale.payment_status<>'paid' or sale.status not in('paid','processing') or sale.compliance_hold
  or exists(select 1 from public.order_payment_review_holds where order_id=p_order and status='open')
  or (select count(*) from public.payment_transactions where order_id=p_order and status not in('failed','voided'))<>1 then
  raise exception 'warehouse_packing_verified_payment_required' using errcode='23514';end if;
 select evidence.id into proof from public.payment_transactions tx
  join public.payment_providers provider on provider.id=tx.provider_id and provider.tenant_id=p_client
  join public.payment_transaction_reconciliation_proofs evidence on evidence.payment_transaction_id=tx.id and evidence.tenant_id=p_client
   and evidence.order_id=p_order and evidence.payment_provider_id=provider.id
  where tx.order_id=p_order and tx.tenant_id=p_client and tx.status='paid' and tx.refunded_amount_cents=0 and tx.stripe_dispute_status is null
   and tx.amount_cents=sale.total_cents and tx.currency=sale.currency and tx.provider_type=provider.provider_type
   and evidence.transaction_status='paid' and evidence.amount_cents=tx.amount_cents and evidence.currency=tx.currency
   and evidence.provider_external_id=tx.external_id and evidence.provider_type=provider.provider_type
   and provider.provider_type in('stripe_connect','stripe_direct') and provider.environment='live' and provider.status='active' and provider.deleted_at is null
   and provider.onboarding_status='connected' and provider.health_status='healthy'
  order by evidence.reconciled_at,evidence.id limit 1;
 if proof is null then raise exception 'warehouse_packing_verified_payment_required' using errcode='23514';end if;
 return proof;
end $$;
revoke all on function app_private.warehouse_booking_payment_proof(uuid,uuid) from public,anon,authenticated,service_role;

create function app_private.warehouse_booking_source_matches(p_order uuid,p_location uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from app_private.warehouse_bookings booking
  where booking.order_id=p_order and booking.location_id=p_location and booking.status='reserved' and booking.version=1
   and (select count(*) from public.order_items where order_id=p_order)=(select count(*) from app_private.warehouse_booking_lines where booking_id=booking.id)
   and exists(select 1 from app_private.warehouse_booking_lines where booking_id=booking.id)
   and not exists(select 1 from app_private.warehouse_booking_lines line
    left join public.order_items item on item.id=line.order_item_id
    left join public.order_inventory_reservations reservation on reservation.id=line.reservation_id
    left join public.batches batch on batch.id=line.batch_id
    where line.booking_id=booking.id and(item.id is null or reservation.id is null or batch.id is null
     or item.tenant_id<>booking.client_tenant_id or item.order_id<>p_order or item.batch_id is distinct from batch.id or item.quantity<>line.quantity
     or reservation.tenant_id<>booking.client_tenant_id or reservation.order_id<>p_order or reservation.order_item_id<>item.id
     or reservation.batch_id<>batch.id or reservation.quantity<>line.quantity or reservation.status<>'allocated'
     or batch.tenant_id<>booking.client_tenant_id or batch.product_id is distinct from item.product_id or batch.variant_id is distinct from item.variant_id))
   and (select count(*) from public.order_inventory_reservations where order_id=p_order)=(select count(*) from app_private.warehouse_booking_lines where booking_id=booking.id)
   and not exists(select 1 from app_private.warehouse_booking_lines line where line.booking_id=booking.id and
    (not exists(select 1 from public.fulfillment_stock_balances balance where balance.stock_owner_tenant_id=booking.client_tenant_id
      and balance.custodian_provider_id=booking.provider_id and balance.location_id=p_location and balance.batch_id=line.batch_id)
     or (select coalesce(sum(quantity_delta),0) from public.fulfillment_stock_ledger ledger where ledger.source_type='warehouse_booking'
       and ledger.source_id=booking.id and ledger.stock_owner_tenant_id=booking.client_tenant_id and ledger.custodian_provider_id=booking.provider_id
       and ledger.location_id=p_location and ledger.batch_id=line.batch_id)
       <>-(select sum(quantity) from app_private.warehouse_booking_lines where booking_id=booking.id and batch_id=line.batch_id))))
$$;
revoke all on function app_private.warehouse_booking_source_matches(uuid,uuid) from public,anon,authenticated,service_role;
alter function app_private.fulfillment_source_matches_order(uuid,uuid) rename to warehouse_booking_legacy_source_matches_order;
create function app_private.fulfillment_source_matches_order(p_order uuid,p_location uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select case when exists(select 1 from app_private.warehouse_bookings where order_id=p_order)
  then app_private.warehouse_booking_source_matches(p_order,p_location)
  else app_private.warehouse_booking_legacy_source_matches_order(p_order,p_location) end
$$;
revoke all on function app_private.fulfillment_source_matches_order(uuid,uuid) from public,anon,authenticated,service_role;

create function app_private.warehouse_booking_link_bound(p_link public.fulfillment_linked_orders)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from app_private.warehouse_packing_handoffs handoff join app_private.warehouse_bookings booking on booking.id=handoff.booking_id
  where booking.order_id=p_link.retail_order_id and booking.client_tenant_id=p_link.client_tenant_id and booking.provider_id=p_link.provider_id
   and booking.location_id=p_link.stock_source_location_id and booking.status='reserved' and booking.version=1
   and handoff.linked_order_id=p_link.id and handoff.relationship_id=p_link.relationship_id and p_link.created_by=handoff.actor_user_id
   and p_link.workflow='client_warehouse' and p_link.fulfillment_method='shipment' and p_link.wholesale_order_id is null
   and p_link.fulfillment_operation_id is null and p_link.split_group_id is null)
$$;
revoke all on function app_private.warehouse_booking_link_bound(public.fulfillment_linked_orders) from public,anon,authenticated,service_role;
create function app_private.lock_warehouse_packing_source(p_owner uuid,p_provider uuid,p_location uuid)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_warehouse_booking_actor();
begin
 -- Lock actual authority records; a permission check alone can race revocation.
 perform 1 from auth.users where id=actor and deleted_at is null and (banned_until is null or banned_until<=now()) for share nowait;
 if not found then raise exception 'warehouse_packing_access_denied' using errcode='42501';end if;
 perform 1 from public.tenants where id in(p_owner,(select operator_tenant_id from public.fulfillment_provider_accounts where id=p_provider)) order by id for share nowait;
 perform 1 from public.fulfillment_client_entitlements where client_tenant_id=p_owner for share nowait;
 perform 1 from public.fulfillment_client_members where client_tenant_id=p_owner and user_id=actor order by id for share nowait;
 perform 1 from public.tenant_members where tenant_id=p_owner and user_id=actor order by id for share nowait;
 perform 1 from public.bulk_warehouse_members where tenant_id=p_owner and user_id=actor for share nowait;
 perform 1 from app_private.installation_administrators where user_id=actor for share nowait;
 perform 1 from public.fulfillment_provider_accounts where id=p_provider for share nowait;
 perform 1 from public.fulfillment_provider_software_entitlements where provider_id=p_provider for share nowait;
 perform 1 from public.fulfillment_provider_services where provider_id=p_provider and service_key='fulfillment' for share nowait;
 perform 1 from public.fulfillment_provider_members where provider_id=p_provider and user_id=actor order by id for share nowait;
 perform 1 from public.fulfillment_locations where id=p_location for share nowait;
 perform 1 from public.fulfillment_location_assignments where location_id=p_location and
  (provider_membership_id in(select id from public.fulfillment_provider_members where provider_id=p_provider and user_id=actor)
   or client_membership_id in(select id from public.fulfillment_client_members where client_tenant_id=p_owner and user_id=actor)) order by id for share nowait;
 perform 1 from public.fulfillment_client_relationships where provider_id=p_provider and client_tenant_id=p_owner order by id for share nowait;
 perform 1 from public.fulfillment_client_services where relationship_id in(select id from public.fulfillment_client_relationships where provider_id=p_provider and client_tenant_id=p_owner) and service_key='fulfillment' for share nowait;
 if not exists(select 1 from public.fulfillment_provider_software_entitlements where provider_id=p_provider and status='active')
  or not exists(select 1 from public.fulfillment_provider_services where provider_id=p_provider and service_key='fulfillment' and status='enabled') then
   raise exception 'warehouse_packing_access_denied' using errcode='42501';end if;
 perform app_private.require_fulfillment_packing_source(p_owner,p_provider,p_location);
end $$;
revoke all on function app_private.lock_warehouse_packing_source(uuid,uuid,uuid) from public,anon,authenticated,service_role;
create function app_private.require_warehouse_packing_handoff(p_owner uuid,p_provider uuid,p_location uuid,p_order uuid)
returns void language plpgsql security definer set search_path='' as $$
declare saved app_private.warehouse_packing_handoffs;link public.fulfillment_linked_orders;booking app_private.warehouse_bookings;
begin
 perform app_private.require_warehouse_booking_actor();
 select * into booking from app_private.warehouse_bookings where order_id=p_order and client_tenant_id=p_owner;
 select * into saved from app_private.warehouse_packing_handoffs where booking_id=booking.id;
 select * into link from public.fulfillment_linked_orders where id=saved.linked_order_id;
 if booking.id is null or booking.provider_id is distinct from p_provider or booking.location_id<>p_location or saved.booking_id is null
  or link.id is null or app_private.warehouse_booking_link_bound(link) is distinct from true
  or app_private.warehouse_booking_source_matches(p_order,p_location) is distinct from true then
  raise exception 'warehouse_packing_source_required' using errcode='23514';end if;
 perform app_private.lock_warehouse_packing_source(p_owner,p_provider,p_location);
 if saved.payment_proof_id is distinct from app_private.warehouse_booking_payment_proof(p_owner,p_order) then
  raise exception 'warehouse_packing_verified_payment_required' using errcode='23514';end if;
end $$;
revoke all on function app_private.require_warehouse_packing_handoff(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;

-- Source-checked adapters preserve every existing product/lot/QC/scan check.
-- A drifted predecessor fails installation instead of silently omitting a gate.
do $$declare body text;needle text;replacement text;begin
 body:=pg_get_functiondef('app_private.guard_warehouse_booking_fulfillment()'::regprocedure);
 needle:='if tg_table_name<>''orders'' or new.status in(''shipped'',''delivered'',''fulfilled'',''completed'') then';
 replacement:='if (tg_table_name<>''orders'' and not(tg_table_name=''fulfillment_linked_orders'' and app_private.warehouse_booking_link_bound(jsonb_populate_record(null::public.fulfillment_linked_orders,to_jsonb(new))))) or (tg_table_name=''orders'' and new.status in(''shipped'',''delivered'',''fulfilled'',''completed'')) then';
 if length(body)-length(replace(body,needle,''))<>length(needle) then raise exception 'warehouse_packing_guard_predecessor_changed';end if;
 execute replace(body,needle,replacement);
 body:=replace(pg_get_functiondef('public.read_fulfillment_packing_snapshot(uuid,uuid,uuid,uuid)'::regprocedure),E'\r\n',E'\n');
 needle:='actor:=app_private.require_fulfillment_packing_source(p_owner,p_custodian,p_location);';
 replacement:=needle||E'\n if exists(select 1 from app_private.warehouse_bookings where order_id=p_order) then perform app_private.require_warehouse_packing_handoff(p_owner,p_custodian,p_location,p_order);end if;';
 if length(body)-length(replace(body,needle,''))<>length(needle) then raise exception 'warehouse_packing_snapshot_actor_predecessor_changed';end if;
 body:=replace(body,needle,replacement);
 needle:=E'not exists(\n   select 1 from public.bulk_buyer_orders where order_id=p_order and tenant_id=p_owner)';
 replacement:='(not exists(select 1 from public.bulk_buyer_orders where order_id=p_order and tenant_id=p_owner) and not exists(select 1 from app_private.warehouse_bookings where order_id=p_order and client_tenant_id=p_owner))';
 if length(body)-length(replace(body,needle,''))<>length(needle) then raise exception 'warehouse_packing_snapshot_order_predecessor_changed';end if;
 body:=replace(body,needle,replacement);
 needle:='source_type=''bulk_buyer_order'' and source_id=p_order';
 replacement:='((source_type=''bulk_buyer_order'' and source_id=p_order and not exists(select 1 from app_private.warehouse_bookings where order_id=p_order)) or (source_type=''warehouse_booking'' and source_id=(select id from app_private.warehouse_bookings where order_id=p_order and client_tenant_id=p_owner)))';
 if length(body)-length(replace(body,needle,''))<>length(needle) then raise exception 'warehouse_packing_snapshot_ledger_predecessor_changed';end if;
 execute replace(body,needle,replacement);
 body:=pg_get_functiondef('public.read_fulfillment_packing_order_source(uuid,uuid)'::regprocedure);
 needle:='exists(select 1 from public.bulk_buyer_orders where order_id=p_order and tenant_id=p_owner)';
 replacement:='(exists(select 1 from public.bulk_buyer_orders where order_id=p_order and tenant_id=p_owner) or exists(select 1 from app_private.warehouse_bookings where order_id=p_order and client_tenant_id=p_owner))';
 if length(body)-length(replace(body,needle,''))<>length(needle) then raise exception 'warehouse_packing_source_predecessor_changed';end if;
 execute replace(body,needle,replacement);
end $$;

create function public.prepare_warehouse_booking_packing(p_client uuid,p_order uuid,p_relationship uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_warehouse_booking_actor();booking app_private.warehouse_bookings;saved app_private.warehouse_packing_handoffs;
 proof uuid;link uuid:=gen_random_uuid();payload jsonb;replay jsonb;result jsonb;snapshot jsonb;
begin
 if p_request is null or p_relationship is null then raise exception 'warehouse_packing_input_invalid' using errcode='22023';end if;
 if not app_private.has_fulfillment_client_capability(actor,p_client,'client.orders.create') then raise exception 'warehouse_packing_access_denied' using errcode='42501';end if;
 if not pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0)) then raise exception 'warehouse_packing_busy' using errcode='40001';end if;
 select * into booking from app_private.warehouse_bookings where client_tenant_id=p_client and order_id=p_order;
 if booking.id is null then raise exception 'warehouse_packing_access_denied' using errcode='42501';end if;
 perform 1 from public.orders where id=p_order and tenant_id=p_client and deleted_at is null for update nowait;
 if not found then raise exception 'warehouse_packing_access_denied' using errcode='42501';end if;
 perform app_private.lock_warehouse_booking_scope(actor,p_client,booking.provider_id,booking.location_id);
 perform app_private.lock_warehouse_packing_source(p_client,booking.provider_id,booking.location_id);
 select * into booking from app_private.warehouse_bookings where id=booking.id for update nowait;
 if booking.status<>'reserved' or booking.version<>1 then raise exception 'warehouse_packing_source_required' using errcode='23514';end if;
 perform app_private.require_active_fulfillment_relationship(p_relationship,booking.provider_id,p_client,'fulfillment');
 perform 1 from public.fulfillment_client_relationships where id=p_relationship for share nowait;
 perform 1 from public.fulfillment_client_services where relationship_id=p_relationship and service_key='fulfillment' for share nowait;
 perform 1 from public.payment_transactions where order_id=p_order order by id for share nowait;
 perform 1 from public.payment_providers where id in(select provider_id from public.payment_transactions where order_id=p_order) order by id for share nowait;
 proof:=app_private.warehouse_booking_payment_proof(p_client,p_order);
 payload:=jsonb_build_object('client',p_client,'order',p_order,'booking',booking.id,'relationship',p_relationship);
 replay:=app_private.begin_fulfillment_access_request(actor,p_request,'prepare_warehouse_packing',payload);
 select * into saved from app_private.warehouse_packing_handoffs where booking_id=booking.id;
 if saved.booking_id is not null then
  if replay is null or saved.actor_user_id<>actor or saved.request_id<>p_request or saved.relationship_id<>p_relationship then
   raise exception 'warehouse_packing_already_prepared' using errcode='40001';end if;
  perform public.read_fulfillment_packing_verification(p_client,booking.provider_id,booking.location_id,p_order);
  return replay;
 end if;
 if replay is not null or exists(select 1 from public.fulfillment_linked_orders where retail_order_id=p_order)
  or exists(select 1 from public.shipments where order_id=p_order)
  or app_private.warehouse_booking_source_matches(p_order,booking.location_id) is distinct from true then
  raise exception 'warehouse_packing_source_required' using errcode='23514';end if;
 insert into app_private.warehouse_packing_handoffs(booking_id,linked_order_id,relationship_id,payment_proof_id,actor_user_id,request_id)
  values(booking.id,link,p_relationship,proof,actor,p_request);
 insert into public.fulfillment_linked_orders(id,client_tenant_id,provider_id,relationship_id,retail_order_id,stock_source_location_id,fulfillment_method,workflow,status,created_by)
  values(link,p_client,booking.provider_id,p_relationship,p_order,booking.location_id,'shipment','client_warehouse','active',actor);
 insert into public.fulfillment_order_obligations(linked_order_id,obligation_kind,source_order_id,amount_cents,status) values
  (link,'retail_revenue',p_order,(select total_cents from public.orders where id=p_order),'provider_observed'),(link,'fulfillment_fee',null,null,'unpriced');
 insert into public.fulfillment_linked_order_events(linked_order_id,event_type,to_status,to_version,actor_user_id,request_id,evidence)
  values(link,'linked','active',1,actor,p_request,jsonb_build_object('source','warehouse_booking','booking_id',booking.id,'payment_proof_id',proof));
 -- Actual canonical receipt, lot safety and packing checks run before commit.
 snapshot:=public.read_fulfillment_packing_verification(p_client,booking.provider_id,booking.location_id,p_order);
 result:=jsonb_build_object('client_tenant_id',p_client,'order_id',p_order,'booking_id',booking.id,'linked_order_id',link,
  'provider_id',booking.provider_id,'location_id',booking.location_id,'request_id',p_request,'packing_source_ready',true,'ready_for_dispatch',false);
 return app_private.finish_fulfillment_access_request(actor,p_request,'prepare_warehouse_packing',payload,result);
exception when lock_not_available then raise exception 'warehouse_packing_busy' using errcode='40001';
end $$;
revoke all on function public.prepare_warehouse_booking_packing(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.prepare_warehouse_booking_packing(uuid,uuid,uuid,uuid) to authenticated;

create function public.read_warehouse_booking_packing_setup(p_client uuid,p_order uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_warehouse_booking_actor();booking app_private.warehouse_bookings;relationship uuid;
 saved app_private.warehouse_packing_handoffs;order_number text;warehouse_name text;
begin
 if not app_private.has_fulfillment_client_capability(actor,p_client,'client.orders.create') then raise exception 'warehouse_packing_access_denied' using errcode='42501';end if;
 select * into booking from app_private.warehouse_bookings where client_tenant_id=p_client and order_id=p_order;
 if booking.id is null or booking.status<>'reserved' or booking.version<>1 then raise exception 'warehouse_packing_source_required' using errcode='23514';end if;
 perform app_private.require_fulfillment_packing_source(p_client,booking.provider_id,booking.location_id);
 perform app_private.lock_warehouse_packing_source(p_client,booking.provider_id,booking.location_id);
 select id into relationship from public.fulfillment_client_relationships where provider_id=booking.provider_id and client_tenant_id=p_client and status='active';
 if relationship is null then raise exception 'warehouse_packing_relationship_required' using errcode='23514';end if;
 perform app_private.require_active_fulfillment_relationship(relationship,booking.provider_id,p_client,'fulfillment');
 perform app_private.warehouse_booking_payment_proof(p_client,p_order);
 select * into saved from app_private.warehouse_packing_handoffs where booking_id=booking.id;
 if saved.booking_id is not null then perform public.read_fulfillment_packing_verification(p_client,booking.provider_id,booking.location_id,p_order);end if;
 select o.order_number into order_number from public.orders o where o.id=p_order and o.tenant_id=p_client;
 select name into warehouse_name from public.fulfillment_locations where id=booking.location_id;
 return jsonb_build_object('client_tenant_id',p_client,'order_id',p_order,'booking_id',booking.id,'provider_id',booking.provider_id,
  'location_id',booking.location_id,'relationship_id',relationship,'order_number',order_number,'warehouse_name',warehouse_name,
  'prepared',saved.booking_id is not null,'inventory_changed',false);
exception when lock_not_available then raise exception 'warehouse_packing_busy' using errcode='40001';end $$;
revoke all on function public.read_warehouse_booking_packing_setup(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_warehouse_booking_packing_setup(uuid,uuid) to authenticated;

create function app_private.verify_warehouse_packing_handoff()
returns trigger language plpgsql security definer set search_path='' as $$
declare booking app_private.warehouse_bookings;link public.fulfillment_linked_orders;
begin
 select * into booking from app_private.warehouse_bookings where id=new.booking_id;
 select * into link from public.fulfillment_linked_orders where id=new.linked_order_id;
 if link.id is null or app_private.warehouse_booking_link_bound(link) is distinct from true
  or not exists(select 1 from public.fulfillment_access_request_receipts receipt where receipt.actor_user_id=new.actor_user_id and receipt.request_id=new.request_id
   and receipt.action='prepare_warehouse_packing' and receipt.payload=jsonb_build_object('client',booking.client_tenant_id,'order',booking.order_id,'booking',booking.id,'relationship',new.relationship_id)
   and receipt.result->>'linked_order_id'=new.linked_order_id::text and receipt.result->>'booking_id'=booking.id::text
   and receipt.result->>'request_id'=new.request_id::text)
  or not exists(select 1 from public.fulfillment_linked_order_events event where event.linked_order_id=new.linked_order_id and event.actor_user_id=new.actor_user_id
   and event.request_id=new.request_id and event.event_type='linked' and event.evidence->>'booking_id'=booking.id::text and event.evidence->>'payment_proof_id'=new.payment_proof_id::text) then
  raise exception 'warehouse_packing_handoff_unbound' using errcode='23514';end if;
 return null;
end $$;
revoke all on function app_private.verify_warehouse_packing_handoff() from public,anon,authenticated,service_role;
create constraint trigger verify_warehouse_packing_handoff after insert on app_private.warehouse_packing_handoffs
 deferrable initially deferred for each row execute function app_private.verify_warehouse_packing_handoff();
commit;
