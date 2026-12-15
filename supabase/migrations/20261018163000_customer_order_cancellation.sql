-- LOCAL ONLY. Exact hosted migration/backup/restore/ACL approval is separate.
-- Historical unpaid cancellation evidence, not a refund or current stock quote.
begin;
create table app_private.customer_order_cancellations (
 order_id uuid primary key references public.bulk_buyer_orders(order_id),
 tenant_id uuid not null references public.tenants(id),account_id uuid not null references public.bulk_buyer_accounts(id),
 actor_user_id uuid not null references auth.users(id),request_id uuid not null,
 submission_request_id uuid not null,order_number text not null,portal text not null,
 linked_order_id uuid not null references public.fulfillment_linked_orders(id),
 cancellation_event_id uuid not null unique references public.fulfillment_linked_order_events(id),
 audit_id uuid not null unique references public.bulk_buyer_audit(id),created_at timestamptz not null,
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 released_lines jsonb not null check(jsonb_typeof(released_lines)='array' and jsonb_array_length(released_lines) between 1 and 50),
 unique(order_id,request_id)
);
alter table app_private.customer_order_cancellations enable row level security;
revoke all on app_private.customer_order_cancellations from public,anon,authenticated,service_role;
create trigger protect_customer_order_cancellations before update or delete on app_private.customer_order_cancellations
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.protect_customer_cancellation_sources()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='bulk_buyer_audit' then
  if exists(select 1 from app_private.customer_order_cancellations where audit_id=old.id) then raise exception 'fulfillment_immutable_record' using errcode='42501';end if;
 else
  if exists(select 1 from app_private.customer_order_cancellations where order_id=old.order_id) then raise exception 'fulfillment_immutable_record' using errcode='42501';end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
revoke all on function app_private.protect_customer_cancellation_sources() from public,anon,authenticated,service_role;
create trigger protect_customer_cancellation_audit before update or delete on public.bulk_buyer_audit
 for each row execute function app_private.protect_customer_cancellation_sources();
create trigger protect_customer_cancellation_request before update or delete on public.bulk_buyer_orders
 for each row execute function app_private.protect_customer_cancellation_sources();

-- The old RPC keeps its normal order/link lock order. Recheck actual access
-- AFTER those potentially blocking locks, including on an idempotent replay.
-- NOWAIT account/member/business/portal locks avoid a reverse-lock deadlock.
create function app_private.guard_customer_cancellation_access(p_account uuid,p_tenant uuid,p_actor uuid)
returns void language plpgsql security definer set search_path='' as $$
declare account public.bulk_buyer_accounts;
begin
 if app_private.require_customer_portal_actor() is distinct from p_actor then raise exception 'customer_cancellation_denied' using errcode='42501';end if;
 select * into account from public.bulk_buyer_accounts where id=p_account and tenant_id=p_tenant;
 perform app_private.require_buyer_account_access(account);
