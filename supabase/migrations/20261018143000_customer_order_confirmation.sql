-- LOCAL ONLY. Separate exact hosted approval, backup/restore and ACL review.
-- Capture new order submissions atomically. No backfill or payment release.
begin;
create table app_private.customer_order_confirmations (
 order_id uuid primary key references public.bulk_buyer_orders(order_id),
 tenant_id uuid not null references public.tenants(id),
 account_id uuid not null references public.bulk_buyer_accounts(id),
 actor_user_id uuid not null references auth.users(id),request_id uuid not null,
 audit_id uuid not null unique references public.bulk_buyer_audit(id),
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),created_at timestamptz not null,
 unique(account_id,request_id)
);
alter table app_private.customer_order_confirmations enable row level security;
revoke all on app_private.customer_order_confirmations from public,anon,authenticated,service_role;
create trigger protect_customer_order_confirmations before update or delete on app_private.customer_order_confirmations
 for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.protect_customer_order_confirmation_sources()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='bulk_buyer_orders' then
  if exists(select 1 from app_private.customer_order_confirmations where order_id=old.order_id) then
   raise exception 'fulfillment_immutable_record' using errcode='42501';end if;
 else
  if exists(select 1 from app_private.customer_order_confirmations where audit_id=old.id) then
   raise exception 'fulfillment_immutable_record' using errcode='42501';end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
revoke all on function app_private.protect_customer_order_confirmation_sources() from public,anon,authenticated,service_role;
create trigger protect_customer_order_request before update or delete on public.bulk_buyer_orders
 for each row execute function app_private.protect_customer_order_confirmation_sources();
create trigger protect_customer_order_audit before update or delete on public.bulk_buyer_audit
 for each row execute function app_private.protect_customer_order_confirmation_sources();

create function app_private.record_customer_order_confirmation(p_order uuid,p_actor uuid,p_request uuid)
returns void language plpgsql security definer set search_path='' as $$
declare buyer public.bulk_buyer_orders; sale public.orders; link public.fulfillment_linked_orders;
 audit public.bulk_buyer_audit; account public.bulk_buyer_accounts; audits integer; snapshot jsonb;
begin
 if app_private.require_customer_portal_actor() is distinct from p_actor then
  raise exception 'bulk_buyer_confirmation_denied' using errcode='42501';end if;
 select * into buyer from public.bulk_buyer_orders where order_id=p_order;
 select * into sale from public.orders where id=p_order and tenant_id=buyer.tenant_id;
 select * into account from public.bulk_buyer_accounts where id=buyer.account_id and tenant_id=buyer.tenant_id;
 perform app_private.require_buyer_account_access(account);
 select * into link from public.fulfillment_linked_orders where retail_order_id=p_order and client_tenant_id=buyer.tenant_id;
 select count(*) into audits from public.bulk_buyer_audit where subject_id=p_order and tenant_id=buyer.tenant_id and actor_id=p_actor and action='order_submitted';
 select * into audit from public.bulk_buyer_audit where subject_id=p_order and tenant_id=buyer.tenant_id and actor_id=p_actor and action='order_submitted';
 if buyer.order_id is null or buyer.requested_by is distinct from p_actor or buyer.request_id is distinct from p_request or sale.id is null or
  sale.currency<>'USD' or sale.status<>'awaiting_payment' or sale.payment_status<>'pending' or
  sale.total_cents is distinct from (buyer.request_payload->>'expected_total')::integer or
  sale.total_cents<>sale.subtotal_cents+sale.shipping_cents+sale.tax_cents or
  link.id is null or link.status<>'review_required' or link.hold_code is distinct from 'payment_review' or
  link.created_by is distinct from p_actor or audits<>1 then
  raise exception 'bulk_buyer_confirmation_invalid' using errcode='23514';end if;
 snapshot:=jsonb_build_object('order_id',sale.id,'order_number',sale.order_number,'currency',sale.currency,
  'subtotal_cents',sale.subtotal_cents,'shipping_cents',sale.shipping_cents,'tax_cents',sale.tax_cents,'total_cents',sale.total_cents,
  'order_status_at_submission',sale.status,'payment_status_at_submission',sale.payment_status,
  'linked_order_id',link.id,'source_location_id',link.stock_source_location_id,'provider_id',link.provider_id,
  'workflow',link.workflow,'hold_code_at_submission',link.hold_code);
 insert into app_private.customer_order_confirmations(order_id,tenant_id,account_id,actor_user_id,request_id,audit_id,payload,snapshot,created_at)
 values(p_order,buyer.tenant_id,buyer.account_id,p_actor,p_request,audit.id,buyer.request_payload,snapshot,audit.created_at);
