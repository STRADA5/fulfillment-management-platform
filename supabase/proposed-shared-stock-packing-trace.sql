-- Install after shared-stock order finalization.
begin;
create function app_private.shared_stock_packing_supplier_lots(
  p_owner uuid,p_custodian uuid,p_location uuid,p_order uuid,p_batch uuid
) returns text language plpgsql security invoker set search_path='' as $$
declare output app_private.shared_stock_assembly_outputs;
  completed app_private.shared_stock_assembly_completions; supplier_lots text;
begin
  select o.* into output
  from app_private.shared_stock_assembly_outputs o
  join app_private.shared_stock_assembly_holds h on h.id=o.hold_id
  join app_private.shared_stock_checkout_request_holds rh on rh.hold_id=h.id
  join app_private.shared_stock_order_lot_approvals a
    on (a.account_id,a.request_id,a.batch_id)=(rh.account_id,rh.request_id,o.batch_id)
  join app_private.shared_stock_order_operation_closures c
    on (c.account_id,c.request_id,c.operation)=(rh.account_id,rh.request_id,'confirm')
  join public.bulk_buyer_orders buyer
    on (buyer.account_id,buyer.request_id,buyer.order_id,buyer.tenant_id)=(rh.account_id,rh.request_id,p_order,p_owner)
  join app_private.shared_stock_assembly_quality_reviews q on q.hold_id=h.id
  join app_private.shared_stock_assembly_completions work on work.hold_id=h.id
  join public.batches b on b.id=o.batch_id
  where o.batch_id=p_batch and h.owner_id=p_owner and h.custodian_id is not distinct from p_custodian
    and h.location_id=p_location and q.actor_id<>work.actor_id
    and (q.inspection->'outputs_counted'->>o.batch_id::text)::integer=o.packages
    and b.expires_at=(work.result->>'output_expiry')::date
    and not exists(select 1 from app_private.shared_stock_order_operation_closures cancelled
      where (cancelled.account_id,cancelled.request_id,cancelled.operation)=(rh.account_id,rh.request_id,'cancel'));
  if output.batch_id is null then
    raise exception 'fulfillment_packing_lot_not_released' using errcode='23514'; end if;
  select * into strict completed from app_private.shared_stock_assembly_completions where hold_id=output.hold_id;

  perform 1 from public.batches b join app_private.shared_stock_assembly_sources s on s.batch_id=b.id
    where s.hold_id=output.hold_id order by b.id for share of b nowait;
  if exists(select 1 from app_private.shared_stock_assembly_sources s join public.batches b on b.id=s.batch_id
    where s.hold_id=output.hold_id and (b.status not in ('available','depleted') or b.deleted_at is not null
      or b.expires_at is distinct from s.expires_on or b.expires_at<=current_date
      or (completed.result->'source_safety_generations'->>s.batch_id::text)::bigint is distinct from
        coalesce((select max(e.generation) from app_private.fulfillment_repack_parent_safety_events e where e.batch_id=b.id),0))) then
    raise exception 'fulfillment_packing_lot_not_released' using errcode='23514'; end if;

  -- A pack can contain material from more than one receipt. Keep each distinct
  -- contributing supplier lot in the existing packing evidence field.
  select string_agg(distinct s.supplier_lot,', ' order by s.supplier_lot) into supplier_lots
  from jsonb_array_elements(output.trace) contribution
  join app_private.shared_stock_assembly_sources s on s.hold_id=output.hold_id
    and s.batch_id=(contribution->>'source_batch_id')::uuid and s.receipt_id=(contribution->>'receipt_id')::uuid;
  if supplier_lots is null then
    raise exception 'fulfillment_packing_lot_not_released' using errcode='23514'; end if;
  return supplier_lots;
end $$;
revoke all on function app_private.shared_stock_packing_supplier_lots(uuid,uuid,uuid,uuid,uuid)
  from public,anon,authenticated,service_role;

-- Extend the installed snapshot without changing its authority, order checks,
-- allocation validation or callers. Fail if the installed branch has changed.
do $$
declare definition text:=pg_get_functiondef('public.read_fulfillment_packing_snapshot(uuid,uuid,uuid,uuid)'::regprocedure);
  original text:=$branch$   else raise exception 'fulfillment_packing_lot_not_released' using errcode='23514'; end if;$branch$;
  extension text:=$branch$   else
     source_receipt.supplier_lot_number:=app_private.shared_stock_packing_supplier_lots(p_owner,p_custodian,p_location,p_order,batch.id);
   end if;$branch$;
begin
  if strpos(definition,original)=0 then
    raise exception 'shared_stock_packing_snapshot_definition_changed'; end if;
  execute replace(definition,original,extension);
end $$;
commit;
