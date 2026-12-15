-- LOCAL ONLY. New exact hosted approval/backup/compatibility review required.
-- Durable whole-batch physical-work protection and untouched-only cancellation.
-- No completion of held work, output quality release, automatic expiry or UI.
begin;
create table app_private.fulfillment_repack_work (
  id uuid primary key,
  owner_tenant_id uuid not null references public.tenants(id) on delete restrict,
  custodian_provider_id uuid references public.fulfillment_provider_accounts(id) on delete restrict,
  location_id uuid not null references public.fulfillment_locations(id) on delete restrict,
  source_batch_id uuid not null references public.batches(id) on delete restrict,
  source_receipt_id uuid not null references app_private.fulfillment_package_receipts(id) on delete restrict,
  created_by uuid not null references auth.users(id) on delete restrict,
  stage_request_id uuid not null,
  operation_reference text not null check(char_length(operation_reference) between 1 and 120),
  notes text not null check(char_length(notes) between 1 and 2000),
  plan_at_stage jsonb not null check(jsonb_typeof(plan_at_stage)='object'),
  held_batch_updated_at timestamptz not null,
  source_balance_version integer not null check(source_balance_version>0),
  source_quantity integer not null check(source_quantity>0),
  status text not null default 'staged' check(status in ('staged','cancelled')),
  version integer not null default 1 check(version>0),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique(owner_tenant_id,operation_reference),
  unique(created_by,stage_request_id)
);
create unique index fulfillment_repack_one_active_work on app_private.fulfillment_repack_work(source_batch_id) where status='staged';
create table app_private.fulfillment_repack_work_events (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references app_private.fulfillment_repack_work(id) on delete restrict,
  event_type text not null check(event_type in ('staged','cancelled_untouched')),
  to_version integer not null check(to_version>0),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  request_id uuid not null,
  evidence jsonb not null check(jsonb_typeof(evidence)='object'),
  created_at timestamptz not null default clock_timestamp(),
  unique(work_id,to_version),unique(actor_user_id,request_id)
);
alter table app_private.fulfillment_repack_work enable row level security;
alter table app_private.fulfillment_repack_work_events enable row level security;
revoke all on app_private.fulfillment_repack_work,app_private.fulfillment_repack_work_events from public,anon,authenticated,service_role;
create trigger protect_fulfillment_repack_work_events before update or delete on app_private.fulfillment_repack_work_events
  for each row execute function app_private.reject_fulfillment_immutable_change();
create function app_private.guard_fulfillment_repack_work_projection()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then raise exception 'fulfillment_repack_work_immutable' using errcode='42501'; end if;
  if (new.id,new.owner_tenant_id,new.custodian_provider_id,new.location_id,new.source_batch_id,new.source_receipt_id,new.created_by,
    new.stage_request_id,new.operation_reference,new.notes,new.plan_at_stage,new.held_batch_updated_at,new.source_balance_version,new.source_quantity,new.created_at)
    is distinct from
    (old.id,old.owner_tenant_id,old.custodian_provider_id,old.location_id,old.source_batch_id,old.source_receipt_id,old.created_by,
    old.stage_request_id,old.operation_reference,old.notes,old.plan_at_stage,old.held_batch_updated_at,old.source_balance_version,old.source_quantity,old.created_at) or
    old.status<>'staged' or new.status<>'cancelled' or new.version<>old.version+1 then
    raise exception 'fulfillment_repack_work_immutable' using errcode='42501'; end if;
  new.updated_at:=clock_timestamp();return new;
end $$;
revoke all on function app_private.guard_fulfillment_repack_work_projection() from public,anon,authenticated,service_role;
create trigger guard_fulfillment_repack_work_projection before update or delete on app_private.fulfillment_repack_work
  for each row execute function app_private.guard_fulfillment_repack_work_projection();