end $$;
revoke all on function app_private.record_customer_order_confirmation(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function app_private.check_customer_order_confirmation_binding()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.bulk_buyer_orders b where b.order_id=new.order_id and b.tenant_id=new.tenant_id
   and b.account_id=new.account_id and b.requested_by=new.actor_user_id and b.request_id=new.request_id and b.request_payload=new.payload) or
  not exists(select 1 from public.bulk_buyer_audit a where a.id=new.audit_id and a.tenant_id=new.tenant_id and a.actor_id=new.actor_user_id
   and a.action='order_submitted' and a.subject_id=new.order_id and a.created_at=new.created_at) or
  not exists(select 1 from public.orders o where o.id=new.order_id and o.tenant_id=new.tenant_id
   and new.snapshot->>'order_id'=o.id::text and new.snapshot->>'order_number'=o.order_number and new.snapshot->>'currency'=o.currency
   and new.snapshot->>'total_cents'=o.total_cents::text and new.snapshot->>'subtotal_cents'=o.subtotal_cents::text
   and new.snapshot->>'shipping_cents'=o.shipping_cents::text and new.snapshot->>'tax_cents'=o.tax_cents::text) or
  new.snapshot->>'total_cents' is distinct from new.payload->>'expected_total' or
  new.snapshot->>'payment_status_at_submission' is distinct from 'pending' or
  new.snapshot->>'order_status_at_submission' is distinct from 'awaiting_payment' or
  new.snapshot->>'hold_code_at_submission' is distinct from 'payment_review' then
  raise exception 'bulk_buyer_confirmation_binding_required' using errcode='23514';end if;
 if not exists(select 1 from public.fulfillment_linked_order_events e
  where e.linked_order_id=(new.snapshot->>'linked_order_id')::uuid and e.event_type='linked' and e.to_status='review_required'
   and e.to_version=1 and e.actor_user_id=new.actor_user_id and e.request_id=new.request_id
   and e.evidence->>'source'='customer_portal' and e.evidence->>'hold_code'='payment_review') or
  jsonb_array_length(new.payload->'lines')<>(select count(*) from public.fulfillment_stock_ledger l
   where l.source_type='bulk_buyer_order' and l.source_id=new.order_id and l.event_type='bulk_order_reserve' and l.request_id=new.request_id) or
  exists(select 1 from jsonb_array_elements(new.payload->'lines') line where not exists(
   select 1 from public.fulfillment_stock_ledger l where l.source_type='bulk_buyer_order' and l.source_id=new.order_id
    and l.event_type='bulk_order_reserve' and l.request_id=new.request_id and l.actor_user_id=new.actor_user_id
    and l.stock_owner_tenant_id=new.tenant_id and l.location_id=(new.snapshot->>'source_location_id')::uuid
    and l.custodian_provider_id is not distinct from (new.snapshot->>'provider_id')::uuid
    and l.batch_id=(line->>'batch_id')::uuid and l.quantity_delta=-(line->>'quantity')::integer)) then
  raise exception 'bulk_buyer_confirmation_binding_required' using errcode='23514';end if;
 -- Current cancellation/payment/fulfillment status is deliberately NOT frozen.
 -- This receipt proves original submission, never current release permission.
 return null;
end $$;
revoke all on function app_private.check_customer_order_confirmation_binding() from public,anon,authenticated,service_role;
create constraint trigger customer_order_confirmation_binding after insert on app_private.customer_order_confirmations
 deferrable initially deferred for each row execute function app_private.check_customer_order_confirmation_binding();

create function public.read_customer_order_confirmation(p_account uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor();account public.bulk_buyer_accounts;confirmation jsonb;
begin
 if p_account is null or p_request is null then raise exception 'bulk_buyer_confirmation_input_invalid' using errcode='22023';end if;
 select * into account from public.bulk_buyer_accounts where id=p_account;
 perform app_private.require_buyer_account_access(account);
 select to_jsonb(e) into confirmation from app_private.customer_order_confirmations e
 where e.account_id=p_account and e.tenant_id=account.tenant_id and e.actor_user_id=actor and e.request_id=p_request;
 perform app_private.require_buyer_account_access(account);
 -- No match is NOT proof of rollback/rejection; an original request may still
 -- be in flight, or predate confirmation capture. Never manufacture/backfill it.
 return jsonb_build_object('account_id',p_account,'actor_user_id',actor,'request_id',p_request,'read_only',true,'confirmation',confirmation);
end $$;
revoke all on function public.read_customer_order_confirmation(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_customer_order_confirmation(uuid,uuid) to authenticated;

do $confirmation_adapter$
declare definition text;needle text:=$needle$  return jsonb_build_object(
    'status', 'submitted', 'order_id', order_id, 'order_number', order_number,$needle$;
begin
 definition:=pg_get_functiondef('public.submit_bulk_buyer_order(uuid,uuid,jsonb,integer,text)'::regprocedure);
 if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then
  raise exception 'bulk_buyer_confirmation_submit_source_changed';end if;
 execute replace(definition,needle,'  perform app_private.record_customer_order_confirmation(order_id,actor,p_request);'||chr(10)||needle);
end $confirmation_adapter$;
commit;
