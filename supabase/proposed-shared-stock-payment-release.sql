-- Install after shared-stock packing trace. The sandbox is enrolled per buyer
-- account and provider; checkout attempts are tied to the canonical order.
begin;
create table app_private.shared_stock_test_payment_accounts (
  account_id uuid primary key references public.bulk_buyer_accounts(id),
  provider_id uuid not null references public.payment_providers(id)
);
create table app_private.shared_stock_test_payment_attempts (
  order_id uuid primary key references public.orders(id),
  payment_transaction_id uuid not null unique references public.payment_transactions(id)
);
alter table app_private.shared_stock_test_payment_accounts enable row level security;
alter table app_private.shared_stock_test_payment_attempts enable row level security;
revoke all on app_private.shared_stock_test_payment_accounts,app_private.shared_stock_test_payment_attempts
  from public,anon,authenticated,service_role;
create function app_private.reject_shared_stock_test_shipment()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from app_private.shared_stock_test_payment_attempts a where a.order_id=new.order_id) then
    raise exception 'shared_stock_test_order_cannot_ship' using errcode='23514'; end if;
  return new;
end $$;
revoke all on function app_private.reject_shared_stock_test_shipment() from public,anon,authenticated,service_role;
create trigger reject_shared_stock_test_shipment before insert or update of order_id on public.shipments
  for each row execute function app_private.reject_shared_stock_test_shipment();
alter table public.fulfillment_linked_order_events
  drop constraint fulfillment_linked_order_events_event_type_check,
  add constraint fulfillment_linked_order_events_event_type_check
    check(event_type in('linked','cancelled','completed','review_required','payment_released'));

