-- LOCAL ONLY. Separate exact hosted authorization, backup and ACL review required.
-- Conservative whole-source recovery: consume once; outputs NEVER become available.
-- No shortages/write-offs, surplus creation, mixed lots, quality release or staff UI.
begin;
alter table app_private.fulfillment_repack_work drop constraint fulfillment_repack_work_status_check,
  add constraint fulfillment_repack_work_status_check check(status in ('staged','cancelled','completed','reconciled')),
  add column reconciled_event_id uuid unique references app_private.fulfillment_package_repack_events(id) deferrable initially deferred,
  add constraint fulfillment_repack_work_reconciled_binding check((status='reconciled')=(reconciled_event_id is not null));
alter table app_private.fulfillment_repack_work_events drop constraint fulfillment_repack_work_events_event_type_check,
  add constraint fulfillment_repack_work_events_event_type_check check(event_type in ('staged','cancelled_untouched','completed','exception_reported','reconciled'));
create or replace function app_private.guard_fulfillment_repack_work_projection()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then raise exception 'fulfillment_repack_work_immutable' using errcode='42501'; end if;
  if (new.id,new.owner_tenant_id,new.custodian_provider_id,new.location_id,new.source_batch_id,new.source_receipt_id,new.created_by,
    new.stage_request_id,new.operation_reference,new.notes,new.plan_at_stage,new.held_batch_updated_at,new.source_balance_version,new.source_quantity,new.created_at)
    is distinct from
    (old.id,old.owner_tenant_id,old.custodian_provider_id,old.location_id,old.source_batch_id,old.source_receipt_id,old.created_by,
    old.stage_request_id,old.operation_reference,old.notes,old.plan_at_stage,old.held_batch_updated_at,old.source_balance_version,old.source_quantity,old.created_at) or
    old.status<>'staged' or new.version<>old.version+1 then
    raise exception 'fulfillment_repack_work_immutable' using errcode='42501'; end if;
  -- A fresh version or new request cannot make a known exception untouched.
  if old.requires_reconciliation then
    if new.status<>'reconciled' or new.requires_reconciliation or new.reconciled_event_id is null or
      old.reconciled_event_id is not null or new.completed_event_id is distinct from old.completed_event_id or
      not exists(select 1 from app_private.fulfillment_repack_work_events e where e.work_id=old.id and e.event_type='reconciled'
        and e.to_version=new.version and e.evidence->'result'->'conversion'->>'repack_event_id'=new.reconciled_event_id::text) then
      raise exception 'fulfillment_repack_work_reconciliation_required' using errcode='23514'; end if;
    new.updated_at:=clock_timestamp();return new;
  end if;
  if new.reconciled_event_id is distinct from old.reconciled_event_id then
    raise exception 'fulfillment_repack_work_immutable' using errcode='42501'; end if;
  if new.status='staged' then
    if not new.requires_reconciliation or new.completed_event_id is distinct from old.completed_event_id or
      not exists(select 1 from app_private.fulfillment_repack_work_events e where e.work_id=old.id
        and e.event_type='exception_reported' and e.to_version=new.version) then
      raise exception 'fulfillment_repack_work_immutable' using errcode='42501'; end if;
  elsif new.status not in ('cancelled','completed') or new.requires_reconciliation or
    (new.status='cancelled' and new.completed_event_id is not null) or
    (new.status='completed' and new.completed_event_id is null) then
    raise exception 'fulfillment_repack_work_immutable' using errcode='42501'; end if;
  new.updated_at:=clock_timestamp();return new;
end $$;
revoke all on function app_private.guard_fulfillment_repack_work_projection() from public,anon,authenticated,service_role;


