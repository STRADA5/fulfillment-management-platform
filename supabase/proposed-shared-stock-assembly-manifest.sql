-- Local planning proposal. Preview only: does not record physical work,
-- consume input, create output batches, or certify expiration/quality.
begin;
create function app_private.read_shared_stock_assembly_manifest(p_hold uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare hold app_private.shared_stock_assembly_holds; inputs jsonb; outputs jsonb; leftovers jsonb;
begin
  select * into hold from app_private.shared_stock_assembly_holds where id=p_hold for share nowait;
  if hold.id is null then raise exception 'shared_stock_hold_unavailable' using errcode='23514'; end if;
  perform app_private.require_fulfillment_package_reviewer(hold.owner_id,hold.custodian_id,hold.location_id);
  perform 1 from public.batches b join app_private.shared_stock_assembly_sources s on s.batch_id=b.id
    where s.hold_id=p_hold order by b.id for share of b nowait;
  perform 1 from public.fulfillment_stock_balances b join app_private.shared_stock_assembly_sources s on s.balance_id=b.id
    where s.hold_id=p_hold order by s.batch_id,b.id for share of b nowait;
  if exists(select 1 from app_private.shared_stock_assembly_releases r where r.hold_id=p_hold) or exists(
    select 1 from app_private.shared_stock_assembly_sources s join public.batches b on b.id=s.batch_id
    join public.fulfillment_stock_balances st on st.id=s.balance_id where s.hold_id=p_hold and (
      b.status<>'held' or b.updated_at<>s.held_at or b.expires_at is distinct from s.expires_on or s.expires_on<=current_date or
      b.deleted_at is not null or b.quantity_available<>s.held_packages or st.quantity_on_hand<>s.held_packages or st.version<>s.balance_version)) then
    raise exception 'shared_stock_manifest_hold_changed' using errcode='23514'; end if;
  select jsonb_agg(jsonb_build_object('batch_id',s.batch_id,'receipt_id',s.receipt_id,'release_id',s.quality_id,
    'lot',s.supplier_lot,'expires_on',s.expires_on,'pack_size',s.units_per_pack,'input_packages',s.packages_for_assembly,
    'unopened_packages_to_check',s.held_packages-s.packages_for_assembly) order by s.expires_on,s.batch_id)
    into inputs from app_private.shared_stock_assembly_sources s where s.hold_id=p_hold;
  -- Use intervals instead of one row per vial or kit. Two overlapping ranges
  -- identify exactly which output positions need units from a source receipt.
  with source_ends as (
    select s.*,sum(s.units_for_demand) over(order by s.expires_on,s.batch_id)::bigint as end_unit
    from app_private.shared_stock_assembly_sources s where s.hold_id=p_hold
  ), target_ends as (
    select t.key::integer as size,t.value::text::bigint as packages,
      sum(t.key::bigint*t.value::text::bigint) over(order by t.key::integer)::bigint as end_unit
    from jsonb_each(hold.targets) t
  ), contributions as (
    select t.size,s.batch_id,s.receipt_id,s.expires_on,s.supplier_lot,
      greatest(s.end_unit-s.units_for_demand,t.end_unit-t.size*t.packages)-(t.end_unit-t.size*t.packages) as start_offset,
      least(s.end_unit,t.end_unit)-(t.end_unit-t.size*t.packages) as end_offset
    from target_ends t join source_ends s on s.end_unit>t.end_unit-t.size*t.packages and t.end_unit>s.end_unit-s.units_for_demand
  ) select jsonb_agg(jsonb_build_object('pack_size',t.size,'packages',t.packages,'target',hold.reviewed_targets->(t.size::text),
    'contributions',(select jsonb_agg(jsonb_build_object('source_batch_id',c.batch_id,'receipt_id',c.receipt_id,
      'lot',c.supplier_lot,'expires_on',c.expires_on,'first_output_unit',c.start_offset+1,'last_output_unit',c.end_offset,
      'first_output_package',c.start_offset/t.size+1,'last_output_package',(c.end_offset-1)/t.size+1,'units',c.end_offset-c.start_offset)
      order by c.start_offset) from contributions c where c.size=t.size)) order by t.size)
    into outputs from target_ends t;
  select coalesce(jsonb_agg(jsonb_build_object('source_batch_id',s.batch_id,'receipt_id',s.receipt_id,
    'lot',s.supplier_lot,'expires_on',s.expires_on,'single_units',s.packages_for_assembly::bigint*s.units_per_pack-s.units_for_demand)
    order by s.expires_on,s.batch_id),'[]'::jsonb) into leftovers from app_private.shared_stock_assembly_sources s
    where s.hold_id=p_hold and s.packages_for_assembly::bigint*s.units_per_pack>s.units_for_demand;
  if inputs is null or outputs is null then raise exception 'shared_stock_manifest_incomplete' using errcode='23514'; end if;
  perform app_private.require_fulfillment_package_reviewer(hold.owner_id,hold.custodian_id,hold.location_id);
  return jsonb_build_object('hold_id',p_hold,'preview_only',true,'source_packages',inputs,'requested_output',outputs,
    'remaining_singles',leftovers,'single_target',hold.reviewed_targets->'1','inventory_changed',false);
exception when lock_not_available then raise exception 'shared_stock_hold_busy' using errcode='40001';
end $$;
revoke all on function app_private.read_shared_stock_assembly_manifest(uuid) from public,anon,authenticated,service_role;
commit;
