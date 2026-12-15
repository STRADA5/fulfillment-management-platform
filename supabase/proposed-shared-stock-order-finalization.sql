-- Local candidate. Install after mixed-kit order gateway and shared-stock plans.
begin;
create table app_private.shared_stock_order_lot_approvals (
  account_id uuid not null, request_id uuid not null,
  batch_id uuid primary key references app_private.shared_stock_assembly_outputs(batch_id),
  catalog_id uuid not null unique references public.bulk_buyer_catalog(id),
  audit_id uuid not null unique references public.bulk_buyer_audit(id),
  actor_id uuid not null references auth.users(id),
  reference text not null,
  foreign key(account_id,request_id) references app_private.shared_stock_checkout_requests(account_id,request_id)
);
create table app_private.shared_stock_order_operations (
  account_id uuid not null, request_id uuid not null,
  operation text not null check(operation in ('confirm','cancel')),
  action_id uuid not null, transaction_id xid8 not null,
  primary key(account_id,request_id,operation),
  foreign key(account_id,request_id) references app_private.shared_stock_checkout_requests(account_id,request_id)
);
create table app_private.shared_stock_order_operation_closures (
  account_id uuid not null, request_id uuid not null, operation text not null,
  primary key(account_id,request_id,operation),
  foreign key(account_id,request_id,operation) references app_private.shared_stock_order_operations(account_id,request_id,operation)
);
alter table app_private.shared_stock_order_lot_approvals enable row level security;
alter table app_private.shared_stock_order_operations enable row level security;
alter table app_private.shared_stock_order_operation_closures enable row level security;
revoke all on app_private.shared_stock_order_lot_approvals,app_private.shared_stock_order_operations,app_private.shared_stock_order_operation_closures from public,anon,authenticated,service_role;
create trigger shared_stock_lot_approval_immutable before update or delete on app_private.shared_stock_order_lot_approvals
  for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger shared_stock_operation_immutable before update or delete on app_private.shared_stock_order_operations
  for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger shared_stock_operation_closure_immutable before update or delete on app_private.shared_stock_order_operation_closures
  for each row execute function app_private.reject_fulfillment_immutable_change();

-- One deliberate seller assignment to the original buyer, with zero visible
-- stock. The installed registered-price trigger still requires seller authority.
create function app_private.approve_shared_stock_order_lots(p_owner uuid,p_account uuid,p_request uuid,p_batches uuid[],p_reference text)
returns void language plpgsql security invoker set search_path='' as $$
declare actor uuid:=app_private.require_product_publication_authority(p_owner);
  account public.bulk_buyer_accounts; saved app_private.shared_stock_checkout_requests; line jsonb; lot record;
  catalog uuid; audit uuid; ids uuid[]:='{}'; terms jsonb;
begin
  if p_reference is null or char_length(btrim(p_reference)) not between 1 and 120 or p_reference ~ '[[:cntrl:]]' or p_batches is null then
    raise exception 'shared_stock_lot_approval_invalid' using errcode='22023'; end if;
  select * into account from public.bulk_buyer_accounts where id=p_account and tenant_id=p_owner for update nowait;
  select * into saved from app_private.shared_stock_checkout_requests where account_id=p_account and request_id=p_request;
  if saved.request_id is null or account.id is null then raise exception 'shared_stock_original_request_required' using errcode='23514'; end if;
  if (app_private.current_shared_stock_checkout_policy(account)).id is distinct from saved.policy_id then
    raise exception 'shared_stock_original_terms_changed' using errcode='40001'; end if;
  for line in select value from jsonb_array_elements(saved.review->'lines') loop
    terms:=app_private.current_shared_stock_checkout_pack(account,(line->>'variant_id')::uuid);
    if terms is distinct from line-array['quantity','offer_id'] then raise exception 'shared_stock_original_terms_changed' using errcode='40001'; end if;
    select b.id,b.status,b.expires_at,b.quantity_available,o.packages into strict lot
    from app_private.shared_stock_checkout_request_holds h join app_private.shared_stock_assembly_outputs o on o.hold_id=h.hold_id
    join app_private.shared_stock_assembly_quality_reviews q on q.hold_id=h.hold_id join public.batches b on b.id=o.batch_id
    where h.account_id=p_account and h.request_id=p_request and o.variant_id=(line->>'variant_id')::uuid for share of b nowait;
    if lot.status<>'quarantined' or lot.expires_at<=current_date or lot.quantity_available<>0 or lot.packages<>(line->>'quantity')::integer then
      raise exception 'shared_stock_handoff_output_changed' using errcode='23514'; end if;
    ids:=array_append(ids,lot.id);
    if not (lot.id=any(p_batches)) then raise exception 'shared_stock_lot_approval_invalid' using errcode='22023'; end if;
    if exists(select 1 from app_private.shared_stock_order_lot_approvals a where a.batch_id=lot.id and
      (a.account_id,a.request_id,a.actor_id,a.reference)=(p_account,p_request,actor,p_reference)) then continue; end if;
    insert into public.bulk_buyer_catalog(account_id,tenant_id,variant_id,batch_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity,active,price_tiers)
      values(p_account,p_owner,(line->>'variant_id')::uuid,lot.id,(terms->>'unit_price_cents')::integer,1,1,(terms->>'maximum_quantity')::integer,true,'[]') returning id into catalog;
    insert into public.bulk_buyer_audit(tenant_id,actor_id,action,subject_id) values(p_owner,actor,'catalog',catalog) returning id into audit;
    insert into app_private.shared_stock_order_lot_approvals values(p_account,p_request,lot.id,catalog,audit,actor,p_reference);
  end loop;
  if cardinality(ids)<>cardinality(p_batches) or not ids @> p_batches or not p_batches @> ids then
    raise exception 'shared_stock_lot_approval_invalid' using errcode='22023'; end if;
  perform app_private.require_product_publication_authority(p_owner);
