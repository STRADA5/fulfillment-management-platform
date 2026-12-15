-- LOCAL ONLY. New scoped hosted authorization, backup and contract review required.
-- Record unsafe/interrupted work without adjusting, writing off or releasing stock.
-- This is an unresolved exception hold, NOT a reconciliation/resolution endpoint.
begin;
alter table app_private.fulfillment_repack_work add column requires_reconciliation boolean not null default false,
  add constraint fulfillment_repack_work_exception_stays_staged check(not requires_reconciliation or status='staged');
alter table app_private.fulfillment_repack_work_events drop constraint fulfillment_repack_work_events_event_type_check,
  add constraint fulfillment_repack_work_events_event_type_check check(event_type in ('staged','cancelled_untouched','completed','exception_reported'));
create unique index fulfillment_repack_one_exception on app_private.fulfillment_repack_work_events(work_id) where event_type='exception_reported';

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
    raise exception 'fulfillment_repack_work_reconciliation_required' using errcode='23514'; end if;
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

-- Both sides must commit together. No unaudited flag, or exception audit without
-- a durable blocking flag, can survive a privileged maintenance transaction.
create function app_private.verify_fulfillment_repack_work_exception()
returns trigger language plpgsql security definer set search_path='' as $$
declare work app_private.fulfillment_repack_work; event app_private.fulfillment_repack_work_events; target uuid;
begin
  if tg_table_name='fulfillment_repack_work_events' then
    if new.event_type<>'exception_reported' then return null; end if;
    target:=new.work_id;
  else target:=new.id; end if;
  select * into work from app_private.fulfillment_repack_work where id=target;
  select * into event from app_private.fulfillment_repack_work_events where work_id=target and event_type='exception_reported';
  if work.requires_reconciliation is distinct from (event.id is not null) or
    (event.id is not null and (work.status<>'staged' or work.version<>event.to_version or
      event.evidence->'result'->>'work_id' is distinct from work.id::text or
      event.evidence->'result'->>'version_at_report' is distinct from work.version::text or
      event.evidence->'result'->'requires_reconciliation' is distinct from 'true'::jsonb)) then
    raise exception 'fulfillment_repack_work_exception_unbound' using errcode='23514'; end if;
  return null;
end $$;
revoke all on function app_private.verify_fulfillment_repack_work_exception() from public,anon,authenticated,service_role;
create constraint trigger verify_fulfillment_repack_work_exception after insert or update on app_private.fulfillment_repack_work
  deferrable initially deferred for each row execute function app_private.verify_fulfillment_repack_work_exception();
create constraint trigger verify_fulfillment_repack_exception_audit after insert on app_private.fulfillment_repack_work_events
  deferrable initially deferred for each row execute function app_private.verify_fulfillment_repack_work_exception();