create function app_private.guard_fulfillment_repack_work_stock()
returns trigger language plpgsql security definer set search_path='' as $$
declare old_batch uuid; new_batch uuid;
begin
  if tg_table_name='fulfillment_package_repack_events' then
    if exists(select 1 from app_private.fulfillment_repack_work where owner_tenant_id=new.owner_tenant_id and operation_reference=new.operation_reference) then
      raise exception 'fulfillment_repack_work_completion_unavailable' using errcode='23514'; end if;
    return new;
  end if;
  if tg_table_name='batches' then
    if exists(select 1 from app_private.fulfillment_repack_work where source_batch_id=old.id and status='staged') then
      if tg_op='DELETE' then raise exception 'fulfillment_repack_work_stock_held' using errcode='23514'; end if;
      if new.quantity_available<>old.quantity_available or new.quantity_received<>old.quantity_received or new.status not in ('held','recalled','expired') then
        raise exception 'fulfillment_repack_work_stock_held' using errcode='23514'; end if;
      -- A later hold/recall/metadata write, even an unchanged held status, makes
      -- untouched cancellation stale; a caller cannot retain the old timestamp.
      new.updated_at:=greatest(clock_timestamp(),old.updated_at+interval '1 microsecond');
    end if;
    if tg_op='DELETE' then return old; end if;return new;
  end if;
  if tg_op<>'INSERT' then old_batch:=old.batch_id; end if;
  if tg_op<>'DELETE' then new_batch:=new.batch_id; end if;
  -- Lock before checking work, including INSERT: checking only before a parent
  -- FK lock wait could miss a hold committed while the insert was waiting.
  perform 1 from public.batches where id=any(array[old_batch,new_batch]) order by id for share;
  if exists(select 1 from app_private.fulfillment_repack_work where source_batch_id=any(array[old_batch,new_batch]) and status='staged') then
    raise exception 'fulfillment_repack_work_stock_held' using errcode='23514'; end if;
  if tg_op='DELETE' then return old; end if;return new;
end $$;
revoke all on function app_private.guard_fulfillment_repack_work_stock() from public,anon,authenticated,service_role;
create trigger guard_fulfillment_repack_work_batch before update or delete on public.batches
  for each row execute function app_private.guard_fulfillment_repack_work_stock();
create trigger guard_fulfillment_repack_work_balance before insert or update or delete on public.fulfillment_stock_balances
  for each row execute function app_private.guard_fulfillment_repack_work_stock();
create trigger guard_fulfillment_repack_work_ledger before insert on public.fulfillment_stock_ledger
  for each row execute function app_private.guard_fulfillment_repack_work_stock();
create trigger guard_fulfillment_repack_work_reservation before insert or update or delete on public.order_inventory_reservations
  for each row execute function app_private.guard_fulfillment_repack_work_stock();
create trigger guard_fulfillment_repack_work_completion before insert on app_private.fulfillment_package_repack_events
  for each row execute function app_private.guard_fulfillment_repack_work_stock();

