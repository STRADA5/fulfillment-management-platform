-- LOCAL ONLY. Separate exact hosted authorization and backup are required.
-- Read-only whole-source count review. This saves no reconciliation, clears no
-- exception/recall and produces no stock, quality release or reusable save token.
begin;
create function public.preview_fulfillment_repack_reconciliation(p_owner uuid,p_custodian uuid,p_location uuid,
  p_work uuid,p_expected_version integer,p_counts jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  work app_private.fulfillment_repack_work; batch public.batches; balance public.fulfillment_stock_balances;
  receipt app_private.fulfillment_package_receipts; quality app_private.fulfillment_package_quality_events;
  incident app_private.fulfillment_repack_work_events;
  size_value integer; count_value integer; counted bigint:=0; contents bigint;
  family text; output_variant uuid; output_sku text; hold_status text;
  outputs jsonb:='[]'::jsonb; normalized jsonb:='{}'::jsonb;
begin
  if p_work is null or p_expected_version is null or p_expected_version<1 or p_counts is null or
    jsonb_typeof(p_counts)<>'object' or not(p_counts ?& array['1','6','10','12']) or
    p_counts-array['1','6','10','12']<>'{}'::jsonb then
    raise exception 'fulfillment_reconciliation_counts_invalid' using errcode='22023'; end if;
  foreach size_value in array array[1,6,10,12] loop
    if jsonb_typeof(p_counts->size_value::text)<>'number' or
      (p_counts->>size_value::text)!~'^(0|[1-9][0-9]*)$' or
      (p_counts->>size_value::text)::numeric>2147483647 then
      raise exception 'fulfillment_reconciliation_counts_invalid' using errcode='22023'; end if;
    count_value:=(p_counts->>size_value::text)::integer;
    normalized:=normalized||jsonb_build_object(size_value::text,count_value);
    counted:=counted+count_value::bigint*size_value;
  end loop;
  select * into work from app_private.fulfillment_repack_work where id=p_work and owner_tenant_id=p_owner
    and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
  if not found then raise exception 'fulfillment_repack_work_unavailable' using errcode='23514'; end if;
  -- Same parent -> balance -> work order as mutations. These shared locks last
  -- only through this read; the durable incident hold is what protects goods.
  select * into batch from public.batches where id=work.source_batch_id for share;
  select * into balance from public.fulfillment_stock_balances where stock_owner_tenant_id=p_owner
    and custodian_provider_id is not distinct from p_custodian and location_id=p_location and batch_id=batch.id for share;
  select * into work from app_private.fulfillment_repack_work where id=p_work for share;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if work.status<>'staged' or not work.requires_reconciliation then
    raise exception 'fulfillment_reconciliation_exception_required' using errcode='23514'; end if;
  if work.version<>p_expected_version then raise exception 'fulfillment_repack_work_changed' using errcode='40001'; end if;
  select * into incident from app_private.fulfillment_repack_work_events where work_id=work.id and event_type='exception_reported';
  if incident.id is null or incident.to_version<>work.version or
    incident.evidence->'result'->>'work_id' is distinct from work.id::text then
    raise exception 'fulfillment_repack_work_exception_unbound' using errcode='23514'; end if;
  select * into receipt from app_private.fulfillment_package_receipts where id=work.source_receipt_id
    and batch_id=batch.id and owner_tenant_id=p_owner and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
  select * into quality from app_private.fulfillment_package_quality_events where receipt_id=receipt.id and batch_id=batch.id and decision='release';
  if receipt.id is null or quality.id is null or quality.id::text is distinct from work.plan_at_stage->'source'->>'quality_event_id' or
    batch.tenant_id is distinct from p_owner or batch.deleted_at is not null or batch.product_id::text is distinct from work.plan_at_stage->>'product_id' or
    batch.variant_id is distinct from receipt.variant_id or batch.expires_at is distinct from receipt.expires_at or
    batch.manufactured_at is distinct from receipt.manufactured_at or batch.status not in ('held','recalled','expired') or
    batch.quantity_available is distinct from work.source_quantity or balance.id is null or
    balance.quantity_on_hand is distinct from work.source_quantity or balance.version is distinct from work.source_balance_version then
    raise exception 'fulfillment_reconciliation_source_changed' using errcode='23514'; end if;
  if exists(select 1 from public.fulfillment_stock_balances where batch_id=batch.id and id<>balance.id and quantity_on_hand>0) or
    exists(select 1 from public.order_inventory_reservations where batch_id=batch.id and status in ('reserved','allocated')) or
    exists(select 1 from public.fulfillment_transfer_lines line join public.fulfillment_transfers transfer on transfer.id=line.transfer_id
      where line.batch_id=batch.id and transfer.status in ('requested','dispatched','exception')) then
    raise exception 'fulfillment_reconciliation_source_busy' using errcode='23514'; end if;
  -- Review ALL packages held by staging, not just those originally planned for
  -- conversion. No implicit write-off, surplus creation or cross-lot merge.
  contents:=work.source_quantity::bigint*receipt.units_per_pack;
  if contents>2147483647 then raise exception 'fulfillment_reconciliation_too_large' using errcode='22023'; end if;
  if counted<>contents or counted<1 then raise exception 'fulfillment_reconciliation_contents_mismatch' using errcode='23514'; end if;
  select f.family_code into family from public.products p
    join public.product_variants v on v.product_id=p.id
    join app_private.fulfillment_product_families f on f.product_id=p.id
    join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id and vp.product_id=p.id
    where p.id=batch.product_id and p.tenant_id=p_owner and v.id=receipt.variant_id and v.tenant_id=p_owner
      and p.deleted_at is null and v.deleted_at is null and p.status in ('active','draft') and v.status in ('active','hidden')
      and vp.units_per_pack=receipt.units_per_pack and vp.sku=receipt.sku and v.sku=receipt.sku for share of p,v;
  if not found then raise exception 'fulfillment_reconciliation_pack_unavailable' using errcode='23514'; end if;
  -- A later independent hold timestamp is reported, never silently cleared.
  -- Recalled/expired roots remain at least as restrictive in any proposal.
  hold_status:=case when batch.status='recalled' then 'recalled'
    when batch.status='expired' or batch.expires_at is null or batch.expires_at<=current_date then 'expired' else 'held' end;
  foreach size_value in array array[1,6,10,12] loop
    count_value:=(normalized->>size_value::text)::integer;
    if count_value=0 then continue; end if;
    select v.id,v.sku into output_variant,output_sku from public.product_variants v
      join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id
      where vp.product_id=batch.product_id and vp.units_per_pack=size_value and v.product_id=batch.product_id
        and v.tenant_id=p_owner and v.deleted_at is null and v.status in ('active','hidden') and v.sku=vp.sku for share of v;
    if not found then raise exception 'fulfillment_reconciliation_output_pack_required' using errcode='23514'; end if;
    outputs:=outputs||jsonb_build_array(jsonb_build_object('variant_id',output_variant,'sku',output_sku,'units_per_pack',size_value,
      'package_count',count_value,'item_count',count_value::bigint*size_value,'required_hold_status',hold_status,'quantity_available',0));
  end loop;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  return jsonb_build_object('preview_only',true,'inventory_changed',false,'reconciliation_saved',false,'resolution_supported',false,
    'quality_release_supported',false,'requires_reconciliation',true,'owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,
    'work_id',work.id,'work_version',work.version,'exception_event_id',incident.id,'reason',incident.evidence->'report'->>'reason',
    'product_id',batch.product_id,'family_code',family,'source',jsonb_build_object('receipt_id',receipt.id,'batch_id',batch.id,
      'variant_id',receipt.variant_id,'sku',receipt.sku,'units_per_pack',receipt.units_per_pack,'package_count',work.source_quantity,
      'item_count',contents,'historical_quality_event_id',quality.id,'supplier_lot_number',receipt.supplier_lot_number,
      'manufactured_at',receipt.manufactured_at,'expires_at',receipt.expires_at,'current_status',batch.status,
      'current_batch_updated_at',batch.updated_at,'held_batch_updated_at_at_stage',work.held_batch_updated_at,'balance_version',balance.version),
    'observed_counts',normalized,'counted_item_count',counted,'required_hold_status',hold_status,'proposed_outputs',outputs);
end $$;
revoke all on function public.preview_fulfillment_repack_reconciliation(uuid,uuid,uuid,uuid,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.preview_fulfillment_repack_reconciliation(uuid,uuid,uuid,uuid,integer,jsonb) to authenticated;
commit;
