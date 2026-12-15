-- Local proposal. Physical attestation consumes held inputs into quarantine.
-- No output release, order confirmation, user grant, or payment.
begin;
alter table public.fulfillment_stock_ledger drop constraint fulfillment_stock_ledger_event_type_check,
  add constraint fulfillment_stock_ledger_event_type_check check(event_type in
    ('opening_balance','transfer_dispatch','transfer_receive','title_receive','return_receive','quarantine',
     'discrepancy_adjustment','pos_reserve','pos_release','bulk_order_reserve','bulk_order_release','package_repack_consume','shared_assembly_consume'));
alter table public.fulfillment_stock_ledger drop constraint fulfillment_stock_ledger_source_type_check,
  add constraint fulfillment_stock_ledger_source_type_check check(source_type in
    ('batch','transfer','return','reconciliation','pos_sale','bulk_buyer_order','package_repack','shared_assembly'));

create table app_private.shared_stock_assembly_outputs (
  batch_id uuid primary key references public.batches(id),
  hold_id uuid not null references app_private.shared_stock_assembly_completions(hold_id),
  variant_id uuid not null references app_private.fulfillment_variant_packs(variant_id),
  size integer not null check(size in (1,6,10,12)),
  packages integer not null check(packages>0),
  trace jsonb not null
);
create index shared_stock_assembly_outputs_hold on app_private.shared_stock_assembly_outputs(hold_id);
alter table app_private.shared_stock_assembly_outputs enable row level security;
revoke all on app_private.shared_stock_assembly_outputs from public,anon,authenticated,service_role;
create trigger shared_stock_assembly_output_immutable before update or delete on app_private.shared_stock_assembly_outputs
  for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.guard_shared_stock_assembly_outputs()
returns trigger language plpgsql security definer set search_path='' as $$
declare ids uuid[]:='{}';
begin
  if tg_table_name='batches' then ids:=array[old.id];
  else
    if tg_op<>'INSERT' then ids:=array_append(ids,old.batch_id); end if;
    if tg_op<>'DELETE' then ids:=array_append(ids,new.batch_id); end if;
    perform 1 from public.batches where id=any(ids) order by id for share nowait;
  end if;
  if exists(select 1 from app_private.shared_stock_assembly_outputs where batch_id=any(ids)) then
    if tg_table_name='batches' and tg_op='UPDATE' then
      if new.status in ('quarantined','recalled','expired') and (old.status='quarantined' or old.status=new.status)
        and to_jsonb(new)-array['status','updated_at']=to_jsonb(old)-array['status','updated_at'] then
        new.updated_at:=greatest(clock_timestamp(),old.updated_at+interval '1 microsecond');
        return new;
      end if;
    end if;
    raise exception 'shared_stock_assembly_output_quarantined' using errcode='23514';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function app_private.guard_shared_stock_assembly_outputs() from public,anon,authenticated,service_role;
create trigger guard_shared_stock_assembly_output_batch before update or delete on public.batches
  for each row execute function app_private.guard_shared_stock_assembly_outputs();
create trigger guard_shared_stock_assembly_output_balance before insert or update or delete on public.fulfillment_stock_balances
  for each row execute function app_private.guard_shared_stock_assembly_outputs();
create trigger guard_shared_stock_assembly_output_ledger before insert on public.fulfillment_stock_ledger
  for each row execute function app_private.guard_shared_stock_assembly_outputs();
create trigger guard_shared_stock_assembly_output_reservation before insert or update or delete on public.order_inventory_reservations
  for each row execute function app_private.guard_shared_stock_assembly_outputs();
create trigger guard_shared_stock_assembly_output_transfer before insert or update or delete on public.fulfillment_transfer_lines
  for each row execute function app_private.guard_shared_stock_assembly_outputs();