create or replace function app_private.verify_fulfillment_repack_work_exception()
returns trigger language plpgsql security definer set search_path='' as $$
declare work app_private.fulfillment_repack_work; event app_private.fulfillment_repack_work_events; target uuid;
begin
  if tg_table_name='fulfillment_repack_work_events' then
    if new.event_type<>'exception_reported' then return null; end if;target:=new.work_id;
  else target:=new.id; end if;
  select * into work from app_private.fulfillment_repack_work where id=target;
  select * into event from app_private.fulfillment_repack_work_events where work_id=target and event_type='exception_reported';
  if event.id is null then
    if work.requires_reconciliation or work.status='reconciled' then
      raise exception 'fulfillment_repack_work_exception_unbound' using errcode='23514'; end if;
  else
    if event.evidence->'result'->>'work_id' is distinct from work.id::text or
      event.evidence->'result'->>'version_at_report' is distinct from event.to_version::text or
      event.evidence->'result'->'requires_reconciliation' is distinct from 'true'::jsonb or
      (work.status='reconciled' and (work.requires_reconciliation or work.reconciled_event_id is null or work.version<>event.to_version+1)) or
      (work.status<>'reconciled' and (not work.requires_reconciliation or work.status<>'staged' or work.version<>event.to_version)) then
      raise exception 'fulfillment_repack_work_exception_unbound' using errcode='23514'; end if;
  end if;return null;
end $$;
revoke all on function app_private.verify_fulfillment_repack_work_exception() from public,anon,authenticated,service_role;

-- Reverse validation at commit includes the immutable incident, count audit,
-- conversion, conserved output genealogy and one exact source-consumption delta.
create function app_private.verify_fulfillment_repack_reconciliation()
returns trigger language plpgsql security definer set search_path='' as $$
declare work app_private.fulfillment_repack_work; event app_private.fulfillment_package_repack_events;
  audit app_private.fulfillment_repack_work_events; target uuid; expected_items bigint;
begin
  if tg_table_name='fulfillment_repack_work_events' then
    if new.event_type<>'reconciled' then return null; end if;target:=new.work_id;
  elsif tg_table_name='fulfillment_package_repack_events' then
    select id into target from app_private.fulfillment_repack_work where reconciled_event_id=new.id;
    if target is null then return null; end if;
  else target:=new.id; end if;
  select * into work from app_private.fulfillment_repack_work where id=target;
  if work.status<>'reconciled' then
    if exists(select 1 from app_private.fulfillment_repack_work_events where work_id=target and event_type='reconciled') then
      raise exception 'fulfillment_repack_reconciliation_unbound' using errcode='23514'; end if;
    return null;
  end if;
  select * into event from app_private.fulfillment_package_repack_events where id=work.reconciled_event_id;
  select * into audit from app_private.fulfillment_repack_work_events where work_id=work.id and event_type='reconciled' and to_version=work.version;
  select work.source_quantity::bigint*units_per_pack into expected_items from app_private.fulfillment_package_receipts where id=work.source_receipt_id;
  if event.id is null or audit.id is null or work.requires_reconciliation or
    event.owner_tenant_id<>work.owner_tenant_id or event.custodian_provider_id is distinct from work.custodian_provider_id or
    event.location_id<>work.location_id or event.source_batch_id<>work.source_batch_id or event.source_receipt_id<>work.source_receipt_id or
    event.operation_reference<>'RECONCILE-'||work.id::text or event.source_package_count<>work.source_quantity or event.item_count<>expected_items or
    event.actor_user_id<>audit.actor_user_id or event.request_id<>audit.request_id or
    event.evidence->>'work_id' is distinct from work.id::text or audit.evidence->'result'->'conversion' is distinct from event.evidence->'result' or
    not exists(select 1 from app_private.fulfillment_repack_work_events i where i.work_id=work.id and i.event_type='exception_reported'
      and i.id::text=event.evidence->'preview'->>'exception_event_id' and i.to_version=work.version-1) or
    (select sum(item_count) from app_private.fulfillment_package_repack_outputs where event_id=event.id) is distinct from expected_items or
    not exists(select 1 from public.batches where id=work.source_batch_id and quantity_available=0
      and status=event.evidence->'before_batch'->>'status') or
    not exists(select 1 from public.fulfillment_stock_balances where batch_id=work.source_batch_id and stock_owner_tenant_id=work.owner_tenant_id
      and custodian_provider_id is not distinct from work.custodian_provider_id and location_id=work.location_id and quantity_on_hand=0) or
    exists(select 1 from app_private.fulfillment_package_repack_outputs o join public.batches b on b.id=o.batch_id
      where o.event_id=event.id and (b.quantity_available<>0 or b.status not in ('held','recalled','expired') or b.quantity_received<>o.package_count
        or b.variant_id<>o.variant_id or b.tenant_id<>work.owner_tenant_id
        or not exists(select 1 from jsonb_array_elements(event.evidence->'result'->'outputs') x
          where x->>'batch_id'=b.id::text and x->>'variant_id'=o.variant_id::text and x->>'sku'=o.sku
            and (x->>'package_count')::integer=o.package_count and (x->>'units_per_pack')::integer=o.units_per_pack
            and x->>'status_at_repack'=b.status and (x->>'quantity_available_at_repack')::integer=0))) or
    not exists(select 1 from public.fulfillment_stock_ledger l where l.source_type='package_repack' and l.source_id=event.id
      and l.event_type='package_repack_consume' and l.batch_id=work.source_batch_id and l.stock_owner_tenant_id=work.owner_tenant_id
      and l.custodian_provider_id is not distinct from work.custodian_provider_id and l.location_id=work.location_id
      and l.quantity_delta=-work.source_quantity and l.request_id=event.request_id and l.actor_user_id=event.actor_user_id) then
    raise exception 'fulfillment_repack_reconciliation_unbound' using errcode='23514'; end if;
  return null;
