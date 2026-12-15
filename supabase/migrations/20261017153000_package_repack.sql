-- LOCAL ONLY: exact separate hosted approval, backup and contract review needed.
-- First saved scope: one originally received/released batch at its original
-- source. Outputs are new QUARANTINED lots, not a new receiving delivery or an
-- automatic quality release. No output-stock release path is shipped here.
-- Do not expose a staff completion UI until an exclusive physical-work staging
-- workflow is built: a preview does not stop orders during physical handling,
-- and a database rollback cannot undo a physical repack already performed.
begin;
alter table public.fulfillment_stock_ledger drop constraint fulfillment_stock_ledger_event_type_check,
  add constraint fulfillment_stock_ledger_event_type_check check(event_type in
    ('opening_balance','transfer_dispatch','transfer_receive','title_receive','return_receive','quarantine',
     'discrepancy_adjustment','pos_reserve','pos_release','bulk_order_reserve','bulk_order_release','package_repack_consume'));
alter table public.fulfillment_stock_ledger drop constraint fulfillment_stock_ledger_source_type_check,
  add constraint fulfillment_stock_ledger_source_type_check check(source_type in
    ('batch','transfer','return','reconciliation','pos_sale','bulk_buyer_order','package_repack'));

create table app_private.fulfillment_package_repack_events (
  id uuid primary key,
  owner_tenant_id uuid not null references public.tenants(id) on delete restrict,
  custodian_provider_id uuid references public.fulfillment_provider_accounts(id) on delete restrict,
  location_id uuid not null references public.fulfillment_locations(id) on delete restrict,
  source_receipt_id uuid not null references app_private.fulfillment_package_receipts(id) on delete restrict,
  source_batch_id uuid not null references public.batches(id) on delete restrict,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  request_id uuid not null,
  operation_reference text not null check(char_length(operation_reference) between 1 and 120),
  notes text not null check(char_length(notes) between 1 and 2000),
  source_package_count integer not null check(source_package_count>0),
  item_count integer not null check(item_count>0),
  evidence jsonb not null check(jsonb_typeof(evidence)='object'),
  created_at timestamptz not null default clock_timestamp(),
  unique(owner_tenant_id,operation_reference),
  unique(actor_user_id,request_id)
);
create table app_private.fulfillment_package_repack_outputs (
  batch_id uuid primary key references public.batches(id) on delete restrict,
  event_id uuid not null references app_private.fulfillment_package_repack_events(id) on delete restrict,
  variant_id uuid not null references app_private.fulfillment_variant_packs(variant_id) on delete restrict,
  sku text not null,
  units_per_pack integer not null check(units_per_pack in (1,6,10,12)),
  package_count integer not null check(package_count>0),
  item_count bigint generated always as (package_count::bigint*units_per_pack) stored,
  unique(event_id,units_per_pack)
);
alter table app_private.fulfillment_package_repack_events enable row level security;
alter table app_private.fulfillment_package_repack_outputs enable row level security;
revoke all on app_private.fulfillment_package_repack_events,app_private.fulfillment_package_repack_outputs from public,anon,authenticated,service_role;
create trigger protect_fulfillment_package_repack_events before update or delete on app_private.fulfillment_package_repack_events
  for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger protect_fulfillment_package_repack_outputs before update or delete on app_private.fulfillment_package_repack_outputs
  for each row execute function app_private.reject_fulfillment_immutable_change();

-- Derivative-lot quality release/hold propagation needs its own reviewed design.
-- Until that exists, no legacy initializer, reservation or direct stock/status
-- change may turn these outputs into sellable stock. Do not use a session flag
-- or caller-supplied "quality approved" field to bypass this boundary.
create function app_private.guard_fulfillment_repack_output()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='batches' then
    if exists(select 1 from app_private.fulfillment_package_repack_outputs where batch_id=old.id) then
      if tg_op='DELETE' then raise exception 'fulfillment_repack_output_immutable' using errcode='42501'; end if;
      if (new.id,new.tenant_id,new.product_id,new.variant_id,new.lot_number,new.manufactured_at,new.expires_at,new.quantity_received,new.deleted_at)
        is distinct from
        (old.id,old.tenant_id,old.product_id,old.variant_id,old.lot_number,old.manufactured_at,old.expires_at,old.quantity_received,old.deleted_at) then
        raise exception 'fulfillment_repack_output_immutable' using errcode='42501'; end if;
      if new.quantity_available<>0 or new.status not in ('quarantined','held','recalled','expired','depleted') then
        raise exception 'fulfillment_repack_output_release_unavailable' using errcode='23514'; end if;
    end if;
    if tg_op='DELETE' then return old; end if;
  elsif exists(select 1 from app_private.fulfillment_package_repack_outputs where batch_id=new.batch_id) then
    if tg_table_name='fulfillment_stock_ledger' or
      (tg_table_name='fulfillment_stock_balances' and (to_jsonb(new)->>'quantity_on_hand')::integer<>0) or
      (tg_table_name='order_inventory_reservations' and to_jsonb(new)->>'status' in ('reserved','allocated')) then
      raise exception 'fulfillment_repack_output_release_unavailable' using errcode='23514'; end if;
  end if;
  return new;
