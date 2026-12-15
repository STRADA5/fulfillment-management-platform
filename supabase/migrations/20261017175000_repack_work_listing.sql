-- LOCAL ONLY. Requires new exact hosted approval, backup and compatibility review.
-- Bounded manager-only recovery index. Does not release/complete physical work.
begin;
create index fulfillment_repack_work_recovery_index on app_private.fulfillment_repack_work
  (owner_tenant_id,location_id,created_at desc,id desc) where status='staged';
create function public.list_fulfillment_repack_work(p_owner uuid,p_custodian uuid,p_location uuid,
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
      'plan_at_stage',work.plan_at_stage));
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