end $$;
revoke all on function app_private.verify_fulfillment_repack_reconciliation() from public,anon,authenticated,service_role;
create constraint trigger verify_fulfillment_repack_reconciliation after insert or update on app_private.fulfillment_repack_work
  deferrable initially deferred for each row execute function app_private.verify_fulfillment_repack_reconciliation();
create constraint trigger verify_fulfillment_repack_reconciliation_audit after insert on app_private.fulfillment_repack_work_events
  deferrable initially deferred for each row execute function app_private.verify_fulfillment_repack_reconciliation();
create constraint trigger verify_fulfillment_repack_reconciliation_conversion after insert on app_private.fulfillment_package_repack_events
  deferrable initially deferred for each row execute function app_private.verify_fulfillment_repack_reconciliation();

-- Reserve this generated namespace for the exact bound recovery transaction.
-- Ordinary standalone/completion events keep their prior validation unchanged.
create function app_private.guard_fulfillment_repack_reconciliation_event()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.operation_reference like 'RECONCILE-%' and not exists(
    select 1 from app_private.fulfillment_repack_work w join app_private.fulfillment_repack_work_events a
      on a.work_id=w.id and a.event_type='reconciled' and a.to_version=w.version
    where w.status='reconciled' and w.reconciled_event_id=new.id and new.operation_reference='RECONCILE-'||w.id::text
      and w.owner_tenant_id=new.owner_tenant_id and w.custodian_provider_id is not distinct from new.custodian_provider_id
      and w.location_id=new.location_id and w.source_batch_id=new.source_batch_id and w.source_receipt_id=new.source_receipt_id
      and w.source_quantity=new.source_package_count and a.actor_user_id=new.actor_user_id and a.request_id=new.request_id
      and a.evidence->'result'->'conversion'=new.evidence->'result') then
    raise exception 'fulfillment_repack_reconciliation_unbound' using errcode='23514'; end if;
  return new;
end $$;
revoke all on function app_private.guard_fulfillment_repack_reconciliation_event() from public,anon,authenticated,service_role;
create trigger guard_fulfillment_repack_reconciliation_event before insert on app_private.fulfillment_package_repack_events
  for each row execute function app_private.guard_fulfillment_repack_reconciliation_event();

