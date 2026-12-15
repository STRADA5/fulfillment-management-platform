-- Install after proposed-shared-stock-payment-release.sql. Enrollment takes effect
-- for orders confirmed after enrollment, so prior pilot orders stay sandbox-only.
begin;
set local search_path=pg_catalog,public,extensions;

-- Stripe test mode can use the same account ID as live mode. Preserve the
-- original cross-tenant ownership guarantee while giving each mode its own row.
create extension if not exists btree_gist;
alter table public.payment_providers add constraint stripe_direct_external_account_single_tenant
  exclude using gist (external_account_id with =, tenant_id with <>)
  where (provider_type='stripe_direct' and external_account_id is not null and deleted_at is null);
create unique index stripe_direct_external_account_mode_uidx
  on public.payment_providers(external_account_id, environment)
  where provider_type='stripe_direct' and external_account_id is not null and deleted_at is null;
create unique index payment_providers_non_direct_account_owner_uidx
  on public.payment_providers(provider_type, external_account_id)
  where provider_type<>'stripe_direct' and external_account_id is not null and deleted_at is null;
drop index public.payment_providers_external_account_owner_uidx;

create table app_private.shared_stock_live_payment_accounts (
  account_id uuid primary key references public.bulk_buyer_accounts(id),
  provider_id uuid not null references public.payment_providers(id),
  enabled_at timestamptz not null default clock_timestamp()
);

create table app_private.shared_stock_live_payment_attempts (
  order_id uuid primary key references public.orders(id),
  payment_transaction_id uuid not null unique references public.payment_transactions(id)
);

alter table app_private.shared_stock_live_payment_accounts enable row level security;
alter table app_private.shared_stock_live_payment_attempts enable row level security;
revoke all on app_private.shared_stock_live_payment_accounts, app_private.shared_stock_live_payment_attempts
  from public, anon, authenticated, service_role;

create function app_private.reject_test_payment_on_live_order()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.orders o
    join public.bulk_buyer_orders b on (b.order_id,b.tenant_id)=(o.id,o.tenant_id)
    join app_private.shared_stock_live_payment_accounts scope on scope.account_id=b.account_id
    where o.id=new.order_id and o.created_at>=scope.enabled_at) then
    raise exception 'shared_stock_live_order_cannot_use_test_payment' using errcode='23514';
  end if;
  return new;
end $$;
revoke all on function app_private.reject_test_payment_on_live_order() from public,anon,authenticated,service_role;
create trigger reject_test_payment_on_live_order before insert on app_private.shared_stock_test_payment_attempts
  for each row execute function app_private.reject_test_payment_on_live_order();

