-- LOCAL ONLY. New exact hosted authorization, backup and contract review needed.
-- Complete one unchanged staged original lot. Outputs remain quarantined.
-- Opened/changed work reconciliation and produced-lot release are NOT enabled.
begin;
alter table app_private.fulfillment_repack_work drop constraint fulfillment_repack_work_status_check,
  add constraint fulfillment_repack_work_status_check check(status in ('staged','cancelled','completed')),
  add column completed_event_id uuid unique references app_private.fulfillment_package_repack_events(id) deferrable initially deferred,
  add constraint fulfillment_repack_work_completed_binding check((status='completed')=(completed_event_id is not null));
alter table app_private.fulfillment_repack_work_events drop constraint fulfillment_repack_work_events_event_type_check,
  add constraint fulfillment_repack_work_events_event_type_check check(event_type in ('staged','cancelled_untouched','completed'));

create or replace function app_private.guard_fulfillment_repack_work_projection()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then raise exception 'fulfillment_repack_work_immutable' using errcode='42501'; end if;
  if (new.id,new.owner_tenant_id,new.custodian_provider_id,new.location_id,new.source_batch_id,new.source_receipt_id,new.created_by,
    new.stage_request_id,new.operation_reference,new.notes,new.plan_at_stage,new.held_batch_updated_at,new.source_balance_version,new.source_quantity,new.created_at)
    is distinct from
    (old.id,old.owner_tenant_id,old.custodian_provider_id,old.location_id,old.source_batch_id,old.source_receipt_id,old.created_by,
    old.stage_request_id,old.operation_reference,old.notes,old.plan_at_stage,old.held_batch_updated_at,old.source_balance_version,old.source_quantity,old.created_at) or
    old.status<>'staged' or new.status not in ('cancelled','completed') or new.version<>old.version+1 or
    (new.status='cancelled' and new.completed_event_id is not null) or
    (new.status='completed' and new.completed_event_id is null) then
    raise exception 'fulfillment_repack_work_immutable' using errcode='42501'; end if;
  new.updated_at:=clock_timestamp();return new;
end $$;
revoke all on function app_private.guard_fulfillment_repack_work_projection() from public,anon,authenticated,service_role;

-- The deferred work->event FK permits closing protection inside the exclusively
-- locked transaction, not an unbound terminal state at commit. Only the exact
-- bound event and immutable completion audit may reuse a staged work reference.
create function app_private.guard_fulfillment_repack_work_completion_event()
returns trigger language plpgsql security definer set search_path='' as $$
declare work app_private.fulfillment_repack_work;
begin
  select * into work from app_private.fulfillment_repack_work
    where owner_tenant_id=new.owner_tenant_id and operation_reference=new.operation_reference;
  if found then
    if work.status<>'completed' or work.completed_event_id is distinct from new.id or
      work.source_batch_id<>new.source_batch_id or work.source_receipt_id<>new.source_receipt_id or
      work.location_id<>new.location_id or work.custodian_provider_id is distinct from new.custodian_provider_id or
      new.source_package_count<>(work.plan_at_stage->'source'->>'package_count')::integer or
      new.item_count<>(work.plan_at_stage->>'input_item_count')::integer or
      new.evidence->>'work_id' is distinct from work.id::text or
      not exists(select 1 from app_private.fulfillment_repack_work_events e where e.work_id=work.id and e.event_type='completed'
        and e.to_version=work.version and e.actor_user_id=new.actor_user_id and e.request_id=new.request_id
        and e.evidence->'result'->'conversion'=new.evidence->'result') then
      raise exception 'fulfillment_repack_work_completion_unavailable' using errcode='23514'; end if;
  end if;
  return new;
end $$;
revoke all on function app_private.guard_fulfillment_repack_work_completion_event() from public,anon,authenticated,service_role;
drop trigger guard_fulfillment_repack_work_completion on app_private.fulfillment_package_repack_events;
create trigger guard_fulfillment_repack_work_completion before insert on app_private.fulfillment_package_repack_events
  for each row execute function app_private.guard_fulfillment_repack_work_completion_event();