exception when no_data_found or too_many_rows then raise exception 'shared_stock_handoff_quality_required' using errcode='23514';
when lock_not_available then raise exception 'shared_stock_checkout_busy' using errcode='40001';
end $$;
revoke all on function app_private.approve_shared_stock_order_lots(uuid,uuid,uuid,uuid[],text) from public,anon,authenticated,service_role;

create or replace function app_private.guard_shared_stock_checkout_key()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from app_private.shared_stock_checkout_requests where account_id=new.account_id and request_id=new.request_id) and not exists(
    select 1 from app_private.shared_stock_order_operations x where x.account_id=new.account_id and x.request_id=new.request_id and x.operation='confirm'
      and x.transaction_id=pg_current_xact_id_if_assigned() and not exists(select 1 from app_private.shared_stock_order_operation_closures c
        where (c.account_id,c.request_id,c.operation)=(x.account_id,x.request_id,x.operation))) then
    raise exception 'shared_stock_checkout_awaiting_assembly' using errcode='23514'; end if;
  return new;
end $$;

-- No session flag: only a private, immutable operation in this transaction can
-- use a specifically approved output. Other inventory writers remain fenced.
create or replace function app_private.guard_shared_stock_assembly_outputs()
returns trigger language plpgsql security definer set search_path='' as $$
declare ids uuid[]:='{}'; output record; operation text;
begin
  if tg_table_name='batches' then ids:=array[old.id];
  else
    if tg_op<>'INSERT' then ids:=array_append(ids,old.batch_id); end if;
    if tg_op<>'DELETE' then ids:=array_append(ids,new.batch_id); end if;
    perform 1 from public.batches where id=any(ids) order by id for share nowait;
  end if;
  for output in select o.batch_id,o.packages,h.owner_id,h.location_id,h.custodian_id,a.account_id,a.request_id
    from app_private.shared_stock_assembly_outputs o join app_private.shared_stock_assembly_holds h on h.id=o.hold_id
    left join app_private.shared_stock_order_lot_approvals a on a.batch_id=o.batch_id where o.batch_id=any(ids) loop
    if tg_table_name='batches' and tg_op='UPDATE' then
      if new.status in ('quarantined','held','recalled','expired')
      and (old.status in ('quarantined','available','depleted') or old.status=new.status)
      and to_jsonb(new)-array['status','updated_at']=to_jsonb(old)-array['status','updated_at'] then
        new.updated_at:=greatest(clock_timestamp(),old.updated_at+interval '1 microsecond'); continue;
      end if;
    end if;
    select x.operation into operation from app_private.shared_stock_order_operations x where x.account_id=output.account_id and
      x.request_id=output.request_id and x.transaction_id=pg_current_xact_id_if_assigned() and not exists(
        select 1 from app_private.shared_stock_order_operation_closures c where (c.account_id,c.request_id,c.operation)=(x.account_id,x.request_id,x.operation))
      order by x.operation limit 1;
    if operation is null or tg_op='DELETE' or tg_table_name='fulfillment_transfer_lines' then
      raise exception 'shared_stock_assembly_output_quarantined' using errcode='23514'; end if;
    if tg_table_name='batches' then
      if to_jsonb(new)-array['status','quantity_available','updated_at']<>to_jsonb(old)-array['status','quantity_available','updated_at'] or
        new.quantity_available not between 0 and output.packages then raise exception 'shared_stock_output_identity_changed' using errcode='23514'; end if;
    elsif tg_table_name in ('fulfillment_stock_balances','fulfillment_stock_ledger') then
      if (new.stock_owner_tenant_id,new.custodian_provider_id,new.location_id) is distinct from (output.owner_id,output.custodian_id,output.location_id) then
        raise exception 'shared_stock_output_identity_changed' using errcode='23514'; end if;
      if tg_table_name='fulfillment_stock_ledger' then
        if not ((operation='confirm' and new.event_type in ('opening_balance','bulk_order_reserve')) or
          (operation='cancel' and new.event_type='bulk_order_release')) then raise exception 'shared_stock_output_ledger_invalid' using errcode='23514'; end if;
      end if;
    end if;
  end loop;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;