create function app_shared_stock_api.begin_live_payment(p_account uuid, p_request uuid, p_provider uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  account public.bulk_buyer_accounts:=app_private.lock_customer_order_intent_account(p_account);
  actor uuid:=app_private.require_customer_portal_actor();
  enrollment timestamptz;
  retail public.orders;
  tx public.payment_transactions;
begin
  perform app_private.require_buyer_commerce_account(account);
  select scope.enabled_at into enrollment
  from app_private.shared_stock_live_payment_accounts scope
  join public.payment_providers merchant on merchant.id=scope.provider_id and merchant.tenant_id=account.tenant_id
  where scope.account_id=p_account and merchant.id=p_provider
    and merchant.provider_type='stripe_direct' and merchant.environment='live'
    and merchant.deleted_at is null and merchant.status='active'
    and merchant.onboarding_status='connected' and merchant.health_status='healthy'
  for share of scope,merchant;
  if not found then
    raise exception 'shared_stock_live_payment_unavailable' using errcode='42501';
  end if;

  select o.* into retail
  from public.orders o
  join public.bulk_buyer_orders b on (b.order_id,b.tenant_id)=(o.id,o.tenant_id)
  join app_private.shared_stock_order_operation_closures c
    on (c.account_id,c.request_id,c.operation)=(b.account_id,b.request_id,'confirm')
  where b.account_id=p_account and b.request_id=p_request and b.requested_by=actor
    and o.tenant_id=account.tenant_id and o.created_at>=enrollment
  for update of o;
  if retail.id is null or retail.status<>'awaiting_payment' or retail.payment_status<>'pending'
    or retail.deleted_at is not null or retail.compliance_hold or retail.currency<>'USD' or retail.total_cents<=0
    or exists(select 1 from public.shipments s where s.order_id=retail.id)
    or not exists(select 1 from public.fulfillment_linked_orders l
      where l.retail_order_id=retail.id and l.client_tenant_id=retail.tenant_id
        and l.status='review_required' and l.hold_code='payment_review' and l.fulfillment_method='shipment'
        and l.workflow in ('local','client_warehouse')) then
    raise exception 'shared_stock_live_payment_order_unavailable' using errcode='23514';
  end if;

  select t.* into tx
  from app_private.shared_stock_live_payment_attempts a
  join public.payment_transactions t on t.id=a.payment_transaction_id
  where a.order_id=retail.id;
  if tx.id is null then
    if exists(select 1 from public.payment_transactions t where t.order_id=retail.id) then
      raise exception 'shared_stock_live_payment_requires_review' using errcode='23514';
    end if;
    insert into public.payment_transactions(tenant_id,order_id,provider_id,provider_type,amount_cents,currency)
    values(retail.tenant_id,retail.id,p_provider,'stripe_direct',retail.total_cents,retail.currency)
    returning * into tx;
    insert into app_private.shared_stock_live_payment_attempts values(retail.id,tx.id);
  end if;
  if tx.provider_id is distinct from p_provider or tx.status<>'pending'
    or tx.amount_cents<>retail.total_cents or tx.currency<>retail.currency
    or (tx.external_id is null and tx.created_at<=clock_timestamp()-interval '15 minutes') then
    raise exception 'shared_stock_live_payment_requires_review' using errcode='23514';
  end if;

  return jsonb_build_object('tenant_id',retail.tenant_id,'order_id',retail.id,
    'payment_transaction_id',tx.id,'amount_cents',tx.amount_cents,
    'created_at',tx.created_at,'external_id',tx.external_id);
end $$;
revoke all on function app_shared_stock_api.begin_live_payment(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function app_shared_stock_api.begin_live_payment(uuid,uuid,uuid) to authenticated;

create function public.begin_shared_stock_live_payment(p_account uuid,p_request uuid,p_provider uuid)
returns jsonb language sql security invoker set search_path='' as $$
  select app_shared_stock_api.begin_live_payment(p_account,p_request,p_provider);
$$;
revoke all on function public.begin_shared_stock_live_payment(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.begin_shared_stock_live_payment(uuid,uuid,uuid) to authenticated;

create function public.attach_shared_stock_live_session(p_transaction uuid,p_provider uuid,p_session text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'shared_stock_live_session_denied' using errcode='42501';
  end if;
  if p_session is null or p_session !~ '^cs_live_[a-zA-Z0-9]+$' then
    raise exception 'shared_stock_live_session_invalid' using errcode='22023';
  end if;
  update public.payment_transactions tx set external_id=p_session,updated_at=clock_timestamp()
  from app_private.shared_stock_live_payment_attempts attempt
  where tx.id=p_transaction and (tx.id,tx.order_id)=(attempt.payment_transaction_id,attempt.order_id)
    and tx.provider_id=p_provider and tx.provider_type='stripe_direct' and tx.status='pending'
    and (tx.external_id is null or tx.external_id=p_session);
  if not found then
    raise exception 'shared_stock_live_session_changed' using errcode='23514';
  end if;
  return true;
end $$;
revoke all on function public.attach_shared_stock_live_session(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.attach_shared_stock_live_session(uuid,uuid,text) to service_role;

do $$
declare
  definition text:=pg_get_functiondef('app_shared_stock_api.checkout(uuid,uuid,text,jsonb)'::regprocedure);
  original text:=$field$'can_cancel',not exists(select 1 from app_private.shared_stock_test_payment_attempts a where a.order_id=o.id)$field$;
  extension text:=$field$
      'live_payment_provider',(select p.id from app_private.shared_stock_live_payment_accounts s
        join public.payment_providers p on p.id=s.provider_id and p.tenant_id=o.tenant_id
        where s.account_id=p_account and s.enabled_at<=o.created_at and p.environment='live'
          and p.provider_type='stripe_direct' and p.deleted_at is null and p.status='active'
          and p.onboarding_status='connected' and p.health_status='healthy'
          and not exists(select 1 from public.payment_transactions t where t.order_id=o.id
            and (t.provider_id is distinct from p.id or not exists(select 1 from app_private.shared_stock_live_payment_attempts a
              where a.order_id=o.id and a.payment_transaction_id=t.id)))),
      'live_payment_started',exists(select 1 from app_private.shared_stock_live_payment_attempts a where a.order_id=o.id),
      'can_cancel',not exists(select 1 from public.payment_transactions t where t.order_id=o.id)$field$;
begin
  if strpos(definition,original)=0 then raise exception 'shared_stock_checkout_definition_changed'; end if;
  execute replace(definition,original,extension);
end $$;

create function public.release_shared_stock_live_payment(p_order uuid,p_transaction uuid,p_event text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  retail public.orders;
  link public.fulfillment_linked_orders;
  proof public.payment_transaction_reconciliation_proofs;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'shared_stock_payment_release_denied' using errcode='42501';
  end if;
  select * into retail from public.orders where id=p_order for update;
  select p.* into proof from public.payment_transaction_reconciliation_proofs p
  join app_private.shared_stock_live_payment_attempts a
    on (a.order_id,a.payment_transaction_id)=(p.order_id,p.payment_transaction_id)
  join public.payment_providers merchant on merchant.id=p.payment_provider_id and merchant.tenant_id=p.tenant_id
    and merchant.environment='live' and merchant.provider_type='stripe_direct'
  join public.payment_transactions tx on tx.id=p.payment_transaction_id and tx.status='paid'
    and (tx.order_id,tx.tenant_id,tx.provider_id)=(p.order_id,p.tenant_id,p.payment_provider_id)
    and tx.external_id ~ '^cs_live_[a-zA-Z0-9]+$'
  where (p.order_id,p.payment_transaction_id,p.external_event_id)=(p_order,p_transaction,p_event)
    and p.tenant_id=retail.tenant_id and p.provider_type='stripe_direct' and p.event_type='checkout.session.completed'
    and p.amount_cents=retail.total_cents and p.currency=retail.currency;
  if proof.id is null then
    raise exception 'shared_stock_live_payment_proof_required' using errcode='23514';
  end if;

  select * into link from public.fulfillment_linked_orders where retail_order_id=p_order for update;
  if exists(select 1 from public.fulfillment_linked_order_events e where e.linked_order_id=link.id
    and e.request_id=proof.id and e.event_type='payment_released') then return true; end if;
  if retail.deleted_at is not null or retail.compliance_hold or retail.payment_status<>'paid' or retail.status<>'paid'
    or link.client_tenant_id is distinct from retail.tenant_id or link.status is distinct from 'review_required'
    or link.hold_code is distinct from 'payment_review' or link.fulfillment_method<>'shipment'
    or link.workflow not in ('local','client_warehouse') then return false; end if;

  update public.fulfillment_linked_orders set status='active',hold_code=null,version=version+1,updated_at=clock_timestamp()
    where id=link.id;
  insert into public.fulfillment_linked_order_events
    (linked_order_id,event_type,from_status,to_status,from_version,to_version,actor_user_id,request_id,evidence)
  values(link.id,'payment_released',link.status,'active',link.version,link.version+1,link.created_by,proof.id,
    jsonb_build_object('source','stripe_live_payment','proof_id',proof.id));
  return true;
end $$;
revoke all on function public.release_shared_stock_live_payment(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.release_shared_stock_live_payment(uuid,uuid,text) to service_role;
commit;
