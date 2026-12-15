-- LOCAL ONLY. Separate exact hosted approval, backup and contract review needed.
-- Operational human attestation, not automated laboratory/regulatory validation.
-- Initial full-receipt review only: no partial release or clearing existing holds.
begin;
create table app_private.fulfillment_package_quality_events (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null unique references app_private.fulfillment_package_receipts(id) on delete restrict,
  batch_id uuid not null references public.batches(id) on delete restrict,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  request_id uuid not null,
  decision text not null check(decision in ('release','hold')),
  inspection_reference text not null check(char_length(inspection_reference) between 1 and 120),
  review_notes text not null check(char_length(review_notes) between 1 and 2000),
  package_count integer not null check(package_count>0),
  evidence jsonb not null check(jsonb_typeof(evidence)='object'),
  created_at timestamptz not null default clock_timestamp(),
  unique(actor_user_id,request_id)
);
alter table app_private.fulfillment_package_quality_events enable row level security;
revoke all on app_private.fulfillment_package_quality_events from public,anon,authenticated,service_role;
create trigger protect_fulfillment_package_quality_events before update or delete
  on app_private.fulfillment_package_quality_events for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.require_fulfillment_package_reviewer(p_owner uuid,p_custodian uuid,p_location uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_package_receiver(p_owner,p_custodian,p_location);
begin
  if not app_private.can_work_fulfillment_location(actor,p_location,array['manager']) then
    raise exception 'fulfillment_quality_manager_required' using errcode='42501';
  end if;
  return actor;
end $$;
revoke all on function app_private.require_fulfillment_package_reviewer(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function public.review_fulfillment_package_quality(p_owner uuid,p_custodian uuid,p_location uuid,
  p_receipt uuid,p_expected_updated_at timestamptz,p_data jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  receipt app_private.fulfillment_package_receipts; batch public.batches;
  decision_value text; reference_value text; notes text; reviewed_count integer;
  payload jsonb; previous jsonb; result jsonb; event_id uuid:=gen_random_uuid(); next_status text; quantity integer:=0;
begin
  if p_expected_updated_at is null or not isfinite(p_expected_updated_at) or
    p_data is null or jsonb_typeof(p_data)<>'object' or
    not(p_data ?& array['decision','inspection_reference','review_notes','package_count','identity_checked','condition_checked','expiry_checked']) or
    p_data-array['decision','inspection_reference','review_notes','package_count','identity_checked','condition_checked','expiry_checked']<>'{}'::jsonb then
    raise exception 'fulfillment_quality_input_invalid' using errcode='22023'; end if;
  if jsonb_typeof(p_data->'decision')<>'string' or p_data->>'decision' not in ('release','hold') or
    jsonb_typeof(p_data->'inspection_reference')<>'string' or jsonb_typeof(p_data->'review_notes')<>'string' or
    jsonb_typeof(p_data->'package_count')<>'number' or p_data->>'package_count' !~ '^[1-9][0-9]{0,9}$' or
    jsonb_typeof(p_data->'identity_checked')<>'boolean' or jsonb_typeof(p_data->'condition_checked')<>'boolean' or
    jsonb_typeof(p_data->'expiry_checked')<>'boolean' then
    raise exception 'fulfillment_quality_input_invalid' using errcode='22023'; end if;
  if (p_data->>'package_count')::numeric>2147483647 then
    raise exception 'fulfillment_quality_input_invalid' using errcode='22023'; end if;
  decision_value:=p_data->>'decision'; reference_value:=btrim(p_data->>'inspection_reference'); notes:=btrim(p_data->>'review_notes');
  reviewed_count:=(p_data->>'package_count')::integer;
  if char_length(reference_value) not between 1 and 120 or reference_value ~ '[[:cntrl:]]' or char_length(notes) not between 1 and 2000 then
    raise exception 'fulfillment_quality_input_invalid' using errcode='22023'; end if;
  if decision_value='release' and not ((p_data->>'identity_checked')::boolean and
    (p_data->>'condition_checked')::boolean and (p_data->>'expiry_checked')::boolean) then
    raise exception 'fulfillment_quality_attestation_required' using errcode='23514'; end if;
  payload:=jsonb_build_object('owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,
    'receipt_id',p_receipt,'expected_updated_at',p_expected_updated_at,'review',
    p_data||jsonb_build_object('inspection_reference',reference_value,'review_notes',notes));
  previous:=app_private.begin_fulfillment_access_request(actor,p_request,'review_package_quality',payload);
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  -- Replays describe the original event, not permission to re-release a hold or
  -- to claim that the original quantity is still available after later orders.
  if previous is not null then return previous||'{"replayed":true}'::jsonb; end if;
  select * into receipt from app_private.fulfillment_package_receipts where id=p_receipt and owner_tenant_id=p_owner
    and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
  if not found then raise exception 'fulfillment_quality_receipt_unavailable' using errcode='23514'; end if;
  select * into batch from public.batches where id=receipt.batch_id for update;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if exists(select 1 from app_private.fulfillment_package_quality_events where receipt_id=p_receipt) then
    raise exception 'fulfillment_quality_already_reviewed' using errcode='23505'; end if;
  if batch.updated_at is distinct from p_expected_updated_at then
    raise exception 'fulfillment_quality_batch_changed' using errcode='40001'; end if;
  if batch.tenant_id<>p_owner or batch.variant_id is distinct from receipt.variant_id or batch.deleted_at is not null or
    batch.status<>'quarantined' or batch.quantity_available<>0 or batch.quantity_received<>receipt.package_count or
    reviewed_count<>receipt.package_count then
    raise exception 'fulfillment_quality_initial_receipt_required' using errcode='23514'; end if;
  if exists(select 1 from public.fulfillment_stock_ledger where batch_id=batch.id) or
    exists(select 1 from public.fulfillment_stock_balances where batch_id=batch.id) or
    exists(select 1 from public.order_inventory_reservations where batch_id=batch.id) then
    raise exception 'fulfillment_quality_stock_already_used' using errcode='23514'; end if;
  if decision_value='release' then
    -- Match purchasing's strictly-future expiry rule. Unknown expiry is not a
    -- silent non-expiring policy and cannot be fabricated or overridden here.
    if batch.expires_at is null or batch.expires_at<=current_date or receipt.expired_at_receipt then
      raise exception 'fulfillment_quality_expiry_required' using errcode='23514'; end if;
    perform 1 from public.product_variants v join public.products p on p.id=v.product_id
      join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id
      where v.id=receipt.variant_id and p.id=batch.product_id and p.tenant_id=p_owner and v.tenant_id=p_owner
        and v.deleted_at is null and p.deleted_at is null and v.status in ('active','hidden') and p.status in ('active','draft')
        and vp.units_per_pack=receipt.units_per_pack and v.sku=receipt.sku for share of v,p;
    if not found then raise exception 'fulfillment_quality_pack_unavailable' using errcode='23514'; end if;
    next_status:='available'; quantity:=receipt.package_count;
  else next_status:='held'; end if;
  update public.batches set status=next_status,quantity_available=quantity,updated_at=clock_timestamp() where id=batch.id;
  if decision_value='release' then
    perform app_private.apply_fulfillment_stock_delta(p_owner,p_custodian,p_location,batch.id,quantity,
      'opening_balance','batch',batch.id,p_request,actor);
  end if;
  result:=jsonb_build_object('quality_event_id',event_id,'receipt_id',p_receipt,'batch_id',batch.id,
    'owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,'variant_id',receipt.variant_id,
    'sku',receipt.sku,'units_per_pack',receipt.units_per_pack,'package_count',receipt.package_count,'item_count',receipt.item_count,
    'decision',decision_value,'batch_status_at_review',next_status,'quantity_available_at_review',quantity,
    'source_quantity_at_review',quantity,'inspection_reference',reference_value,'review_notes',notes,'replayed',false);
  insert into app_private.fulfillment_package_quality_events(id,receipt_id,batch_id,actor_user_id,request_id,decision,
    inspection_reference,review_notes,package_count,evidence)
    values(event_id,p_receipt,batch.id,actor,p_request,decision_value,reference_value,notes,receipt.package_count,
      jsonb_build_object('before_batch',to_jsonb(batch),'review',payload->'review','result',result));
  perform app_private.finish_fulfillment_access_request(actor,p_request,'review_package_quality',payload,result);
  return result;
end $$;
revoke all on function public.review_fulfillment_package_quality(uuid,uuid,uuid,uuid,timestamptz,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.review_fulfillment_package_quality(uuid,uuid,uuid,uuid,timestamptz,jsonb,uuid) to authenticated;

create function public.read_fulfillment_package_quality(p_owner uuid,p_custodian uuid,p_location uuid,p_receipt uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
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
    'supplier_lot_number',receipt.supplier_lot_number,'receiving_reference',receipt.receiving_reference,
    'manufactured_at',receipt.manufactured_at,'expires_at',receipt.expires_at,'condition_notes',receipt.condition_notes,
    'batch_updated_at',batch.updated_at,'current_batch_status',batch.status,'current_batch_quantity_available',batch.quantity_available,
    'current_source_quantity',coalesce((select quantity_on_hand from public.fulfillment_stock_balances
      where stock_owner_tenant_id=p_owner and custodian_provider_id is not distinct from p_custodian and location_id=p_location and batch_id=batch.id),0),
    'review',case when event.id is null then null else jsonb_build_object('quality_event_id',event.id,'decision',event.decision,
      'inspection_reference',event.inspection_reference,'review_notes',event.review_notes,'actor_user_id',event.actor_user_id,
      'reviewed_at',event.created_at) end);
end $$;
revoke all on function public.read_fulfillment_package_quality(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_package_quality(uuid,uuid,uuid,uuid) to authenticated;
commit;