create function public.report_fulfillment_repack_work_exception(p_owner uuid,p_custodian uuid,p_location uuid,p_work uuid,
  p_expected_version integer,p_data jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  work app_private.fulfillment_repack_work; batch public.batches; balance public.fulfillment_stock_balances;
  payload jsonb; previous jsonb; result jsonb; event_id uuid:=gen_random_uuid();
begin
  if p_work is null or p_expected_version is null or p_expected_version<1 or p_data is null or jsonb_typeof(p_data)<>'object' or
    not(p_data ?& array['reason','physical_work_started','incident_reference','notes']) or
    p_data-array['reason','physical_work_started','incident_reference','notes']<>'{}'::jsonb then
    raise exception 'fulfillment_repack_work_exception_input_invalid' using errcode='22023'; end if;
  if jsonb_typeof(p_data->'reason')<>'string' or jsonb_typeof(p_data->'physical_work_started')<>'boolean' or
    jsonb_typeof(p_data->'incident_reference')<>'string' or jsonb_typeof(p_data->'notes')<>'string' then
    raise exception 'fulfillment_repack_work_exception_input_invalid' using errcode='22023'; end if;
  p_data:=p_data||jsonb_build_object('reason',lower(btrim(p_data->>'reason')),'incident_reference',btrim(p_data->>'incident_reference'),'notes',btrim(p_data->>'notes'));
  if p_data->>'reason' not in ('interrupted','count_discrepancy','identity_uncertain','condition_damage','expiry_uncertain') or
    char_length(p_data->>'incident_reference') not between 1 and 120 or (p_data->>'incident_reference') ~ '[[:cntrl:]]' or
    char_length(p_data->>'notes') not between 1 and 2000 then
    raise exception 'fulfillment_repack_work_exception_input_invalid' using errcode='22023'; end if;
  payload:=jsonb_build_object('owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,
    'work_id',p_work,'expected_version',p_expected_version,'report',p_data);
  previous:=app_private.begin_fulfillment_access_request(actor,p_request,'report_repack_work_exception',payload);
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if previous is not null then return previous||'{"replayed":true}'::jsonb; end if;
  select * into work from app_private.fulfillment_repack_work where id=p_work and owner_tenant_id=p_owner
    and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
  if not found then raise exception 'fulfillment_repack_work_unavailable' using errcode='23514'; end if;
  -- Same batch -> balance -> work order as completion/cancellation. Do not
  -- require an unchanged stock timestamp: later holds/recalls are reportable.
  select * into batch from public.batches where id=work.source_batch_id for update;
  select * into balance from public.fulfillment_stock_balances where stock_owner_tenant_id=p_owner
    and custodian_provider_id is not distinct from p_custodian and location_id=p_location and batch_id=batch.id for share;
  select * into work from app_private.fulfillment_repack_work where id=p_work for update;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  if work.status<>'staged' then raise exception 'fulfillment_repack_work_not_staged' using errcode='23514'; end if;
  if work.requires_reconciliation then raise exception 'fulfillment_repack_work_exception_exists' using errcode='23505'; end if;
  if work.version<>p_expected_version then raise exception 'fulfillment_repack_work_changed' using errcode='40001'; end if;
  result:=jsonb_build_object('work_id',work.id,'exception_event_id',event_id,'status_at_report','staged','version_at_report',work.version+1,
    'requires_reconciliation',true,'owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,'source_batch_id',batch.id,
    'reason',p_data->>'reason','stock_changed',false,'recorded_batch_status_at_report',batch.status,
    'recorded_batch_quantity_at_report',batch.quantity_available,'recorded_source_quantity_at_report',balance.quantity_on_hand,
    'batch_updated_at_report',batch.updated_at,'balance_version_at_report',balance.version,'replayed',false);
  insert into app_private.fulfillment_repack_work_events(id,work_id,event_type,to_version,actor_user_id,request_id,evidence)
    values(event_id,work.id,'exception_reported',work.version+1,actor,p_request,jsonb_build_object('before_work',to_jsonb(work),'report',p_data,'result',result));
  update app_private.fulfillment_repack_work set requires_reconciliation=true,version=version+1 where id=work.id;
  perform app_private.finish_fulfillment_access_request(actor,p_request,'report_repack_work_exception',payload,result);return result;
end $$;
revoke all on function public.report_fulfillment_repack_work_exception(uuid,uuid,uuid,uuid,integer,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.report_fulfillment_repack_work_exception(uuid,uuid,uuid,uuid,integer,jsonb,uuid) to authenticated;

-- Existing exact-source reads retain their locks, pagination and post-wait
-- authorization checks, and now distinguish unresolved exceptions explicitly.
create or replace function public.read_fulfillment_repack_work(p_owner uuid,p_custodian uuid,p_location uuid,p_work uuid)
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
    'requires_reconciliation',work.requires_reconciliation,'plan_at_stage',work.plan_at_stage,'current_batch_status',batch.status,'current_batch_quantity',batch.quantity_available,
    'current_batch_updated_at',batch.updated_at,'current_source_quantity',balance.quantity_on_hand,'current_balance_version',balance.version,
    'events',coalesce((select jsonb_agg(jsonb_build_object('event_id',e.id,'event_type',e.event_type,'version',e.to_version,'actor_user_id',e.actor_user_id,'created_at',e.created_at,'evidence',e.evidence) order by e.to_version)
      from app_private.fulfillment_repack_work_events e where e.work_id=work.id),'[]'::jsonb));
end $$;
revoke all on function public.read_fulfillment_repack_work(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_repack_work(uuid,uuid,uuid,uuid) to authenticated;

create or replace function public.list_fulfillment_repack_work(p_owner uuid,p_custodian uuid,p_location uuid,
  p_before_created_at timestamptz default null,p_before_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  work app_private.fulfillment_repack_work;
  items jsonb:='[]'::jsonb; next_cursor jsonb; has_more boolean:=false; count_value integer:=0;
begin
  if (p_before_created_at is null)<>(p_before_id is null) or
    (p_before_created_at is not null and not isfinite(p_before_created_at)) then
    raise exception 'fulfillment_repack_work_cursor_invalid' using errcode='22023'; end if;
  -- Lock only the bounded work rows, never batch/balance after work locks.
  -- Completion/cancellation use batch -> balance -> work order. A waiting
  -- cancelled row is rechecked by FOR SHARE and cannot be returned as staged.
  for work in select w.* from app_private.fulfillment_repack_work w
    where w.owner_tenant_id=p_owner and w.custodian_provider_id is not distinct from p_custodian
      and w.location_id=p_location and w.status='staged'
      and (p_before_created_at is null or (w.created_at,w.id)<(p_before_created_at,p_before_id))
    order by w.created_at desc,w.id desc limit 51 for share of w
  loop
    count_value:=count_value+1;
    if count_value>50 then has_more:=true;exit;end if;
    items:=items||jsonb_build_array(jsonb_build_object('work_id',work.id,'status',work.status,'version',work.version,
      'owner_tenant_id',work.owner_tenant_id,'custodian_provider_id',work.custodian_provider_id,'location_id',work.location_id,
      'source_batch_id',work.source_batch_id,'created_by',work.created_by,'created_at',work.created_at,
      'operation_reference',work.operation_reference,'full_batch_packages_held_at_stage',work.source_quantity,
      'requires_reconciliation',work.requires_reconciliation,'plan_at_stage',work.plan_at_stage));
    next_cursor:=jsonb_build_object('before_created_at',work.created_at,'before_id',work.id);
  end loop;
  -- Authorization may have changed while any work row lock was waiting.
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  return jsonb_build_object('owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,
    'items',items,'has_more',has_more,'next_cursor',case when has_more then next_cursor else null end);
end $$;
revoke all on function public.list_fulfillment_repack_work(uuid,uuid,uuid,timestamptz,uuid) from public,anon,authenticated,service_role;
grant execute on function public.list_fulfillment_repack_work(uuid,uuid,uuid,timestamptz,uuid) to authenticated;
commit;