create function public.stage_fulfillment_repack_work(p_owner uuid,p_custodian uuid,p_location uuid,p_batch uuid,
  p_expected_updated_at timestamptz,p_expected_balance_version integer,p_data jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  batch public.batches; balance public.fulfillment_stock_balances;
  reference_value text; notes_value text; field text; normalized jsonb; payload jsonb; previous jsonb; preview jsonb; result jsonb; work uuid:=gen_random_uuid();
begin
  if p_batch is null or p_expected_updated_at is null or not isfinite(p_expected_updated_at) or p_expected_balance_version is null or p_expected_balance_version<1 or
    p_data is null or jsonb_typeof(p_data)<>'object' or not(p_data ?& array['package_count','target_size','target_count','operation_reference','notes','identity_checked','physical_work_not_started']) or
    p_data-array['package_count','target_size','target_count','operation_reference','notes','identity_checked','physical_work_not_started']<>'{}'::jsonb then
    raise exception 'fulfillment_repack_work_input_invalid' using errcode='22023'; end if;
  foreach field in array array['package_count','target_size','target_count'] loop
    if jsonb_typeof(p_data->field)<>'number' or p_data->>field !~ '^[1-9][0-9]{0,9}$' then raise exception 'fulfillment_repack_work_input_invalid' using errcode='22023'; end if;
    if (p_data->>field)::numeric>2147483647 then raise exception 'fulfillment_repack_work_input_invalid' using errcode='22023'; end if;
  end loop;
  foreach field in array array['identity_checked','physical_work_not_started'] loop
    if jsonb_typeof(p_data->field)<>'boolean' then raise exception 'fulfillment_repack_work_input_invalid' using errcode='22023'; end if;
    if not(p_data->>field)::boolean then raise exception 'fulfillment_repack_work_attestation_required' using errcode='23514'; end if;
  end loop;
  if jsonb_typeof(p_data->'operation_reference')<>'string' or jsonb_typeof(p_data->'notes')<>'string' then raise exception 'fulfillment_repack_work_input_invalid' using errcode='22023'; end if;
  reference_value:=upper(btrim(p_data->>'operation_reference'));notes_value:=btrim(p_data->>'notes');
  if char_length(reference_value) not between 1 and 120 or reference_value ~ '[[:cntrl:]]' or char_length(notes_value) not between 1 and 2000 then
    raise exception 'fulfillment_repack_work_input_invalid' using errcode='22023'; end if;
  normalized:=p_data||jsonb_build_object('operation_reference',reference_value,'notes',notes_value);
  payload:=jsonb_build_object('owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,'batch_id',p_batch,
    'expected_updated_at',p_expected_updated_at,'expected_balance_version',p_expected_balance_version,'work',normalized);
  previous:=app_private.begin_fulfillment_access_request(actor,p_request,'stage_repack_work',payload);
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if previous is not null then return previous||'{"replayed":true}'::jsonb; end if;
  perform pg_advisory_xact_lock(hashtextextended('repack-reference:'||p_owner::text||':'||reference_value,0));
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if exists(select 1 from app_private.fulfillment_repack_work where owner_tenant_id=p_owner and operation_reference=reference_value) or
    exists(select 1 from app_private.fulfillment_package_repack_events where owner_tenant_id=p_owner and operation_reference=reference_value) then
    raise exception 'fulfillment_repack_work_reference_exists' using errcode='23505'; end if;
  select * into batch from public.batches where id=p_batch and tenant_id=p_owner for update;
  perform 1 from public.fulfillment_stock_balances where batch_id=p_batch order by id for update;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  select * into balance from public.fulfillment_stock_balances where stock_owner_tenant_id=p_owner and custodian_provider_id is not distinct from p_custodian and location_id=p_location and batch_id=p_batch;
  if batch.id is null or balance.id is null then raise exception 'fulfillment_repack_insufficient_source' using errcode='23514'; end if;
  if batch.updated_at is distinct from p_expected_updated_at or balance.version<>p_expected_balance_version then raise exception 'fulfillment_repack_source_changed' using errcode='40001'; end if;
  if exists(select 1 from app_private.fulfillment_repack_work where source_batch_id=p_batch and status='staged') then
    raise exception 'fulfillment_repack_work_already_staged' using errcode='23505'; end if;
  if batch.quantity_available<>balance.quantity_on_hand or exists(select 1 from public.fulfillment_stock_balances where batch_id=p_batch and id<>balance.id and quantity_on_hand>0) then
    raise exception 'fulfillment_repack_work_single_source_required' using errcode='23514'; end if;
  if exists(select 1 from public.fulfillment_transfer_lines line join public.fulfillment_transfers transfer on transfer.id=line.transfer_id
    where line.batch_id=p_batch and transfer.status in ('requested','dispatched','exception')) then
    raise exception 'fulfillment_repack_work_transfer_pending' using errcode='23514'; end if;
  preview:=public.preview_fulfillment_package_repack(p_owner,p_custodian,p_location,p_batch,(p_data->>'package_count')::integer,(p_data->>'target_size')::integer,(p_data->>'target_count')::integer);
  update public.batches set status='held',updated_at=clock_timestamp() where id=p_batch returning * into batch;
  insert into app_private.fulfillment_repack_work(id,owner_tenant_id,custodian_provider_id,location_id,source_batch_id,source_receipt_id,created_by,stage_request_id,
    operation_reference,notes,plan_at_stage,held_batch_updated_at,source_balance_version,source_quantity)
    values(work,p_owner,p_custodian,p_location,p_batch,(preview->'source'->>'receipt_id')::uuid,actor,p_request,
      reference_value,notes_value,preview,batch.updated_at,balance.version,balance.quantity_on_hand);
  result:=jsonb_build_object('work_id',work,'status_at_stage','staged','version_at_stage',1,'source_batch_status_at_stage','held','hold_saved',true,'inventory_deducted',false,
    'owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,'source_batch_id',p_batch,'operation_reference',reference_value,
    'held_batch_updated_at',batch.updated_at,'balance_version_at_stage',balance.version,'full_batch_packages_held',balance.quantity_on_hand,'plan_at_stage',preview,'replayed',false);
  insert into app_private.fulfillment_repack_work_events(work_id,event_type,to_version,actor_user_id,request_id,evidence)
    values(work,'staged',1,actor,p_request,jsonb_build_object('input',normalized,'result',result));
  perform app_private.finish_fulfillment_access_request(actor,p_request,'stage_repack_work',payload,result);return result;
end $$;
revoke all on function public.stage_fulfillment_repack_work(uuid,uuid,uuid,uuid,timestamptz,integer,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.stage_fulfillment_repack_work(uuid,uuid,uuid,uuid,timestamptz,integer,jsonb,uuid) to authenticated;

create function public.cancel_untouched_fulfillment_repack_work(p_owner uuid,p_custodian uuid,p_location uuid,p_work uuid,p_expected_version integer,p_data jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  work app_private.fulfillment_repack_work; batch public.batches; balance public.fulfillment_stock_balances; payload jsonb; previous jsonb; result jsonb; field text;
begin
  if p_work is null or p_expected_version is null or p_expected_version<1 or p_data is null or jsonb_typeof(p_data)<>'object' or
    not(p_data ?& array['source_packages_counted','goods_untouched','identity_checked','condition_checked','inspection_reference','notes']) or
    p_data-array['source_packages_counted','goods_untouched','identity_checked','condition_checked','inspection_reference','notes']<>'{}'::jsonb then
    raise exception 'fulfillment_repack_work_input_invalid' using errcode='22023'; end if;
  if jsonb_typeof(p_data->'source_packages_counted')<>'number' or p_data->>'source_packages_counted' !~ '^[1-9][0-9]{0,9}$' then raise exception 'fulfillment_repack_work_input_invalid' using errcode='22023'; end if;
  if (p_data->>'source_packages_counted')::numeric>2147483647 then raise exception 'fulfillment_repack_work_input_invalid' using errcode='22023'; end if;
  foreach field in array array['goods_untouched','identity_checked','condition_checked'] loop
    if jsonb_typeof(p_data->field)<>'boolean' then raise exception 'fulfillment_repack_work_input_invalid' using errcode='22023'; end if;
    if not(p_data->>field)::boolean then raise exception 'fulfillment_repack_work_attestation_required' using errcode='23514'; end if;
  end loop;
  if jsonb_typeof(p_data->'inspection_reference')<>'string' or jsonb_typeof(p_data->'notes')<>'string' or
    char_length(btrim(p_data->>'inspection_reference')) not between 1 and 120 or (p_data->>'inspection_reference') ~ '[[:cntrl:]]' or
    char_length(btrim(p_data->>'notes')) not between 1 and 2000 then raise exception 'fulfillment_repack_work_input_invalid' using errcode='22023'; end if;
  p_data:=p_data||jsonb_build_object('inspection_reference',btrim(p_data->>'inspection_reference'),'notes',btrim(p_data->>'notes'));
  payload:=jsonb_build_object('owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,'work_id',p_work,'expected_version',p_expected_version,'review',p_data);
  previous:=app_private.begin_fulfillment_access_request(actor,p_request,'cancel_untouched_repack_work',payload);
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if previous is not null then return previous||'{"replayed":true}'::jsonb; end if;
  select * into work from app_private.fulfillment_repack_work where id=p_work and owner_tenant_id=p_owner and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
  if not found then raise exception 'fulfillment_repack_work_unavailable' using errcode='23514'; end if;
  select * into batch from public.batches where id=work.source_batch_id for update;
  select * into balance from public.fulfillment_stock_balances where stock_owner_tenant_id=p_owner and custodian_provider_id is not distinct from p_custodian and location_id=p_location and batch_id=batch.id for update;
  select * into work from app_private.fulfillment_repack_work where id=p_work for update;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if work.status<>'staged' then raise exception 'fulfillment_repack_work_not_staged' using errcode='23514'; end if;
  if work.version<>p_expected_version or batch.updated_at is distinct from work.held_batch_updated_at or balance.version is distinct from work.source_balance_version then
    raise exception 'fulfillment_repack_work_changed' using errcode='40001'; end if;
  if batch.status<>'held' or batch.quantity_available<>work.source_quantity or balance.quantity_on_hand is distinct from work.source_quantity or
    (p_data->>'source_packages_counted')::integer<>work.source_quantity or batch.deleted_at is not null or batch.expires_at is null or batch.expires_at<=current_date then
    raise exception 'fulfillment_repack_work_untouched_required' using errcode='23514'; end if;
  perform 1 from public.product_variants v join public.products p on p.id=v.product_id where v.id=batch.variant_id and p.id=batch.product_id
    and v.tenant_id=p_owner and p.tenant_id=p_owner and v.deleted_at is null and p.deleted_at is null and v.status in ('active','hidden') and p.status in ('active','draft') for share of v,p;
  if not found then raise exception 'fulfillment_repack_pack_unavailable' using errcode='23514'; end if;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  update app_private.fulfillment_repack_work set status='cancelled',version=version+1 where id=p_work;
  update public.batches set status='available',updated_at=clock_timestamp() where id=batch.id;
  result:=jsonb_build_object('work_id',p_work,'status_at_cancel','cancelled','version_at_cancel',work.version+1,'source_batch_status_at_cancel','available',
    'source_batch_id',batch.id,'source_quantity_at_cancel',work.source_quantity,'inventory_deducted',false,'replayed',false);
  insert into app_private.fulfillment_repack_work_events(work_id,event_type,to_version,actor_user_id,request_id,evidence)
    values(p_work,'cancelled_untouched',work.version+1,actor,p_request,jsonb_build_object('before_work',to_jsonb(work),'review',p_data,'result',result));
  perform app_private.finish_fulfillment_access_request(actor,p_request,'cancel_untouched_repack_work',payload,result);return result;
end $$;
revoke all on function public.cancel_untouched_fulfillment_repack_work(uuid,uuid,uuid,uuid,integer,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.cancel_untouched_fulfillment_repack_work(uuid,uuid,uuid,uuid,integer,jsonb,uuid) to authenticated;

create function public.read_fulfillment_repack_work(p_owner uuid,p_custodian uuid,p_location uuid,p_work uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  work app_private.fulfillment_repack_work; batch public.batches; balance public.fulfillment_stock_balances;
begin
  select * into work from app_private.fulfillment_repack_work where id=p_work and owner_tenant_id=p_owner and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
  if not found then raise exception 'fulfillment_repack_work_unavailable' using errcode='23514'; end if;
  select * into batch from public.batches where id=work.source_batch_id for share;
  select * into balance from public.fulfillment_stock_balances where stock_owner_tenant_id=p_owner and custodian_provider_id is not distinct from p_custodian and location_id=p_location and batch_id=batch.id for share;
  select * into work from app_private.fulfillment_repack_work where id=p_work for share;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  return jsonb_build_object('work_id',work.id,'status',work.status,'version',work.version,'created_by',work.created_by,'operation_reference',work.operation_reference,
    'owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,'source_batch_id',batch.id,'full_batch_packages_held_at_stage',work.source_quantity,
    'plan_at_stage',work.plan_at_stage,'current_batch_status',batch.status,'current_batch_quantity',batch.quantity_available,
    'current_batch_updated_at',batch.updated_at,'current_source_quantity',balance.quantity_on_hand,'current_balance_version',balance.version,
    'events',coalesce((select jsonb_agg(jsonb_build_object('event_id',e.id,'event_type',e.event_type,'version',e.to_version,'actor_user_id',e.actor_user_id,'created_at',e.created_at,'evidence',e.evidence) order by e.to_version)
      from app_private.fulfillment_repack_work_events e where e.work_id=work.id),'[]'::jsonb));
end $$;
revoke all on function public.read_fulfillment_repack_work(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_repack_work(uuid,uuid,uuid,uuid) to authenticated;
commit;