end $$;
revoke all on function app_private.guard_fulfillment_repack_output() from public,anon,authenticated,service_role;
create trigger guard_fulfillment_repack_output_batch before update or delete on public.batches
  for each row execute function app_private.guard_fulfillment_repack_output();
create trigger guard_fulfillment_repack_output_balance before insert or update on public.fulfillment_stock_balances
  for each row execute function app_private.guard_fulfillment_repack_output();
create trigger guard_fulfillment_repack_output_ledger before insert on public.fulfillment_stock_ledger
  for each row execute function app_private.guard_fulfillment_repack_output();
create trigger guard_fulfillment_repack_output_reservation before insert or update on public.order_inventory_reservations
  for each row execute function app_private.guard_fulfillment_repack_output();

create function public.repack_fulfillment_product_packages(p_owner uuid,p_custodian uuid,p_location uuid,p_batch uuid,
  p_expected_updated_at timestamptz,p_expected_balance_version integer,p_data jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  batch public.batches; balance public.fulfillment_stock_balances;
  reference_value text; notes_value text; field text; packages integer; target_size integer; target_count integer;
  payload jsonb; previous jsonb; preview jsonb; result jsonb; output jsonb;
  event_id uuid:=gen_random_uuid(); output_batch uuid; outputs jsonb:='[]'; source_quantity integer;
begin
  if p_batch is null or p_expected_updated_at is null or not isfinite(p_expected_updated_at) or
    p_expected_balance_version is null or p_expected_balance_version<1 or p_data is null or jsonb_typeof(p_data)<>'object' or
    not(p_data ?& array['package_count','target_size','target_count','operation_reference','notes','physically_repacked','identity_checked','condition_checked','expiry_checked']) or
    p_data-array['package_count','target_size','target_count','operation_reference','notes','physically_repacked','identity_checked','condition_checked','expiry_checked']<>'{}'::jsonb then
    raise exception 'fulfillment_repack_input_invalid' using errcode='22023'; end if;
  foreach field in array array['package_count','target_size','target_count'] loop
    if jsonb_typeof(p_data->field)<>'number' or p_data->>field !~ '^[1-9][0-9]{0,9}$' then
      raise exception 'fulfillment_repack_input_invalid' using errcode='22023'; end if;
    if (p_data->>field)::numeric>2147483647 then raise exception 'fulfillment_repack_input_invalid' using errcode='22023'; end if;
  end loop;
  foreach field in array array['physically_repacked','identity_checked','condition_checked','expiry_checked'] loop
    if jsonb_typeof(p_data->field)<>'boolean' then raise exception 'fulfillment_repack_input_invalid' using errcode='22023'; end if;
    if not(p_data->>field)::boolean then raise exception 'fulfillment_repack_attestation_required' using errcode='23514'; end if;
  end loop;
  if jsonb_typeof(p_data->'operation_reference')<>'string' or jsonb_typeof(p_data->'notes')<>'string' then
    raise exception 'fulfillment_repack_input_invalid' using errcode='22023'; end if;
  reference_value:=upper(btrim(p_data->>'operation_reference')); notes_value:=btrim(p_data->>'notes');
  if char_length(reference_value) not between 1 and 120 or reference_value ~ '[[:cntrl:]]' or char_length(notes_value) not between 1 and 2000 then
    raise exception 'fulfillment_repack_input_invalid' using errcode='22023'; end if;
  packages:=(p_data->>'package_count')::integer;target_size:=(p_data->>'target_size')::integer;target_count:=(p_data->>'target_count')::integer;
  payload:=jsonb_build_object('owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,
    'batch_id',p_batch,'expected_updated_at',p_expected_updated_at,'expected_balance_version',p_expected_balance_version,
    'repack',p_data||jsonb_build_object('operation_reference',reference_value,'notes',notes_value));
  previous:=app_private.begin_fulfillment_access_request(actor,p_request,'repack_product_packages',payload);
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if previous is not null then return previous||'{"replayed":true}'::jsonb; end if;
  perform pg_advisory_xact_lock(hashtextextended('repack-reference:'||p_owner::text||':'||reference_value,0));
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if exists(select 1 from app_private.fulfillment_package_repack_events where owner_tenant_id=p_owner and operation_reference=reference_value) then
    raise exception 'fulfillment_repack_reference_exists' using errcode='23505'; end if;
  select * into batch from public.batches where id=p_batch and tenant_id=p_owner for update;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if batch.id is null then raise exception 'fulfillment_repack_original_receipt_required' using errcode='23514'; end if;
  if batch.updated_at is distinct from p_expected_updated_at then raise exception 'fulfillment_repack_source_changed' using errcode='40001'; end if;
  select * into balance from public.fulfillment_stock_balances where stock_owner_tenant_id=p_owner
    and custodian_provider_id is not distinct from p_custodian and location_id=p_location and batch_id=p_batch for update;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if balance.id is null then raise exception 'fulfillment_repack_insufficient_source' using errcode='23514'; end if;
  if balance.version<>p_expected_balance_version then raise exception 'fulfillment_repack_source_changed' using errcode='40001'; end if;
  -- Do not trust caller-supplied source/product/lot/output identities. Recompute
  -- under the same exclusive source locks and existing variant/authority guards.
  preview:=public.preview_fulfillment_package_repack(p_owner,p_custodian,p_location,p_batch,packages,target_size,target_count);
  update public.batches set quantity_available=quantity_available-packages,updated_at=clock_timestamp() where id=p_batch;
  source_quantity:=app_private.apply_fulfillment_stock_delta(p_owner,p_custodian,p_location,p_batch,-packages,
    'package_repack_consume','package_repack',event_id,p_request,actor);
  for output in select value from jsonb_array_elements(preview->'outputs') loop
    output_batch:=gen_random_uuid();
    insert into public.batches(id,tenant_id,product_id,variant_id,lot_number,status,quantity_received,quantity_available,manufactured_at,expires_at)
      values(output_batch,p_owner,batch.product_id,(output->>'variant_id')::uuid,'REPACK-'||output_batch::text,'quarantined',
        (output->>'package_count')::integer,0,batch.manufactured_at,batch.expires_at);
    outputs:=outputs||jsonb_build_array(output||jsonb_build_object('batch_id',output_batch,'internal_lot_number','REPACK-'||output_batch::text,
      'item_count',(output->>'package_count')::bigint*(output->>'units_per_pack')::integer,
      'status_at_repack','quarantined','quantity_available_at_repack',0));
  end loop;
  result:=jsonb_build_object('repack_event_id',event_id,'owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,
    'source_batch_id',p_batch,'source_receipt_id',preview->'source'->>'receipt_id','product_id',batch.product_id,
    'source_sku',preview->'source'->>'sku','source_units_per_pack',preview->'source'->'units_per_pack','source_package_count',packages,
    'input_item_count',preview->'input_item_count','output_item_count',preview->'output_item_count',
    'source_batch_quantity_available_at_repack',batch.quantity_available-packages,'source_quantity_available_at_repack',source_quantity,
    'supplier_lot_number',preview->'source'->>'supplier_lot_number','manufactured_at',batch.manufactured_at,'expires_at',batch.expires_at,
    'operation_reference',reference_value,'notes',notes_value,'outputs',outputs,'replayed',false);
  insert into app_private.fulfillment_package_repack_events(id,owner_tenant_id,custodian_provider_id,location_id,source_receipt_id,source_batch_id,
    actor_user_id,request_id,operation_reference,notes,source_package_count,item_count,evidence)
    values(event_id,p_owner,p_custodian,p_location,(preview->'source'->>'receipt_id')::uuid,p_batch,actor,p_request,reference_value,notes_value,
      packages,(preview->>'input_item_count')::integer,jsonb_build_object('before_batch',to_jsonb(batch),'preview',preview,'attestations',p_data,'result',result));
  for output in select value from jsonb_array_elements(outputs) loop
    insert into app_private.fulfillment_package_repack_outputs(batch_id,event_id,variant_id,sku,units_per_pack,package_count)
      values((output->>'batch_id')::uuid,event_id,(output->>'variant_id')::uuid,output->>'sku',(output->>'units_per_pack')::integer,(output->>'package_count')::integer);
  end loop;
  perform app_private.finish_fulfillment_access_request(actor,p_request,'repack_product_packages',payload,result);
  return result;
end $$;
revoke all on function public.repack_fulfillment_product_packages(uuid,uuid,uuid,uuid,timestamptz,integer,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.repack_fulfillment_product_packages(uuid,uuid,uuid,uuid,timestamptz,integer,jsonb,uuid) to authenticated;

create function public.read_fulfillment_package_repack(p_owner uuid,p_custodian uuid,p_location uuid,p_event uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  event app_private.fulfillment_package_repack_events;
begin
  select * into event from app_private.fulfillment_package_repack_events where id=p_event and owner_tenant_id=p_owner
    and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
  if not found then raise exception 'fulfillment_repack_event_unavailable' using errcode='23514'; end if;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  return jsonb_build_object('repack_event_id',event.id,'actor_user_id',event.actor_user_id,'created_at',event.created_at,
    'result_at_repack',event.evidence->'result');
end $$;
revoke all on function public.read_fulfillment_package_repack(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_package_repack(uuid,uuid,uuid,uuid) to authenticated;
commit;