-- Check the reverse binding at commit too: pointing at some older, otherwise
-- valid event cannot manufacture completed work without its exact audit.
create function app_private.verify_fulfillment_repack_work_completion()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status='completed' and not exists(
    select 1 from app_private.fulfillment_package_repack_events e
    join app_private.fulfillment_repack_work_events a on a.work_id=new.id and a.event_type='completed' and a.to_version=new.version
      and a.actor_user_id=e.actor_user_id and a.request_id=e.request_id
    where e.id=new.completed_event_id and e.owner_tenant_id=new.owner_tenant_id
      and e.custodian_provider_id is not distinct from new.custodian_provider_id and e.location_id=new.location_id
      and e.source_batch_id=new.source_batch_id and e.source_receipt_id=new.source_receipt_id and e.operation_reference=new.operation_reference
      and e.source_package_count=(new.plan_at_stage->'source'->>'package_count')::integer
      and e.item_count=(new.plan_at_stage->>'input_item_count')::integer and e.evidence->>'work_id'=new.id::text
      and a.evidence->'result'->'conversion'=e.evidence->'result') then
    raise exception 'fulfillment_repack_work_completion_unbound' using errcode='23514'; end if;
  return null;
end $$;
revoke all on function app_private.verify_fulfillment_repack_work_completion() from public,anon,authenticated,service_role;
create constraint trigger verify_fulfillment_repack_work_completion after insert or update on app_private.fulfillment_repack_work
  deferrable initially deferred for each row execute function app_private.verify_fulfillment_repack_work_completion();