create function app_shared_stock_api.begin_test_payment(p_account uuid,p_request uuid,p_provider uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare account public.bulk_buyer_accounts:=app_private.lock_customer_order_intent_account(p_account);
  actor uuid:=app_private.require_customer_portal_actor(); retail public.orders;
  tx public.payment_transactions;
begin
  perform app_private.require_buyer_commerce_account(account);
  perform 1 from app_private.shared_stock_test_payment_accounts scope
    join public.payment_providers p on p.id=scope.provider_id and p.tenant_id=account.tenant_id
    where scope.account_id=p_account and p.id=p_provider and p.provider_type='stripe_direct' and p.environment='test'
      and p.deleted_at is null and p.status='active' and p.onboarding_status='connected' and p.health_status='healthy'
    for share of scope,p;
  if not found then raise exception 'shared_stock_test_payment_unavailable' using errcode='42501'; end if;
  select o.* into retail from public.orders o
    join public.bulk_buyer_orders b on b.order_id=o.id and b.tenant_id=o.tenant_id
    join app_private.shared_stock_order_operation_closures c
      on (c.account_id,c.request_id,c.operation)=(b.account_id,b.request_id,'confirm')
    where b.account_id=p_account and b.request_id=p_request and b.requested_by=actor and o.tenant_id=account.tenant_id
    for update of o;
  if retail.id is null or retail.status<>'awaiting_payment' or retail.payment_status<>'pending'
    or retail.deleted_at is not null or retail.compliance_hold or retail.currency<>'USD' or retail.total_cents<=0
    or exists(select 1 from public.shipments s where s.order_id=retail.id)
    or not exists(select 1 from public.fulfillment_linked_orders l where l.retail_order_id=retail.id
      and l.client_tenant_id=retail.tenant_id and l.status='review_required' and l.hold_code='payment_review') then
    raise exception 'shared_stock_test_payment_order_unavailable' using errcode='23514'; end if;
  select t.* into tx from app_private.shared_stock_test_payment_attempts a
    join public.payment_transactions t on t.id=a.payment_transaction_id where a.order_id=retail.id;
  if tx.id is null then
    if exists(select 1 from public.payment_transactions t where t.order_id=retail.id) then
      raise exception 'shared_stock_test_payment_requires_review' using errcode='23514'; end if;
    insert into public.payment_transactions(tenant_id,order_id,provider_id,provider_type,amount_cents,currency)
      values(retail.tenant_id,retail.id,p_provider,'stripe_direct',retail.total_cents,retail.currency) returning * into tx;
    insert into app_private.shared_stock_test_payment_attempts values(retail.id,tx.id);
  end if;
  if tx.provider_id is distinct from p_provider or tx.status<>'pending' or tx.amount_cents<>retail.total_cents
    or tx.currency<>retail.currency or (tx.external_id is null and tx.created_at<=clock_timestamp()-interval '15 minutes') then
    raise exception 'shared_stock_test_payment_requires_review' using errcode='23514'; end if;
  return jsonb_build_object('tenant_id',retail.tenant_id,'order_id',retail.id,'payment_transaction_id',tx.id,
    'amount_cents',tx.amount_cents,'created_at',tx.created_at,'external_id',tx.external_id);
end $$;
revoke all on function app_shared_stock_api.begin_test_payment(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function app_shared_stock_api.begin_test_payment(uuid,uuid,uuid) to authenticated;
create function public.begin_shared_stock_test_payment(p_account uuid,p_request uuid,p_provider uuid)
returns jsonb language sql security invoker set search_path='' as $$
  select app_shared_stock_api.begin_test_payment(p_account,p_request,p_provider);
$$;
revoke all on function public.begin_shared_stock_test_payment(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.begin_shared_stock_test_payment(uuid,uuid,uuid) to authenticated;

create function public.attach_shared_stock_test_session(p_transaction uuid,p_provider uuid,p_session text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'shared_stock_test_session_denied' using errcode='42501'; end if;
  if p_session is null or p_session !~ '^cs_test_[a-zA-Z0-9]+$' then
    raise exception 'shared_stock_test_session_invalid' using errcode='22023'; end if;
  update public.payment_transactions tx set external_id=p_session,updated_at=clock_timestamp()
  from app_private.shared_stock_test_payment_attempts attempt
  where tx.id=p_transaction and attempt.payment_transaction_id=tx.id and attempt.order_id=tx.order_id
    and tx.provider_id=p_provider and tx.provider_type='stripe_direct' and tx.status='pending'
    and (tx.external_id is null or tx.external_id=p_session);
  if not found then raise exception 'shared_stock_test_session_changed' using errcode='23514'; end if;
  return true;
end $$;
revoke all on function public.attach_shared_stock_test_session(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.attach_shared_stock_test_session(uuid,uuid,text) to service_role;

do $$
declare definition text:=pg_get_functiondef('app_shared_stock_api.checkout(uuid,uuid,text,jsonb)'::regprocedure);
  original text:=$field$'can_cancel',o.status='awaiting_payment'$field$;
  extension text:=$field$'test_payment_started',exists(select 1 from app_private.shared_stock_test_payment_attempts a where a.order_id=o.id),
      'can_cancel',not exists(select 1 from app_private.shared_stock_test_payment_attempts a where a.order_id=o.id) and o.status='awaiting_payment'$field$;
begin
  if strpos(definition,original)=0 then raise exception 'shared_stock_checkout_definition_changed'; end if;
  execute replace(definition,original,extension);
end $$;

create function public.release_shared_stock_test_payment(p_order uuid,p_transaction uuid,p_event text)
returns boolean language plpgsql security definer set search_path='' as $$
declare retail public.orders; link public.fulfillment_linked_orders;
  proof public.payment_transaction_reconciliation_proofs;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'shared_stock_payment_release_denied' using errcode='42501'; end if;
  select * into retail from public.orders where id=p_order for update;
  select p.* into proof from public.payment_transaction_reconciliation_proofs p
  join app_private.shared_stock_test_payment_attempts a on (a.order_id,a.payment_transaction_id)=(p.order_id,p.payment_transaction_id)
  join public.bulk_buyer_orders buyer on (buyer.order_id,buyer.tenant_id)=(p.order_id,p.tenant_id)
  join app_private.shared_stock_test_payment_accounts scope on (scope.account_id,scope.provider_id)=(buyer.account_id,p.payment_provider_id)
  join public.payment_providers merchant on merchant.id=p.payment_provider_id and merchant.environment='test' and merchant.deleted_at is null
  join public.payment_transactions tx on tx.id=p.payment_transaction_id and tx.status='paid'
  where (p.order_id,p.payment_transaction_id,p.external_event_id)=(p_order,p_transaction,p_event)
    and p.tenant_id=retail.tenant_id and p.provider_type='stripe_direct' and p.event_type='checkout.session.completed'
    and p.amount_cents=retail.total_cents and p.currency=retail.currency;
  if proof.id is null then raise exception 'shared_stock_test_payment_proof_required' using errcode='23514'; end if;
  select * into link from public.fulfillment_linked_orders where retail_order_id=p_order for update;
  if exists(select 1 from public.fulfillment_linked_order_events e where e.linked_order_id=link.id and e.request_id=proof.id
    and e.event_type='payment_released') then return true; end if;
  if retail.deleted_at is not null or retail.compliance_hold or retail.payment_status<>'paid' or retail.status<>'paid'
    or link.client_tenant_id is distinct from retail.tenant_id or link.status is distinct from 'review_required'
    or link.hold_code is distinct from 'payment_review' or link.fulfillment_method<>'shipment'
    or link.workflow not in ('local','client_warehouse') then return false; end if;

  update public.fulfillment_linked_orders set status='active',hold_code=null,version=version+1,updated_at=clock_timestamp()
    where id=link.id;
  insert into public.fulfillment_linked_order_events(linked_order_id,event_type,from_status,to_status,from_version,to_version,actor_user_id,request_id,evidence)
  values(link.id,'payment_released',link.status,'active',link.version,link.version+1,link.created_by,proof.id,
    jsonb_build_object('source','stripe_test_payment','proof_id',proof.id));
  return true;
end $$;
revoke all on function public.release_shared_stock_test_payment(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.release_shared_stock_test_payment(uuid,uuid,text) to service_role;
commit;
