-- LOCAL ONLY. A hosted installation needs its own exact scoped approval.
-- Read-only preparation, NOT a stock conversion, reservation or saved review.
-- First bounded scope: one originally received/released batch at its original
-- source. Never merge lots based on a matching supplier-lot string.
begin;
create function public.preview_fulfillment_package_repack(p_owner uuid,p_custodian uuid,p_location uuid,
  p_batch uuid,p_package_count integer,p_target_size integer,p_target_count integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  receipt app_private.fulfillment_package_receipts; batch public.batches;
  balance public.fulfillment_stock_balances; quality app_private.fulfillment_package_quality_events;
  family text; source_sku text; source_size integer; output_variant uuid; output_sku text;
  contents bigint; target_count integer; singles integer; outputs jsonb:='[]';
begin
  if p_batch is null or p_package_count is null or p_package_count<1 or
    p_target_size is null or p_target_size not in (1,6,10,12) or
    (p_target_count is not null and p_target_count<1) then
    raise exception 'fulfillment_repack_input_invalid' using errcode='22023'; end if;
  select * into receipt from app_private.fulfillment_package_receipts where batch_id=p_batch
    and owner_tenant_id=p_owner and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
  if not found then raise exception 'fulfillment_repack_original_receipt_required' using errcode='23514'; end if;
  -- Same batch-before-balance lock order as checkout. Locks only stabilize this
  -- read; they do NOT reserve anything after this transaction ends.
  select * into batch from public.batches where id=p_batch for share;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if batch.id is null or batch.tenant_id<>p_owner or batch.deleted_at is not null or
    batch.variant_id is distinct from receipt.variant_id or batch.status<>'available' or
    batch.expires_at is null or batch.expires_at<=current_date or receipt.expired_at_receipt then
    raise exception 'fulfillment_repack_source_unavailable' using errcode='23514'; end if;
  select * into quality from app_private.fulfillment_package_quality_events
    where receipt_id=receipt.id and batch_id=batch.id and decision='release';
  if not found then raise exception 'fulfillment_repack_quality_release_required' using errcode='23514'; end if;
  select * into balance from public.fulfillment_stock_balances where stock_owner_tenant_id=p_owner
    and custodian_provider_id is not distinct from p_custodian and location_id=p_location and batch_id=batch.id for share;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if balance.id is null or batch.quantity_available<p_package_count or balance.quantity_on_hand<p_package_count then
    raise exception 'fulfillment_repack_insufficient_source' using errcode='23514'; end if;
  -- Conservative first scope: reject the entire batch if any live reservation
  -- exists, even if some packages are free. Expiry alone does not release one.
  if exists(select 1 from public.order_inventory_reservations where batch_id=batch.id and status in ('reserved','allocated')) then
    raise exception 'fulfillment_repack_reserved_source' using errcode='23514'; end if;
  select f.family_code,v.sku,vp.units_per_pack into family,source_sku,source_size
    from public.product_variants v join public.products p on p.id=v.product_id
      join app_private.fulfillment_product_families f on f.product_id=p.id
      join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id and vp.product_id=p.id
    where v.id=receipt.variant_id and p.id=batch.product_id and p.tenant_id=p_owner and v.tenant_id=p_owner
      and p.deleted_at is null and v.deleted_at is null and p.status in ('active','draft') and v.status in ('active','hidden')
      and vp.units_per_pack=receipt.units_per_pack and vp.sku=receipt.sku and v.sku=receipt.sku
    for share of p,v;
  if not found then raise exception 'fulfillment_repack_pack_unavailable' using errcode='23514'; end if;
  if source_size=p_target_size then raise exception 'fulfillment_repack_unchanged_pack' using errcode='23514'; end if;
  contents:=p_package_count::bigint*source_size;
  if contents>2147483647 then raise exception 'fulfillment_repack_too_large' using errcode='22023'; end if;
  target_count:=coalesce(p_target_count,(contents/p_target_size)::integer);
  if target_count<1 or target_count::bigint*p_target_size>contents or (p_target_size=1 and target_count<>contents) then
    raise exception 'fulfillment_repack_contents_invalid' using errcode='23514'; end if;
  singles:=(contents-target_count::bigint*p_target_size)::integer;
  select v.id,v.sku into output_variant,output_sku
    from public.product_variants v join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id
    where vp.product_id=batch.product_id and vp.units_per_pack=p_target_size and v.product_id=batch.product_id
      and v.tenant_id=p_owner and v.deleted_at is null and v.status in ('active','hidden') and v.sku=vp.sku for share of v;
  if not found then raise exception 'fulfillment_repack_target_pack_required' using errcode='23514'; end if;
  outputs:=jsonb_build_array(jsonb_build_object('variant_id',output_variant,'sku',output_sku,'units_per_pack',p_target_size,'package_count',target_count));
  if singles>0 then
    select v.id,v.sku into output_variant,output_sku
      from public.product_variants v join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id
      where vp.product_id=batch.product_id and vp.units_per_pack=1 and v.product_id=batch.product_id
        and v.tenant_id=p_owner and v.deleted_at is null and v.status in ('active','hidden') and v.sku=vp.sku for share of v;
    if not found then raise exception 'fulfillment_repack_single_pack_required' using errcode='23514'; end if;
    outputs:=outputs||jsonb_build_array(jsonb_build_object('variant_id',output_variant,'sku',output_sku,'units_per_pack',1,'package_count',singles));
  end if;
  -- Manager/capability revocation while waiting on any stock or variant lock
  -- must fail, not expose an eligible plan under an old authorization snapshot.
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  return jsonb_build_object('preview_only',true,'inventory_changed',false,'owner_tenant_id',p_owner,
    'custodian_provider_id',p_custodian,'location_id',p_location,'product_id',batch.product_id,'family_code',family,
    'source',jsonb_build_object('receipt_id',receipt.id,'batch_id',batch.id,'variant_id',receipt.variant_id,
      'sku',source_sku,'units_per_pack',source_size,'package_count',p_package_count,
      'batch_quantity_available',batch.quantity_available,'source_quantity_available',balance.quantity_on_hand,
      'batch_updated_at',batch.updated_at,'balance_version',balance.version,'quality_event_id',quality.id,
      'supplier_lot_number',receipt.supplier_lot_number,'manufactured_at',receipt.manufactured_at,'expires_at',receipt.expires_at),
    'input_item_count',contents,'output_item_count',contents,'outputs',outputs,
    'remaining_source_packages',balance.quantity_on_hand-p_package_count);
end $$;
revoke all on function public.preview_fulfillment_package_repack(uuid,uuid,uuid,uuid,integer,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.preview_fulfillment_package_repack(uuid,uuid,uuid,uuid,integer,integer,integer) to authenticated;
commit;