end $$;
revoke all on function app_private.guard_customer_cancellation_access(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function app_private.customer_cancellation_snapshot(p_order uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('order_status_at_cancellation',o.status,'payment_status_at_cancellation',o.payment_status,
  'linked_status_at_cancellation',l.status,'hold_code_at_cancellation',l.hold_code,'currency',o.currency,'total_cents',o.total_cents,
  'source_location_id',l.stock_source_location_id,'provider_id',l.provider_id,'workflow',l.workflow,
  'payment_transaction_count',(select count(*) from public.payment_transactions where order_id=o.id),
  'shipment_count',(select count(*) from public.shipments where order_id=o.id))
 from public.orders o join public.fulfillment_linked_orders l on l.retail_order_id=o.id where o.id=p_order
$$;
revoke all on function app_private.customer_cancellation_snapshot(uuid) from public,anon,authenticated,service_role;

create function app_private.customer_cancellation_released_lines(p_order uuid,p_request uuid,p_actor uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('reservation_id',r.id,'order_item_id',r.order_item_id,
  'variant_id',line->>'variant_id','batch_id',r.batch_id,'quantity',r.quantity,'product_name',line->>'product_name',
  'variant_name',line->>'variant_name','sku',line->'sku','release_ledger_id',ledger.id) order by r.batch_id,r.id),'[]'::jsonb)
 from public.bulk_buyer_orders b join public.fulfillment_linked_orders link on link.retail_order_id=b.order_id,
 jsonb_array_elements(b.request_payload->'lines') line,
 public.order_inventory_reservations r join public.order_items item on item.id=r.order_item_id
 join public.fulfillment_stock_ledger ledger on ledger.batch_id=r.batch_id
 where b.order_id=p_order and r.order_id=p_order and r.tenant_id=b.tenant_id and r.status='released'
  and r.batch_id=(line->>'batch_id')::uuid and r.quantity=(line->>'quantity')::integer
  and item.order_id=p_order and item.tenant_id=b.tenant_id and item.variant_id=(line->>'variant_id')::uuid
  and item.batch_id=r.batch_id and item.quantity=r.quantity
  and ledger.stock_owner_tenant_id=b.tenant_id and ledger.custodian_provider_id is not distinct from link.provider_id
  and ledger.location_id=link.stock_source_location_id and ledger.quantity_delta=r.quantity
  and ledger.event_type='bulk_order_release' and ledger.source_type='bulk_buyer_order' and ledger.source_id=p_order
  and ledger.request_id=p_request and ledger.actor_user_id=p_actor
$$;
revoke all on function app_private.customer_cancellation_released_lines(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function app_private.check_customer_cancellation_binding()
returns trigger language plpgsql security definer set search_path='' as $$
declare buyer public.bulk_buyer_orders;link public.fulfillment_linked_orders;event public.fulfillment_linked_order_events;
 snapshot jsonb;lines jsonb;
begin
 select * into buyer from public.bulk_buyer_orders where order_id=new.order_id;
 select * into link from public.fulfillment_linked_orders where id=new.linked_order_id and retail_order_id=new.order_id;
 select * into event from public.fulfillment_linked_order_events where id=new.cancellation_event_id;
 snapshot:=app_private.customer_cancellation_snapshot(new.order_id);
 lines:=app_private.customer_cancellation_released_lines(new.order_id,new.request_id,new.actor_user_id);
 if buyer.order_id is null or buyer.tenant_id<>new.tenant_id or buyer.account_id<>new.account_id or buyer.requested_by<>new.actor_user_id or
  buyer.request_id<>new.submission_request_id or buyer.request_payload->>'portal' is distinct from new.portal or
  not exists(select 1 from public.orders o where o.id=new.order_id and o.order_number=new.order_number and o.tenant_id=new.tenant_id and o.deleted_at is null) or
  link.id is null or link.client_tenant_id<>new.tenant_id or
  event.linked_order_id is distinct from new.linked_order_id or event.actor_user_id is distinct from new.actor_user_id or
  event.request_id is distinct from new.request_id or event.event_type is distinct from 'cancelled' or
  event.from_status is distinct from 'review_required' or event.to_status is distinct from 'cancelled' or
  event.to_version is distinct from event.from_version+1 or
  not exists(select 1 from public.bulk_buyer_audit a where a.id=new.audit_id and a.tenant_id=new.tenant_id and a.actor_id=new.actor_user_id
    and a.action='order_cancelled' and a.subject_id=new.order_id and a.created_at=new.created_at) or
  new.snapshot is distinct from snapshot or snapshot->>'order_status_at_cancellation' is distinct from 'cancelled' or
  snapshot->>'payment_status_at_cancellation' is distinct from 'pending' or snapshot->>'linked_status_at_cancellation' is distinct from 'cancelled' or
  snapshot->'hold_code_at_cancellation' is distinct from 'null'::jsonb or snapshot->>'currency' is distinct from 'USD' or
  snapshot->>'payment_transaction_count' is distinct from '0' or snapshot->>'shipment_count' is distinct from '0' or
  new.released_lines is distinct from lines or jsonb_array_length(lines) is distinct from jsonb_array_length(buyer.request_payload->'lines') or
  jsonb_array_length(lines) is distinct from (select count(*)::integer from public.order_inventory_reservations where order_id=new.order_id) or
  exists(select 1 from public.order_inventory_reservations where order_id=new.order_id and status<>'released') or
  jsonb_array_length(lines) is distinct from (select count(*)::integer from public.fulfillment_stock_ledger where source_type='bulk_buyer_order'
   and source_id=new.order_id and event_type='bulk_order_release' and request_id=new.request_id) then
  raise exception 'customer_cancellation_binding_required' using errcode='23514';end if;
 return null;
end $$;
revoke all on function app_private.check_customer_cancellation_binding() from public,anon,authenticated,service_role;
create constraint trigger customer_cancellation_binding after insert on app_private.customer_order_cancellations
 deferrable initially deferred for each row execute function app_private.check_customer_cancellation_binding();

create function app_private.record_customer_order_cancellation(p_order uuid,p_actor uuid,p_request uuid)
returns void language plpgsql security definer set search_path='' as $$
declare buyer public.bulk_buyer_orders;sale public.orders;link public.fulfillment_linked_orders;
 audit public.bulk_buyer_audit;event public.fulfillment_linked_order_events;audits integer;
begin
 select * into buyer from public.bulk_buyer_orders where order_id=p_order;
 perform app_private.guard_customer_cancellation_access(buyer.account_id,buyer.tenant_id,p_actor);
 select * into sale from public.orders where id=p_order;
 select * into link from public.fulfillment_linked_orders where retail_order_id=p_order;
 select count(*) into audits from public.bulk_buyer_audit where subject_id=p_order and tenant_id=buyer.tenant_id and actor_id=p_actor and action='order_cancelled';
 select * into audit from public.bulk_buyer_audit where subject_id=p_order and tenant_id=buyer.tenant_id and actor_id=p_actor and action='order_cancelled';
 select * into event from public.fulfillment_linked_order_events where linked_order_id=link.id and request_id=p_request and event_type='cancelled';
 if buyer.requested_by is distinct from p_actor or audits<>1 or event.id is null then raise exception 'customer_cancellation_binding_required' using errcode='23514';end if;
 insert into app_private.customer_order_cancellations(order_id,tenant_id,account_id,actor_user_id,request_id,submission_request_id,order_number,portal,
  linked_order_id,cancellation_event_id,audit_id,created_at,snapshot,released_lines)
 values(p_order,buyer.tenant_id,buyer.account_id,p_actor,p_request,buyer.request_id,sale.order_number,buyer.request_payload->>'portal',
  link.id,event.id,audit.id,audit.created_at,app_private.customer_cancellation_snapshot(p_order),
  app_private.customer_cancellation_released_lines(p_order,p_request,p_actor));
end $$;
revoke all on function app_private.record_customer_order_cancellation(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function public.read_customer_order_cancellation(p_account uuid,p_order uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();account public.bulk_buyer_accounts;buyer public.bulk_buyer_orders;document jsonb;
begin
 if p_account is null or p_order is null then raise exception 'customer_cancellation_input_invalid' using errcode='22023';end if;
 select * into account from public.bulk_buyer_accounts where id=p_account;
 perform app_private.require_buyer_account_access(account);
 select * into buyer from public.bulk_buyer_orders where order_id=p_order and account_id=p_account and tenant_id=account.tenant_id and requested_by=actor;
 if buyer.order_id is null then raise exception 'customer_cancellation_denied' using errcode='42501';end if;
 perform 1 from public.orders where id=p_order for update nowait;
 perform 1 from public.fulfillment_linked_orders where retail_order_id=p_order for update nowait;
 select to_jsonb(c) into document from app_private.customer_order_cancellations c where c.order_id=p_order and c.account_id=p_account and c.actor_user_id=actor;
 perform app_private.require_buyer_account_access(account);
 -- Missing is not proof of failure, especially for a pre-migration cancellation.
 -- No history is manufactured from a mutable 'cancelled' order status.
 return jsonb_build_object('account_id',p_account,'order_id',p_order,'actor_user_id',actor,'read_only',true,'cancellation',document,
  'observed_at',to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'));
exception when lock_not_available then raise exception 'customer_cancellation_busy' using errcode='40001';
end $$;
revoke all on function public.read_customer_order_cancellation(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_customer_order_cancellation(uuid,uuid) to authenticated;

do $cancellation_adapter$
declare definition text;guard text:=$guard$  if customer_order.status = 'cancelled' and link.status = 'cancelled' then return jsonb_build_object('status','cancelled'); end if;$guard$;
 capture text:=$capture$  insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id) values(customer_order.tenant_id,actor,'order_cancelled',p_order);$capture$;
 hold_check text:=$hold$link.hold_code <> 'payment_review'$hold$;
begin
 definition:=pg_get_functiondef('public.cancel_bulk_buyer_order(uuid,uuid)'::regprocedure);
 if (length(definition)-length(replace(definition,guard,'')))/length(guard)<>1 or
  (length(definition)-length(replace(definition,capture,'')))/length(capture)<>1 or
  (length(definition)-length(replace(definition,hold_check,'')))/length(hold_check)<>1 then raise exception 'customer_cancellation_source_changed';end if;
 definition:=replace(definition,guard,'  perform app_private.guard_customer_cancellation_access(buyer_order.account_id,buyer_order.tenant_id,actor);'||chr(10)||guard);
 -- A NULL hold is not payment review. SQL '<>' would produce NULL and let
 -- the old IF fall through for an otherwise awaiting/pending order.
 definition:=replace(definition,hold_check,'link.hold_code is distinct from ''payment_review''');
 execute replace(definition,capture,capture||chr(10)||'  perform app_private.record_customer_order_cancellation(p_order,actor,p_request);');
end $cancellation_adapter$;
commit;