create function app_private.confirm_shared_stock_order(p_account uuid,p_request uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare account public.bulk_buyer_accounts:=app_private.lock_customer_order_intent_account(p_account);
  actor uuid:=app_private.require_customer_portal_actor(); plan jsonb; line jsonb; review jsonb; origin record; result jsonb;
begin
  if not exists(select 1 from app_private.shared_stock_checkout_requests where account_id=p_account and request_id=p_request and actor_id=actor) then
    raise exception 'shared_stock_original_request_required' using errcode='23514'; end if;
  if exists(select 1 from app_private.mixed_kit_order_confirmations where account_id=p_account and request_id=p_request) then
    return app_private.read_mixed_kit_order_request(p_account,p_request); end if;
  plan:=app_private.read_shared_stock_order_handoff_plan(p_account,p_request)->'canonical_input';
  insert into app_private.shared_stock_order_operations values(p_account,p_request,'confirm',p_request,pg_current_xact_id());
  for line in select value from jsonb_array_elements(plan->'lines') order by value->>'batch_id' loop
    select h.custodian_id,h.location_id into strict origin from app_private.shared_stock_order_lot_approvals a
    join public.bulk_buyer_catalog c on c.id=a.catalog_id and c.account_id=a.account_id and c.batch_id=a.batch_id and c.active
    join app_private.shared_stock_assembly_outputs o on o.batch_id=a.batch_id join app_private.shared_stock_assembly_holds h on h.id=o.hold_id
    where a.account_id=p_account and a.request_id=p_request and a.batch_id=(line->>'batch_id')::uuid for update of c nowait;
    update public.batches set status='available',quantity_available=(line->>'quantity')::integer,updated_at=clock_timestamp() where id=(line->>'batch_id')::uuid;
    perform app_private.apply_fulfillment_stock_delta(account.tenant_id,origin.custodian_id,origin.location_id,(line->>'batch_id')::uuid,
      (line->>'quantity')::integer,'opening_balance','batch',(line->>'batch_id')::uuid,p_request,actor);
  end loop;
  review:=app_private.read_mixed_kit_order_review(p_account,plan);
  perform app_private.register_mixed_kit_order_intent(p_account,p_request,review);
  result:=app_private.confirm_mixed_kit_order(p_account,p_request)->'document';
  -- Outputs were made visible only inside this transaction and consumed by
  -- its canonical reservation. The catalog entry cannot sell again on cancel.
  update public.bulk_buyer_catalog c set active=false,version=c.version+1 from app_private.shared_stock_order_lot_approvals a
    where a.account_id=p_account and a.request_id=p_request and a.catalog_id=c.id;
  insert into app_private.shared_stock_order_operation_closures values(p_account,p_request,'confirm');
  return result;
exception when no_data_found then raise exception 'shared_stock_lot_approval_required' using errcode='23514';
when lock_not_available then raise exception 'shared_stock_checkout_busy' using errcode='40001';
end $$;
revoke all on function app_private.confirm_shared_stock_order(uuid,uuid) from public,anon,authenticated,service_role;

alter function public.cancel_bulk_buyer_order(uuid,uuid) set schema app_private;
alter function app_private.cancel_bulk_buyer_order(uuid,uuid) rename to cancel_bulk_buyer_order_core;
revoke all on function app_private.cancel_bulk_buyer_order_core(uuid,uuid) from public,anon,authenticated,service_role;

create function app_private.cancel_shared_stock_order(p_account uuid,p_request uuid,p_cancel uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare account public.bulk_buyer_accounts:=app_private.lock_customer_order_intent_account(p_account);
  actor uuid:=app_private.require_customer_portal_actor(); original public.bulk_buyer_orders; prior uuid; result jsonb;
begin
  select * into original from public.bulk_buyer_orders where account_id=p_account and request_id=p_request and requested_by=actor;
  if p_cancel is null or original.order_id is null or not exists(select 1 from app_private.shared_stock_order_operations
    where account_id=p_account and request_id=p_request and operation='confirm') then raise exception 'shared_stock_original_request_required' using errcode='23514'; end if;
  select action_id into prior from app_private.shared_stock_order_operations where account_id=p_account and request_id=p_request and operation='cancel';
  if prior is not null and prior<>p_cancel then raise exception 'shared_stock_checkout_request_conflict' using errcode='23505'; end if;
  if prior is null then
    insert into app_private.shared_stock_order_operations values(p_account,p_request,'cancel',p_cancel,pg_current_xact_id());
  end if;
  result:=app_private.cancel_bulk_buyer_order_core(original.order_id,p_cancel);
  if prior is null then
    update public.batches b set status='quarantined',updated_at=clock_timestamp() from app_private.shared_stock_order_lot_approvals a
      where a.account_id=p_account and a.request_id=p_request and a.batch_id=b.id and b.status in ('available','depleted');
    insert into app_private.shared_stock_order_operation_closures values(p_account,p_request,'cancel');
  end if;
  return public.read_customer_order_cancellation(account.id,original.order_id);
end $$;
revoke all on function app_private.cancel_shared_stock_order(uuid,uuid,uuid) from public,anon,authenticated,service_role;
commit;