create function public.complete_fulfillment_repack_work(p_owner uuid,p_custodian uuid,p_location uuid,p_work uuid,
  p_expected_version integer,p_data jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  work app_private.fulfillment_repack_work; batch public.batches; balance public.fulfillment_stock_balances;
  receipt app_private.fulfillment_package_receipts;
  payload jsonb; previous jsonb; result jsonb; conversion jsonb; output jsonb; outputs jsonb:='[]'; expected_counts jsonb;
  field text; event_id uuid:=gen_random_uuid(); output_batch uuid; packages integer; remaining integer;
  contents bigint; output_contents bigint:=0; source_quantity integer; source_status text;
begin
  if p_work is null or p_expected_version is null or p_expected_version<1 or p_data is null or jsonb_typeof(p_data)<>'object' or
    not(p_data ?& array['remaining_source_packages_counted','outputs_counted','physically_repacked','remaining_packages_untouched',
      'identity_checked','condition_checked','expiry_checked','inspection_reference','notes']) or
    p_data-array['remaining_source_packages_counted','outputs_counted','physically_repacked','remaining_packages_untouched',
      'identity_checked','condition_checked','expiry_checked','inspection_reference','notes']<>'{}'::jsonb then
    raise exception 'fulfillment_repack_work_input_invalid' using errcode='22023'; end if;
  if jsonb_typeof(p_data->'remaining_source_packages_counted')<>'number' or
    p_data->>'remaining_source_packages_counted' !~ '^(0|[1-9][0-9]{0,9})$' then
    raise exception 'fulfillment_repack_work_input_invalid' using errcode='22023'; end if;
  if (p_data->>'remaining_source_packages_counted')::numeric>2147483647 or jsonb_typeof(p_data->'outputs_counted')<>'array' then
    raise exception 'fulfillment_repack_work_input_invalid' using errcode='22023'; end if;
  foreach field in array array['physically_repacked','remaining_packages_untouched','identity_checked','condition_checked','expiry_checked'] loop
    if jsonb_typeof(p_data->field)<>'boolean' then raise exception 'fulfillment_repack_work_input_invalid' using errcode='22023'; end if;
    if not(p_data->>field)::boolean then raise exception 'fulfillment_repack_work_attestation_required' using errcode='23514'; end if;
  end loop;
  if jsonb_typeof(p_data->'inspection_reference')<>'string' or jsonb_typeof(p_data->'notes')<>'string' or
    char_length(btrim(p_data->>'inspection_reference')) not between 1 and 120 or (p_data->>'inspection_reference') ~ '[[:cntrl:]]' or
    char_length(btrim(p_data->>'notes')) not between 1 and 2000 then
    raise exception 'fulfillment_repack_work_input_invalid' using errcode='22023'; end if;
  p_data:=p_data||jsonb_build_object('inspection_reference',btrim(p_data->>'inspection_reference'),'notes',btrim(p_data->>'notes'));
  payload:=jsonb_build_object('owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,
    'work_id',p_work,'expected_version',p_expected_version,'review',p_data);
  previous:=app_private.begin_fulfillment_access_request(actor,p_request,'complete_repack_work',payload);
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if previous is not null then return previous||'{"replayed":true}'::jsonb; end if;
  select * into work from app_private.fulfillment_repack_work where id=p_work and owner_tenant_id=p_owner
    and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
  if not found then raise exception 'fulfillment_repack_work_unavailable' using errcode='23514'; end if;
  perform pg_advisory_xact_lock(hashtextextended('repack-reference:'||p_owner::text||':'||work.operation_reference,0));
  select * into batch from public.batches where id=work.source_batch_id for update;
  perform 1 from public.fulfillment_stock_balances where batch_id=batch.id order by id for update;
  select * into balance from public.fulfillment_stock_balances where stock_owner_tenant_id=p_owner
    and custodian_provider_id is not distinct from p_custodian and location_id=p_location and batch_id=batch.id;
  select * into work from app_private.fulfillment_repack_work where id=p_work for update;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if work.status<>'staged' then raise exception 'fulfillment_repack_work_not_staged' using errcode='23514'; end if;
  if work.version<>p_expected_version or batch.updated_at is distinct from work.held_batch_updated_at or
    balance.version is distinct from work.source_balance_version then
    raise exception 'fulfillment_repack_work_changed' using errcode='40001'; end if;
  if batch.status<>'held' or batch.quantity_available<>work.source_quantity or balance.quantity_on_hand is distinct from work.source_quantity or
    batch.deleted_at is not null or batch.expires_at is null or batch.expires_at<=current_date then
    raise exception 'fulfillment_repack_source_unavailable' using errcode='23514'; end if;
  if exists(select 1 from public.fulfillment_stock_balances where batch_id=batch.id and id<>balance.id and quantity_on_hand>0) then
    raise exception 'fulfillment_repack_work_single_source_required' using errcode='23514'; end if;
  if exists(select 1 from public.order_inventory_reservations where batch_id=batch.id and status in ('reserved','allocated')) then
    raise exception 'fulfillment_repack_reserved_source' using errcode='23514'; end if;
  if exists(select 1 from public.fulfillment_transfer_lines line join public.fulfillment_transfers transfer on transfer.id=line.transfer_id
    where line.batch_id=batch.id and transfer.status in ('requested','dispatched','exception')) then
    raise exception 'fulfillment_repack_work_transfer_pending' using errcode='23514'; end if;
  select * into receipt from app_private.fulfillment_package_receipts where id=work.source_receipt_id and batch_id=batch.id
    and owner_tenant_id=p_owner and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
  if receipt.id is null or receipt.variant_id is distinct from batch.variant_id or receipt.expired_at_receipt or
    receipt.expires_at is distinct from batch.expires_at or receipt.manufactured_at is distinct from batch.manufactured_at or
    not exists(select 1 from app_private.fulfillment_package_quality_events where receipt_id=receipt.id and batch_id=batch.id
      and decision='release' and id=(work.plan_at_stage->'source'->>'quality_event_id')::uuid) then
    raise exception 'fulfillment_repack_quality_release_required' using errcode='23514'; end if;
  perform 1 from public.products p join public.product_variants v on v.product_id=p.id
    join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id and vp.product_id=p.id
    where p.id=batch.product_id and v.id=batch.variant_id and p.tenant_id=p_owner and v.tenant_id=p_owner
      and p.deleted_at is null and v.deleted_at is null and p.status in ('active','draft') and v.status in ('active','hidden')
      and vp.sku=receipt.sku and v.sku=receipt.sku and vp.units_per_pack=receipt.units_per_pack for share of p,v;
  if not found then raise exception 'fulfillment_repack_pack_unavailable' using errcode='23514'; end if;
  packages:=(work.plan_at_stage->'source'->>'package_count')::integer;
  remaining:=work.source_quantity-packages;contents:=packages::bigint*receipt.units_per_pack;
  if packages<1 or remaining<0 or contents>2147483647 or contents<>(work.plan_at_stage->>'input_item_count')::bigint or
    (p_data->>'remaining_source_packages_counted')::integer<>remaining then
    raise exception 'fulfillment_repack_work_count_mismatch' using errcode='23514'; end if;
  select jsonb_agg(jsonb_build_object('variant_id',v->>'variant_id','package_count',v->'package_count') order by n)
    into expected_counts from jsonb_array_elements(work.plan_at_stage->'outputs') with ordinality as e(v,n);
  if p_data->'outputs_counted' is distinct from expected_counts then
    raise exception 'fulfillment_repack_work_count_mismatch' using errcode='23514'; end if;
  for output in select value from jsonb_array_elements(work.plan_at_stage->'outputs') loop
    perform 1 from public.product_variants v join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id
      where v.id=(output->>'variant_id')::uuid and v.product_id=batch.product_id and vp.product_id=batch.product_id
        and v.tenant_id=p_owner and v.deleted_at is null and v.status in ('active','hidden')
        and vp.units_per_pack=(output->>'units_per_pack')::integer and vp.sku=output->>'sku' and v.sku=vp.sku for share of v;
    if not found then raise exception 'fulfillment_repack_target_pack_required' using errcode='23514'; end if;
    output_contents:=output_contents+(output->>'package_count')::bigint*(output->>'units_per_pack')::integer;
    output_batch:=gen_random_uuid();
    outputs:=outputs||jsonb_build_array(output||jsonb_build_object('batch_id',output_batch,'internal_lot_number','REPACK-'||output_batch::text,
      'item_count',(output->>'package_count')::bigint*(output->>'units_per_pack')::integer,'status_at_repack','quarantined','quantity_available_at_repack',0));
  end loop;
  if output_contents<>contents then raise exception 'fulfillment_repack_work_count_mismatch' using errcode='23514'; end if;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  source_status:=case when remaining=0 then 'depleted' else 'available' end;
  conversion:=jsonb_build_object('repack_event_id',event_id,'owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,
    'source_batch_id',batch.id,'source_receipt_id',receipt.id,'product_id',batch.product_id,'source_sku',receipt.sku,
    'source_units_per_pack',receipt.units_per_pack,'source_package_count',packages,'input_item_count',contents,'output_item_count',output_contents,
    'source_batch_quantity_available_at_repack',remaining,'source_quantity_available_at_repack',remaining,
    'supplier_lot_number',receipt.supplier_lot_number,'manufactured_at',batch.manufactured_at,'expires_at',batch.expires_at,
    'operation_reference',work.operation_reference,'notes',p_data->>'notes','outputs',outputs,'replayed',false);
  result:=jsonb_build_object('work_id',work.id,'status_at_completion','completed','version_at_completion',work.version+1,
    'source_batch_status_at_completion',source_status,'inventory_deducted',true,'conversion',conversion,'replayed',false);
  -- Source locks remain exclusive through commit. No customer can observe an
  -- available pre-deduction interval. Every subsequent failure restores staged
  -- work and its original hold, including a failure at the final request write.
  update app_private.fulfillment_repack_work set status='completed',version=version+1,completed_event_id=event_id where id=work.id;
  insert into app_private.fulfillment_repack_work_events(work_id,event_type,to_version,actor_user_id,request_id,evidence)
    values(work.id,'completed',work.version+1,actor,p_request,jsonb_build_object('before_work',to_jsonb(work),'review',p_data,'result',result));
  update public.batches set quantity_available=remaining,status=source_status,updated_at=clock_timestamp() where id=batch.id;
  source_quantity:=app_private.apply_fulfillment_stock_delta(p_owner,p_custodian,p_location,batch.id,-packages,
    'package_repack_consume','package_repack',event_id,p_request,actor);
  if source_quantity<>remaining then raise exception 'fulfillment_repack_work_count_mismatch' using errcode='23514'; end if;
  for output in select value from jsonb_array_elements(outputs) loop
    insert into public.batches(id,tenant_id,product_id,variant_id,lot_number,status,quantity_received,quantity_available,manufactured_at,expires_at)
      values((output->>'batch_id')::uuid,p_owner,batch.product_id,(output->>'variant_id')::uuid,output->>'internal_lot_number','quarantined',
        (output->>'package_count')::integer,0,batch.manufactured_at,batch.expires_at);
  end loop;
  insert into app_private.fulfillment_package_repack_events(id,owner_tenant_id,custodian_provider_id,location_id,source_receipt_id,source_batch_id,
    actor_user_id,request_id,operation_reference,notes,source_package_count,item_count,evidence)
    values(event_id,p_owner,p_custodian,p_location,receipt.id,batch.id,actor,p_request,work.operation_reference,p_data->>'notes',packages,contents::integer,
      jsonb_build_object('work_id',work.id,'before_batch',to_jsonb(batch),'preview',work.plan_at_stage,'attestations',p_data,'result',conversion));
  for output in select value from jsonb_array_elements(outputs) loop
    insert into app_private.fulfillment_package_repack_outputs(batch_id,event_id,variant_id,sku,units_per_pack,package_count)
      values((output->>'batch_id')::uuid,event_id,(output->>'variant_id')::uuid,output->>'sku',(output->>'units_per_pack')::integer,(output->>'package_count')::integer);
  end loop;
  perform app_private.finish_fulfillment_access_request(actor,p_request,'complete_repack_work',payload,result);return result;
end $$;
revoke all on function public.complete_fulfillment_repack_work(uuid,uuid,uuid,uuid,integer,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.complete_fulfillment_repack_work(uuid,uuid,uuid,uuid,integer,jsonb,uuid) to authenticated;
commit;
