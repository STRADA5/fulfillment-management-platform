-- LOCAL ONLY. Separate exact hosted authorization, backup and ACL review needed.
-- Safety history and a read-only produced-lot review. NO quality release path.
begin;
create table app_private.fulfillment_repack_safety_epoch (
  singleton boolean primary key default true check(singleton),
  started_at timestamptz not null default clock_timestamp()
);
create table app_private.fulfillment_repack_parent_safety_events (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.batches(id) on delete restrict,
  generation bigint not null check(generation>0),
  from_status text not null,
  to_status text not null check(to_status in ('held','recalled','expired')),
  observed_actor_user_id uuid,
  evidence jsonb not null check(jsonb_typeof(evidence)='object'),
  created_at timestamptz not null default clock_timestamp(),
  unique(batch_id,generation)
);
create table app_private.fulfillment_repack_parent_anchors (
  event_id uuid primary key references app_private.fulfillment_package_repack_events(id) on delete restrict,
  parent_batch_id uuid not null references public.batches(id) on delete restrict,
  safety_generation bigint not null check(safety_generation>=0),
  parent_status_at_conversion text not null,
  parent_updated_at_at_conversion timestamptz not null,
  history_complete_at_conversion boolean not null,
  captured_at timestamptz not null default clock_timestamp()
);
alter table app_private.fulfillment_repack_safety_epoch enable row level security;
alter table app_private.fulfillment_repack_parent_safety_events enable row level security;
alter table app_private.fulfillment_repack_parent_anchors enable row level security;
revoke all on app_private.fulfillment_repack_safety_epoch,app_private.fulfillment_repack_parent_safety_events,
  app_private.fulfillment_repack_parent_anchors from public,anon,authenticated,service_role;
create trigger protect_fulfillment_repack_safety_epoch before update or delete on app_private.fulfillment_repack_safety_epoch
  for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger protect_fulfillment_repack_parent_safety_events before update or delete on app_private.fulfillment_repack_parent_safety_events
  for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger protect_fulfillment_repack_parent_anchors before update or delete on app_private.fulfillment_repack_parent_anchors
  for each row execute function app_private.reject_fulfillment_immutable_change();
insert into app_private.fulfillment_repack_safety_epoch(singleton) values(true);

create function app_private.capture_fulfillment_repack_parent_safety()
returns trigger language plpgsql security definer set search_path='' as $$
declare next_generation bigint;
begin
  if new.status not in ('held','recalled','expired') or
    not exists(select 1 from app_private.fulfillment_package_receipts where batch_id=new.id) then return new; end if;
  -- A quantity-only consumption while retaining the same safety status is not
  -- an independent hold. An explicit same-status reaffirmation with unchanged
  -- quantity IS recorded, including timestamp-only writes. Parent UPDATE locks
  -- serialize the append; no resettable counter or caller bypass is used.
  if new.status=old.status and new.quantity_available<>old.quantity_available and
    (to_jsonb(new)-array['quantity_available','updated_at']) is not distinct from
    (to_jsonb(old)-array['quantity_available','updated_at']) then return new; end if;
  select coalesce(max(generation),0)+1 into next_generation from app_private.fulfillment_repack_parent_safety_events where batch_id=new.id;
  insert into app_private.fulfillment_repack_parent_safety_events(batch_id,generation,from_status,to_status,observed_actor_user_id,evidence)
    values(new.id,next_generation,old.status,new.status,auth.uid(),jsonb_build_object('before_updated_at',old.updated_at,
      'after_updated_at',new.updated_at,'quantity_at_event',new.quantity_available));
  return new;
end $$;
revoke all on function app_private.capture_fulfillment_repack_parent_safety() from public,anon,authenticated,service_role;
create trigger capture_fulfillment_repack_parent_safety after update on public.batches
  for each row execute function app_private.capture_fulfillment_repack_parent_safety();

create function app_private.capture_fulfillment_repack_parent_anchor()
returns trigger language plpgsql security definer set search_path='' as $$
declare parent public.batches; generation_value bigint; complete_history boolean;
begin
  -- The existing conversion transactions already own the original source lock.
  -- Stabilize it here too rather than trusting caller-supplied event evidence.
  select * into parent from public.batches where id=new.source_batch_id for share;
  select coalesce(max(generation),0) into generation_value from app_private.fulfillment_repack_parent_safety_events where batch_id=parent.id;
  select r.created_at>=epoch.started_at into complete_history from app_private.fulfillment_package_receipts r
    cross join app_private.fulfillment_repack_safety_epoch epoch where r.id=new.source_receipt_id and r.batch_id=parent.id;
  insert into app_private.fulfillment_repack_parent_anchors(event_id,parent_batch_id,safety_generation,parent_status_at_conversion,
    parent_updated_at_at_conversion,history_complete_at_conversion)
    values(new.id,parent.id,generation_value,parent.status,parent.updated_at,coalesce(complete_history,false));
  return new;
end $$;
revoke all on function app_private.capture_fulfillment_repack_parent_anchor() from public,anon,authenticated,service_role;
create trigger capture_fulfillment_repack_parent_anchor after insert on app_private.fulfillment_package_repack_events
  for each row execute function app_private.capture_fulfillment_repack_parent_anchor();

