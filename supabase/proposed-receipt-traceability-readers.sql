begin;
do $guard$begin if md5(replace(pg_get_functiondef('public.read_fulfillment_package_quality(uuid,uuid,uuid,uuid)'::regprocedure),E'\r\n',E'\n'))<>'acc0adb672f7c6ea1a7fedd18501237f' then raise exception 'receipt_reader_predecessor_changed';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.read_fulfillment_package_quality(p_owner uuid, p_custodian uuid, p_location uuid, p_receipt uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  receipt app_private.fulfillment_package_receipts; batch public.batches; event app_private.fulfillment_package_quality_events;
begin
  select * into receipt from app_private.fulfillment_package_receipts where id=p_receipt and owner_tenant_id=p_owner
    and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
  if not found then raise exception 'fulfillment_quality_receipt_unavailable' using errcode='23514'; end if;
  select * into batch from public.batches where id=receipt.batch_id for share;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  select * into event from app_private.fulfillment_package_quality_events where receipt_id=p_receipt;
  return jsonb_build_object('receipt_id',receipt.id,'batch_id',batch.id,'owner_tenant_id',p_owner,
    'custodian_provider_id',p_custodian,'location_id',p_location,'variant_id',receipt.variant_id,'sku',receipt.sku,
    'units_per_pack',receipt.units_per_pack,'package_count',receipt.package_count,'item_count',receipt.item_count,
    'supplier_lot_number',app_private.fulfillment_effective_supplier_lot(receipt.id),'receiving_reference',receipt.receiving_reference,
    'manufactured_at',receipt.manufactured_at,'expires_at',receipt.expires_at,'condition_notes',receipt.condition_notes,
    'batch_updated_at',batch.updated_at,'current_batch_status',batch.status,'current_batch_quantity_available',batch.quantity_available,
    'current_source_quantity',coalesce((select quantity_on_hand from public.fulfillment_stock_balances
      where stock_owner_tenant_id=p_owner and custodian_provider_id is not distinct from p_custodian and location_id=p_location and batch_id=batch.id),0),
    'review',case when event.id is null then null else jsonb_build_object('quality_event_id',event.id,'decision',event.decision,
      'inspection_reference',event.inspection_reference,'review_notes',event.review_notes,'actor_user_id',event.actor_user_id,
      'reviewed_at',event.created_at) end);
end $function$
;
do $guard$begin if md5(replace(pg_get_functiondef('public.read_fulfillment_package_receipts(uuid,uuid,uuid,integer)'::regprocedure),E'\r\n',E'\n'))<>'7c0020e4f39ad71c832d0f513ce2a714' then raise exception 'receipt_reader_predecessor_changed';end if;end $guard$;
CREATE OR REPLACE FUNCTION public.read_fulfillment_package_receipts(p_owner uuid, p_custodian uuid, p_location uuid, p_page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_fulfillment_package_receiver(p_owner,p_custodian,p_location); rows jsonb;
begin
  if p_page is null or p_page not between 1 and 1000000 then
    raise exception 'fulfillment_receiving_page_invalid' using errcode='22023';
  end if;
  select coalesce(jsonb_agg(item order by created_at desc,id),'[]'::jsonb) into rows from (
    select r.id,r.created_at,jsonb_build_object('receipt_id',r.id,'batch_id',r.batch_id,'variant_id',r.variant_id,
      'sku',r.sku,'units_per_pack',r.units_per_pack,'package_count',r.package_count,'item_count',r.item_count,
      'receiving_reference',r.receiving_reference,'supplier_lot_number',app_private.fulfillment_effective_supplier_lot(r.id),
      'manufactured_at',r.manufactured_at,'expires_at',r.expires_at,'expired_at_receipt',r.expired_at_receipt,
      'condition_notes',r.condition_notes,'actor_user_id',r.actor_user_id,'received_at',r.created_at,
      'current_batch_status',b.status,'current_quantity_available',b.quantity_available) item
    from app_private.fulfillment_package_receipts r join public.batches b on b.id=r.batch_id
    where r.owner_tenant_id=p_owner and r.custodian_provider_id is not distinct from p_custodian and r.location_id=p_location
    order by r.created_at desc,r.id limit 50 offset ((p_page-1)*50)
  ) page_rows;
  return jsonb_build_object('owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,
    'page',p_page,'page_size',50,'receipts',rows);
end $function$
;
commit;