create function app_private.complete_shared_stock_assembly(p_hold uuid,p_review jsonb,p_request uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare hold app_private.shared_stock_assembly_holds; saved app_private.shared_stock_assembly_completions;
  actor uuid; manifest jsonb; expected_remaining jsonb; expected_outputs jsonb; expiry date;
  source record; out_line jsonb; batch uuid; remaining integer; result jsonb; outputs jsonb:='[]'; safety jsonb;
begin
  select * into hold from app_private.shared_stock_assembly_holds where id=p_hold for update nowait;
  if hold.id is null then raise exception 'shared_stock_hold_unavailable' using errcode='23514'; end if;
  actor:=app_private.require_fulfillment_package_reviewer(hold.owner_id,hold.custodian_id,hold.location_id);
  if p_request is null or jsonb_typeof(p_review) is distinct from 'object' or
    not(p_review ?& array['manifest','unopened_packages','outputs_counted','output_expiry','reference','physically_assembled','lot_positions_verified','unopened_condition_checked']) or
    p_review-array['manifest','unopened_packages','outputs_counted','output_expiry','reference','physically_assembled','lot_positions_verified','unopened_condition_checked']<>'{}' or
    p_review->'physically_assembled' is distinct from 'true' or p_review->'lot_positions_verified' is distinct from 'true' or
    p_review->'unopened_condition_checked' is distinct from 'true' or jsonb_typeof(p_review->'reference') is distinct from 'string' or
    char_length(btrim(p_review->>'reference')) not between 1 and 120 or p_review->>'reference' ~ '[[:cntrl:]]' or
    p_review->>'output_expiry' !~ '^\d{4}-\d{2}-\d{2}$' or jsonb_typeof(p_review->'output_expiry') is distinct from 'string' then
    raise exception 'shared_stock_completion_inspection_required' using errcode='22023'; end if;
  select * into saved from app_private.shared_stock_assembly_completions where hold_id=p_hold;
  if found then
    if (saved.actor_id,saved.request_id,saved.review) is distinct from (actor,p_request,p_review) then
      raise exception 'shared_stock_completion_request_conflict' using errcode='23505'; end if;
    return saved.result||'{"replayed":true}'::jsonb;
  end if;
  expiry:=(p_review->>'output_expiry')::date;
  perform 1 from public.batches b join app_private.shared_stock_assembly_sources s on s.batch_id=b.id
    where s.hold_id=p_hold order by b.id for update of b nowait;
  perform 1 from public.fulfillment_stock_balances b join app_private.shared_stock_assembly_sources s on s.balance_id=b.id
    where s.hold_id=p_hold order by s.batch_id,b.id for update of b nowait;
  manifest:=app_private.read_shared_stock_assembly_manifest(p_hold);
  if manifest is distinct from p_review->'manifest' or expiry<=current_date or expiry>(select min(expires_on) from app_private.shared_stock_assembly_sources where hold_id=p_hold) then
    raise exception 'shared_stock_completion_manifest_changed' using errcode='23514'; end if;
  if exists(select 1 from app_private.shared_stock_assembly_sources s join app_private.fulfillment_package_receipts r on r.id=s.receipt_id
    where s.hold_id=p_hold and not exists(select 1 from app_private.fulfillment_repack_safety_epoch e where r.created_at>=e.started_at)) then
    raise exception 'shared_stock_completion_safety_history_required' using errcode='23514'; end if;
  select jsonb_object_agg(s.batch_id::text,coalesce((select max(e.generation) from app_private.fulfillment_repack_parent_safety_events e where e.batch_id=s.batch_id),0))
    into safety from app_private.shared_stock_assembly_sources s where s.hold_id=p_hold;
  select jsonb_object_agg(batch_id::text,held_packages-packages_for_assembly) into expected_remaining
    from app_private.shared_stock_assembly_sources where hold_id=p_hold;
  expected_outputs:=hold.targets||jsonb_build_object('1',coalesce((hold.targets->>'1')::bigint,0)+coalesce((select sum((value->>'single_units')::bigint)
    from jsonb_array_elements(manifest->'remaining_singles')),0));
  if p_review->'unopened_packages' is distinct from expected_remaining or p_review->'outputs_counted' is distinct from expected_outputs then
    raise exception 'shared_stock_completion_counts_changed' using errcode='23514'; end if;

  for out_line in
    select jsonb_build_object('size',value->'pack_size','packages',value->'packages','target',value->'target','trace',value->'contributions')
      from jsonb_array_elements(manifest->'requested_output')
    union all
    select jsonb_build_object('size',1,'packages',value->'single_units','target',manifest->'single_target','trace',jsonb_build_array(value))
      from jsonb_array_elements(manifest->'remaining_singles')
  loop
    perform 1 from app_private.fulfillment_variant_packs vp join public.product_variants v on v.id=vp.variant_id
      join public.products p on p.id=v.product_id and p.id=vp.product_id
      where v.id=(out_line->'target'->>'variant_id')::uuid and v.tenant_id=hold.owner_id and p.tenant_id=hold.owner_id
        and p.id=hold.product_id and v.sku=vp.sku and vp.sku=out_line->'target'->>'sku' and vp.units_per_pack=(out_line->>'size')::integer
        and v.deleted_at is null and p.deleted_at is null and v.status in ('active','hidden') and p.status in ('active','draft')
      for share of v,p nowait;
    if not found then raise exception 'shared_stock_completion_target_changed' using errcode='23514'; end if;
    batch:=gen_random_uuid();
    outputs:=outputs||jsonb_build_array(out_line||jsonb_build_object('batch_id',batch,'lot_number','ASSY-'||batch::text));
  end loop;
  result:=jsonb_build_object('hold_id',p_hold,'status','awaiting_quality_review','output_expiry',expiry,'outputs',outputs,
    'source_safety_generations',safety,'replayed',false);
  perform app_private.require_fulfillment_package_reviewer(hold.owner_id,hold.custodian_id,hold.location_id);
  insert into app_private.shared_stock_assembly_completions(hold_id,actor_id,request_id,review,result) values(p_hold,actor,p_request,p_review,result);
  for source in select * from app_private.shared_stock_assembly_sources where hold_id=p_hold order by batch_id loop
    remaining:=source.held_packages-source.packages_for_assembly;
    update public.batches set status=case when remaining=0 then 'depleted' else 'available' end,quantity_available=remaining,
      updated_at=greatest(clock_timestamp(),updated_at+interval '1 microsecond') where id=source.batch_id;
    if app_private.apply_fulfillment_stock_delta(hold.owner_id,hold.custodian_id,hold.location_id,source.batch_id,-source.packages_for_assembly,
      'shared_assembly_consume','shared_assembly',p_hold,p_request,actor)<>remaining then
      raise exception 'shared_stock_completion_counts_changed' using errcode='23514'; end if;
  end loop;
  for out_line in select value from jsonb_array_elements(outputs) loop
    batch:=(out_line->>'batch_id')::uuid;
    insert into public.batches(id,tenant_id,product_id,variant_id,lot_number,status,quantity_received,quantity_available,expires_at)
      values(batch,hold.owner_id,hold.product_id,(out_line->'target'->>'variant_id')::uuid,out_line->>'lot_number','quarantined',(out_line->>'packages')::integer,0,expiry);
    insert into app_private.shared_stock_assembly_outputs values(batch,p_hold,(out_line->'target'->>'variant_id')::uuid,
      (out_line->>'size')::integer,(out_line->>'packages')::integer,out_line->'trace');
  end loop;
  return result;
exception when lock_not_available then raise exception 'shared_stock_hold_busy' using errcode='40001';
end $$;
revoke all on function app_private.complete_shared_stock_assembly(uuid,jsonb,uuid) from public,anon,authenticated,service_role;

create table app_private.shared_stock_assembly_quality_reviews (
  hold_id uuid primary key references app_private.shared_stock_assembly_completions(hold_id),
  actor_id uuid not null references auth.users(id),
  request_id uuid not null,
  inspection jsonb not null,
  delegation_id uuid references app_private.shared_stock_inspection_delegations(id),
  delegation_version integer,
  created_at timestamptz not null default clock_timestamp(),
  check ((delegation_id is null and delegation_version is null) or
    (delegation_id is not null and delegation_version is not null and delegation_version > 0)),
  unique(actor_id,request_id)
);
alter table app_private.shared_stock_assembly_quality_reviews enable row level security;
revoke all on app_private.shared_stock_assembly_quality_reviews from public,anon,authenticated,service_role;
create trigger shared_stock_assembly_quality_immutable before update or delete on app_private.shared_stock_assembly_quality_reviews
  for each row execute function app_private.reject_fulfillment_immutable_change();

-- Preserve quarantine even after independent review. A future canonical
-- handoff must lock and revalidate this evidence before making an output
-- available and reserving it for the original buyer in the same transaction.
create function app_private.review_shared_stock_assembly_quality(p_hold uuid,p_inspection jsonb,p_request uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare hold app_private.shared_stock_assembly_holds; completed app_private.shared_stock_assembly_completions;
  saved app_private.shared_stock_assembly_quality_reviews; actor uuid; counts jsonb;
  delegation app_private.shared_stock_inspection_delegations;
begin
  select * into hold from app_private.shared_stock_assembly_holds where id=p_hold for update nowait;
  if hold.id is null then raise exception 'shared_stock_hold_unavailable' using errcode='23514'; end if;
  delegation:=app_private.lock_shared_stock_inspection_delegation(hold.owner_id,hold.custodian_id,hold.location_id);
  if delegation.id is not null then actor:=app_private.require_fulfillment_actor();
  else actor:=app_private.require_fulfillment_package_reviewer(hold.owner_id,hold.custodian_id,hold.location_id); end if;
  select * into completed from app_private.shared_stock_assembly_completions where hold_id=p_hold;
  if completed.hold_id is null then raise exception 'shared_stock_quality_assembly_required' using errcode='23514'; end if;
  if actor=completed.actor_id then raise exception 'shared_stock_quality_independent_reviewer_required' using errcode='42501'; end if;
  if p_request is null or jsonb_typeof(p_inspection) is distinct from 'object' or
    not(p_inspection ?& array['outputs_counted','trace_checked','expiry_checked','condition_checked','reference']) or
    p_inspection-array['outputs_counted','trace_checked','expiry_checked','condition_checked','reference']<>'{}' or
    p_inspection->'trace_checked' is distinct from 'true' or p_inspection->'expiry_checked' is distinct from 'true' or
    p_inspection->'condition_checked' is distinct from 'true' or jsonb_typeof(p_inspection->'reference') is distinct from 'string' or
    char_length(btrim(p_inspection->>'reference')) not between 1 and 120 or p_inspection->>'reference' ~ '[[:cntrl:]]' then
    raise exception 'shared_stock_quality_inspection_required' using errcode='22023'; end if;
  select * into saved from app_private.shared_stock_assembly_quality_reviews where hold_id=p_hold;
  if found then
    if (saved.actor_id,saved.request_id,saved.inspection) is distinct from (actor,p_request,p_inspection) then
      raise exception 'shared_stock_quality_request_conflict' using errcode='23505'; end if;
    return jsonb_build_object('hold_id',p_hold,'status_at_review','quality_review_recorded','still_quarantined',true,'replayed',true);
  end if;
  perform 1 from public.batches where id in (
    select batch_id from app_private.shared_stock_assembly_sources where hold_id=p_hold
    union select batch_id from app_private.shared_stock_assembly_outputs where hold_id=p_hold)
    order by id for share nowait;
  select jsonb_object_agg(o.batch_id::text,o.packages) into counts from app_private.shared_stock_assembly_outputs o where o.hold_id=p_hold;
  if counts is null or counts is distinct from p_inspection->'outputs_counted' or exists(
    select 1 from app_private.shared_stock_assembly_outputs o join public.batches b on b.id=o.batch_id
      where o.hold_id=p_hold and (b.status<>'quarantined' or b.deleted_at is not null or b.quantity_available<>0 or
        b.quantity_received<>o.packages or b.variant_id<>o.variant_id or b.expires_at is distinct from (completed.result->>'output_expiry')::date or b.expires_at<=current_date)
  ) or exists(select 1 from app_private.shared_stock_assembly_sources s join public.batches b on b.id=s.batch_id
    where s.hold_id=p_hold and (b.status not in ('available','depleted') or b.deleted_at is not null or
      b.expires_at is distinct from s.expires_on or b.expires_at<=current_date or
      (completed.result->'source_safety_generations'->>s.batch_id::text)::bigint is distinct from
        coalesce((select max(e.generation) from app_private.fulfillment_repack_parent_safety_events e where e.batch_id=s.batch_id),0))) then
    raise exception 'shared_stock_quality_review_changed' using errcode='23514'; end if;
  if delegation.id is null then
    perform app_private.require_fulfillment_package_reviewer(hold.owner_id,hold.custodian_id,hold.location_id);
  end if;
  insert into app_private.shared_stock_assembly_quality_reviews(hold_id,actor_id,request_id,inspection,delegation_id,delegation_version)
  values(p_hold,actor,p_request,p_inspection,delegation.id,delegation.version);
  return jsonb_build_object('hold_id',p_hold,'status_at_review','quality_review_recorded','still_quarantined',true,'replayed',false);
exception when lock_not_available then raise exception 'shared_stock_hold_busy' using errcode='40001';
end $$;
revoke all on function app_private.review_shared_stock_assembly_quality(uuid,jsonb,uuid) from public,anon,authenticated,service_role;
commit;