create function public.read_fulfillment_repack_output_quality(p_owner uuid,p_custodian uuid,p_location uuid,p_batch uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  output app_private.fulfillment_package_repack_outputs; event app_private.fulfillment_package_repack_events;
  parent public.batches; batch public.batches; anchor app_private.fulfillment_repack_parent_anchors;
  receipt app_private.fulfillment_package_receipts; work app_private.fulfillment_repack_work;
  current_generation bigint; tracking_started timestamptz; blockers jsonb:='["quality_release_not_implemented"]'; history jsonb;
begin
  select * into output from app_private.fulfillment_package_repack_outputs where batch_id=p_batch;
  select * into event from app_private.fulfillment_package_repack_events where id=output.event_id and owner_tenant_id=p_owner
    and custodian_provider_id is not distinct from p_custodian and location_id=p_location;
  if event.id is null then raise exception 'fulfillment_repack_output_unavailable' using errcode='23514'; end if;
  -- Parent-before-output; no read lock is a persistent quality approval.
  select * into parent from public.batches where id=event.source_batch_id for share;
  select * into batch from public.batches where id=p_batch for share;
  select * into work from app_private.fulfillment_repack_work where completed_event_id=event.id or reconciled_event_id=event.id for share;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  select * into receipt from app_private.fulfillment_package_receipts where id=event.source_receipt_id;
  select * into anchor from app_private.fulfillment_repack_parent_anchors where event_id=event.id;
  select coalesce(max(generation),0) into current_generation from app_private.fulfillment_repack_parent_safety_events where batch_id=parent.id;
  select started_at into tracking_started from app_private.fulfillment_repack_safety_epoch;
  if anchor.event_id is null then blockers:=blockers||'"missing_conversion_safety_anchor"'::jsonb; end if;
  if not coalesce(anchor.history_complete_at_conversion,false) then blockers:=blockers||'"incomplete_parent_safety_history"'::jsonb; end if;
  if anchor.event_id is null or current_generation<>anchor.safety_generation then blockers:=blockers||'"parent_safety_changed_since_conversion"'::jsonb; end if;
  if parent.status not in ('available','depleted') then blockers:=blockers||'"parent_currently_restricted"'::jsonb; end if;
  if work.id is null or work.status<>'completed' then blockers:=blockers||'"completed_staged_work_required"'::jsonb; end if;
  if work.status='reconciled' then blockers:=blockers||'"recovery_parent_hold_resolution_required"'::jsonb; end if;
  if batch.status<>'quarantined' or batch.quantity_available<>0 or batch.quantity_received<>output.package_count then
    blockers:=blockers||'"output_not_initial_quarantine"'::jsonb; end if;
  if batch.expires_at is null or batch.expires_at<=current_date then blockers:=blockers||'"output_expiry_unavailable"'::jsonb; end if;
  perform 1 from public.products p join public.product_variants v on v.product_id=p.id
    join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id and vp.product_id=p.id
    where p.id=batch.product_id and v.id=output.variant_id and p.tenant_id=p_owner and v.tenant_id=p_owner
      and p.deleted_at is null and v.deleted_at is null and p.status in ('active','draft') and v.status in ('active','hidden')
      and v.sku=output.sku and vp.sku=output.sku and vp.units_per_pack=output.units_per_pack for share of p,v;
  if not found then blockers:=blockers||'"product_pack_unavailable"'::jsonb; end if;
  if exists(select 1 from public.fulfillment_stock_balances where batch_id=batch.id) or
    exists(select 1 from public.fulfillment_stock_ledger where batch_id=batch.id) or
    exists(select 1 from public.order_inventory_reservations where batch_id=batch.id) then blockers:=blockers||'"output_stock_already_used"'::jsonb; end if;
  select coalesce(jsonb_agg(to_jsonb(e) order by e.generation desc),'[]'::jsonb) into history from
    (select id,generation,from_status,to_status,observed_actor_user_id,evidence,created_at
      from app_private.fulfillment_repack_parent_safety_events where batch_id=parent.id order by generation desc limit 50) e;
  perform app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location);
  return jsonb_build_object('review_only',true,'quality_release_supported',false,'inventory_changed',false,'owner_tenant_id',p_owner,
    'custodian_provider_id',p_custodian,'location_id',p_location,'repack_event_id',event.id,'blockers',blockers,
    'output',jsonb_build_object('batch_id',batch.id,'variant_id',output.variant_id,'sku',output.sku,'units_per_pack',output.units_per_pack,
      'package_count',output.package_count,'item_count',output.item_count,'current_status',batch.status,'current_quantity_available',batch.quantity_available,
      'current_updated_at',batch.updated_at,'manufactured_at',batch.manufactured_at,'expires_at',batch.expires_at),
    'parent',jsonb_build_object('batch_id',parent.id,'receipt_id',receipt.id,'sku',receipt.sku,'supplier_lot_number',receipt.supplier_lot_number,
      'current_status',parent.status,'current_quantity_available',parent.quantity_available,'current_updated_at',parent.updated_at,
      'current_safety_generation',current_generation,'generation_at_conversion',anchor.safety_generation,
      'status_at_conversion',anchor.parent_status_at_conversion,'updated_at_at_conversion',anchor.parent_updated_at_at_conversion,
      'history_complete_at_conversion',coalesce(anchor.history_complete_at_conversion,false),'tracking_started_at',tracking_started),
    'work',case when work.id is null then null else jsonb_build_object('work_id',work.id,'status',work.status,'version',work.version) end,
    'parent_safety_events',history,'has_earlier_safety_events',current_generation>50);
end $$;
revoke all on function public.read_fulfillment_repack_output_quality(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_repack_output_quality(uuid,uuid,uuid,uuid) to authenticated;
commit;