create function public.reconcile_fulfillment_repack_work(p_owner uuid,p_custodian uuid,p_location uuid,p_work uuid,
  p_expected_version integer,p_expected_updated_at timestamptz,p_expected_balance_version integer,p_data jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  work app_private.fulfillment_repack_work; batch public.batches; balance public.fulfillment_stock_balances;
  receipt app_private.fulfillment_package_receipts; field text; payload jsonb; previous jsonb; preview jsonb;
  result jsonb; conversion jsonb; outputs jsonb:='[]'; output jsonb; event_id uuid:=gen_random_uuid(); output_batch uuid;
  root_status text; output_status text; remaining integer; reference_value text;
begin
  if p_work is null or p_expected_version is null or p_expected_version<1 or p_expected_updated_at is null or
    not isfinite(p_expected_updated_at) or p_expected_balance_version is null or p_expected_balance_version<1 or p_data is null or
    jsonb_typeof(p_data)<>'object' or not(p_data ?& array['counts','all_contents_counted','identity_checked','lot_identity_checked','restrictions_acknowledged','inspection_reference','notes']) or
    p_data-array['counts','all_contents_counted','identity_checked','lot_identity_checked','restrictions_acknowledged','inspection_reference','notes']<>'{}'::jsonb then
    raise exception 'fulfillment_reconciliation_input_invalid' using errcode='22023'; end if;
  foreach field in array array['all_contents_counted','identity_checked','lot_identity_checked','restrictions_acknowledged'] loop
    if jsonb_typeof(p_data->field)<>'boolean' then raise exception 'fulfillment_reconciliation_input_invalid' using errcode='22023'; end if;
    if not(p_data->>field)::boolean then raise exception 'fulfillment_reconciliation_attestation_required' using errcode='23514'; end if;
  end loop;
  if jsonb_typeof(p_data->'inspection_reference')<>'string' or jsonb_typeof(p_data->'notes')<>'string' or
    char_length(btrim(p_data->>'inspection_reference')) not between 1 and 120 or (p_data->>'inspection_reference') ~ '[[:cntrl:]]' or
    char_length(btrim(p_data->>'notes')) not between 1 and 2000 then
    raise exception 'fulfillment_reconciliation_input_invalid' using errcode='22023'; end if;
  p_data:=p_data||jsonb_build_object('inspection_reference',btrim(p_data->>'inspection_reference'),'notes',btrim(p_data->>'notes'));
  payload:=jsonb_build_object('owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,'work_id',p_work,
    'expected_version',p_expected_version,'expected_updated_at',p_expected_updated_at,'expected_balance_version',p_expected_balance_version,'review',p_data);
  previous:=app_private.begin_fulfillment_access_request(actor,p_request,'reconcile_repack_work',payload);
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if previous is not null then return previous||'{"replayed":true}'::jsonb; end if;
  select * into work from app_private.fulfillment_repack_work where id=p_work and owner_tenant_id=p_owner
    and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
  if not found then raise exception 'fulfillment_repack_work_unavailable' using errcode='23514'; end if;
  reference_value:='RECONCILE-'||work.id::text;
  perform pg_advisory_xact_lock(hashtextextended('repack-reference:'||p_owner::text||':'||reference_value,0));
  select * into batch from public.batches where id=work.source_batch_id for update;
  perform 1 from public.fulfillment_stock_balances where batch_id=batch.id order by id for update;
  select * into balance from public.fulfillment_stock_balances where stock_owner_tenant_id=p_owner
    and custodian_provider_id is not distinct from p_custodian and location_id=p_location and batch_id=batch.id;
  select * into work from app_private.fulfillment_repack_work where id=p_work for update;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if work.status<>'staged' or not work.requires_reconciliation then raise exception 'fulfillment_reconciliation_exception_required' using errcode='23514'; end if;
  if work.version<>p_expected_version or batch.updated_at is distinct from p_expected_updated_at or
    balance.version is distinct from p_expected_balance_version then raise exception 'fulfillment_repack_work_changed' using errcode='40001'; end if;
  -- Call the actual read-only contract under the exclusive source locks. Never
  -- accept a browser preview as proof of current contents, identity or authority.
  preview:=public.preview_fulfillment_repack_reconciliation(p_owner,p_custodian,p_location,p_work,p_expected_version,p_data->'counts');
  select * into receipt from app_private.fulfillment_package_receipts where id=work.source_receipt_id;
  output_status:=preview->>'required_hold_status';
  -- Consume quantity, not the root's safety restriction. Even a generic held
  -- status stays held at zero; its immutable history must inform future QC.
  root_status:=batch.status;
  for output in select value from jsonb_array_elements(preview->'proposed_outputs') loop
    output_batch:=gen_random_uuid();
    outputs:=outputs||jsonb_build_array(output||jsonb_build_object('batch_id',output_batch,'internal_lot_number','REPACK-'||output_batch::text,
      'status_at_repack',output_status,'quantity_available_at_repack',0));
  end loop;
  conversion:=jsonb_build_object('repack_event_id',event_id,'owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,
    'source_batch_id',batch.id,'source_receipt_id',receipt.id,'product_id',batch.product_id,'source_sku',receipt.sku,'source_units_per_pack',receipt.units_per_pack,
    'source_package_count',work.source_quantity,'input_item_count',preview->'source'->'item_count','output_item_count',preview->'counted_item_count',
    'source_batch_quantity_available_at_repack',0,'source_quantity_available_at_repack',0,
    'supplier_lot_number',receipt.supplier_lot_number,'manufactured_at',receipt.manufactured_at,'expires_at',receipt.expires_at,
    'operation_reference',reference_value,'notes',p_data->>'notes','outputs',outputs,'replayed',false);
  result:=jsonb_build_object('work_id',work.id,'status_at_reconciliation','reconciled','version_at_reconciliation',work.version+1,
    'exception_event_id',preview->>'exception_event_id','requires_reconciliation',false,'reconciliation_saved',true,'inventory_deducted',true,
    'quality_released',false,'source_batch_status_at_reconciliation',root_status,'conversion',conversion,'replayed',false);
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  insert into app_private.fulfillment_repack_work_events(work_id,event_type,to_version,actor_user_id,request_id,evidence)
    values(work.id,'reconciled',work.version+1,actor,p_request,jsonb_build_object('before_work',to_jsonb(work),'review',p_data,'result',result));
  update app_private.fulfillment_repack_work set status='reconciled',version=version+1,requires_reconciliation=false,reconciled_event_id=event_id where id=work.id;
  update public.batches set quantity_available=0,status=root_status,updated_at=clock_timestamp() where id=batch.id;
  remaining:=app_private.apply_fulfillment_stock_delta(p_owner,p_custodian,p_location,batch.id,-work.source_quantity,
    'package_repack_consume','package_repack',event_id,p_request,actor);
  if remaining<>0 then raise exception 'fulfillment_reconciliation_source_changed' using errcode='23514'; end if;
  for output in select value from jsonb_array_elements(outputs) loop
    insert into public.batches(id,tenant_id,product_id,variant_id,lot_number,status,quantity_received,quantity_available,manufactured_at,expires_at)
      values((output->>'batch_id')::uuid,p_owner,batch.product_id,(output->>'variant_id')::uuid,output->>'internal_lot_number',output_status,
        (output->>'package_count')::integer,0,batch.manufactured_at,batch.expires_at);
  end loop;
  insert into app_private.fulfillment_package_repack_events(id,owner_tenant_id,custodian_provider_id,location_id,source_receipt_id,source_batch_id,
    actor_user_id,request_id,operation_reference,notes,source_package_count,item_count,evidence)
    values(event_id,p_owner,p_custodian,p_location,receipt.id,batch.id,actor,p_request,reference_value,p_data->>'notes',work.source_quantity,
      (preview->>'counted_item_count')::integer,jsonb_build_object('work_id',work.id,'before_batch',to_jsonb(batch),'preview',preview,'attestations',p_data,'result',conversion));
  for output in select value from jsonb_array_elements(outputs) loop
    insert into app_private.fulfillment_package_repack_outputs(batch_id,event_id,variant_id,sku,units_per_pack,package_count)
      values((output->>'batch_id')::uuid,event_id,(output->>'variant_id')::uuid,output->>'sku',(output->>'units_per_pack')::integer,(output->>'package_count')::integer);
  end loop;
  perform app_private.finish_fulfillment_access_request(actor,p_request,'reconcile_repack_work',payload,result);return result;
end $$;
revoke all on function public.reconcile_fulfillment_repack_work(uuid,uuid,uuid,uuid,integer,timestamptz,integer,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.reconcile_fulfillment_repack_work(uuid,uuid,uuid,uuid,integer,timestamptz,integer,jsonb,uuid) to authenticated;
commit;

