-- Unpromoted. Only fixed current-actor buyer operations cross the Data API.
begin;
-- The existing account/custody checks take row-share locks. The portal uses
-- POST RPC; PostgREST must give it a writable transaction for those locks.
-- This changes only volatility metadata; the portal still writes no data.
alter function public.read_bulk_buyer_portal(text,uuid) volatile;
create schema app_shared_stock_api;
revoke all on schema app_shared_stock_api from public,anon,authenticated,service_role;
grant usage on schema app_shared_stock_api to authenticated;

create function app_shared_stock_api.checkout(p_account uuid,p_request uuid,p_operation text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare account public.bulk_buyer_accounts:=app_private.lock_customer_order_intent_account(p_account);
  actor uuid:=app_private.require_customer_portal_actor(); policy app_private.mixed_kit_policy_events;
  original public.bulk_buyer_orders; document jsonb; offers jsonb; ready boolean:=false; prior_cancel uuid;
begin
  if p_operation='list' then
    perform app_private.require_buyer_commerce_account(account);
    policy:=app_private.current_shared_stock_checkout_policy(account);
    select coalesce(jsonb_agg(jsonb_build_object('variant_id',v.id,'name',p.name,'sku',v.sku,
      'size',o.terms->'size','unit_price_cents',o.terms->'unit_price_cents','maximum_quantity',o.terms->'maximum_quantity') order by p.name,v.sku),'[]') into offers
    from (select distinct on (variant_id) * from app_private.shared_stock_checkout_offers where account_id=p_account order by variant_id,created_at desc,id desc) o
    join public.product_variants v on v.id=o.variant_id join public.products p on p.id=v.product_id
    where o.approved and o.policy_id=policy.id and v.tenant_id=account.tenant_id and v.status='active' and v.public_visible
      and v.deleted_at is null and p.status='active' and p.deleted_at is null and p.tenant_id=account.tenant_id;
    return jsonb_build_object('actor_id',actor,'account_id',p_account,'offers',offers);
  end if;
  if p_request is null then raise exception 'shared_stock_original_request_required' using errcode='22023'; end if;
  if p_operation='review' then
    return jsonb_build_object('actor_id',actor,'account_id',p_account,'request_id',p_request,
      'review',app_private.read_shared_stock_checkout_review(p_account,p_payload));
  elsif p_operation='hold' then
    perform app_private.hold_shared_stock_checkout(p_account,p_request,p_payload);
  elsif p_operation='confirm' then
    perform app_private.confirm_shared_stock_order(p_account,p_request);
  elsif p_operation='cancel' then
    select * into original from public.bulk_buyer_orders where account_id=p_account and request_id=p_request and requested_by=actor;
    select action_id into prior_cancel from app_private.shared_stock_order_operations where account_id=p_account and request_id=p_request and operation='cancel';
    perform app_private.cancel_shared_stock_order(p_account,p_request,coalesce(prior_cancel,original.order_id));
  elsif p_operation is distinct from 'read' then
    raise exception 'shared_stock_operation_invalid' using errcode='22023';
  end if;
  document:=app_private.read_shared_stock_checkout_request(p_account,p_request);
  if document is null then return jsonb_build_object('actor_id',actor,'account_id',p_account,'request_id',p_request,'document',null); end if;
  select * into original from public.bulk_buyer_orders where account_id=p_account and request_id=p_request and requested_by=actor;
  if original.order_id is not null then
    select document||jsonb_build_object('status',case when o.status='cancelled' then 'cancelled' else 'confirmed' end,
      'order_number',o.order_number,'payment_status',o.payment_status,
      'can_cancel',o.status='awaiting_payment' and o.payment_status='pending' and l.status='review_required' and l.hold_code='payment_review')
      into document from public.orders o join public.fulfillment_linked_orders l on l.retail_order_id=o.id where o.id=original.order_id;
    if document is null then raise exception 'shared_stock_original_request_required' using errcode='23514'; end if;
  elsif document->>'status'='awaiting_quality_review' then
    begin
      perform app_private.read_shared_stock_order_handoff_plan(p_account,p_request);
      select count(*)=jsonb_array_length(document->'review'->'lines') into ready
        from app_private.shared_stock_order_lot_approvals a join public.bulk_buyer_catalog c on c.id=a.catalog_id and c.active
        where a.account_id=p_account and a.request_id=p_request;
    exception when check_violation or serialization_failure then ready:=false;
    end;
  end if;
  return jsonb_build_object('actor_id',actor,'account_id',p_account,'request_id',p_request,'document',document||jsonb_build_object('can_confirm',ready));
end $$;
revoke all on function app_shared_stock_api.checkout(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function app_shared_stock_api.checkout(uuid,uuid,text,jsonb) to authenticated;
create function public.shared_stock_checkout(p_account uuid,p_request uuid,p_operation text,p_payload jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select app_shared_stock_api.checkout(p_account,p_request,p_operation,p_payload);
$$;
revoke all on function public.shared_stock_checkout(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.shared_stock_checkout(uuid,uuid,text,jsonb) to authenticated;

-- Existing order-history cancellation reaches the same canonical operation.
create function app_shared_stock_api.cancel_order(p_order uuid,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_customer_portal_actor(); original public.bulk_buyer_orders;
begin
  select * into original from public.bulk_buyer_orders where order_id=p_order and requested_by=actor;
  if exists(select 1 from app_private.shared_stock_order_operations where account_id=original.account_id and request_id=original.request_id and operation='confirm') then
    perform app_private.cancel_shared_stock_order(original.account_id,original.request_id,p_request);
    return jsonb_build_object('status','cancelled');
  end if;
  return app_private.cancel_bulk_buyer_order_core(p_order,p_request);
end $$;
revoke all on function app_shared_stock_api.cancel_order(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function app_shared_stock_api.cancel_order(uuid,uuid) to authenticated;
create function public.cancel_bulk_buyer_order(p_order uuid,p_request uuid)
returns jsonb language sql security invoker set search_path='' as $$
  select app_shared_stock_api.cancel_order(p_order,p_request);
$$;
revoke all on function public.cancel_bulk_buyer_order(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.cancel_bulk_buyer_order(uuid,uuid) to authenticated;
commit;
