-- Local proposal, outside ordered migrations. Private staff rehearsal only.
-- No shopper RPC, entitlement, order, payment or inventory deduction.
begin;
create table app_private.shared_stock_assembly_holds (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.tenants(id),
  custodian_id uuid references public.fulfillment_provider_accounts(id),
  location_id uuid not null references public.fulfillment_locations(id),
  product_id uuid not null references public.products(id),
  account_id uuid references public.bulk_buyer_accounts(id),
  actor_id uuid not null references auth.users(id),
  request_id uuid not null,
  targets jsonb not null,
  reviewed_targets jsonb not null,
  requested_units bigint not null check(requested_units>0),
  created_at timestamptz not null default clock_timestamp(),
  unique(actor_id,request_id)
);
create table app_private.shared_stock_assembly_sources (
  hold_id uuid not null references app_private.shared_stock_assembly_holds(id),
  batch_id uuid not null references public.batches(id),
  balance_id uuid not null references public.fulfillment_stock_balances(id),
  receipt_id uuid not null references app_private.fulfillment_package_receipts(id),
  quality_id uuid not null references app_private.fulfillment_package_quality_events(id),
  held_at timestamptz not null,
  balance_version integer not null check(balance_version>0),
  held_packages integer not null check(held_packages>0),
  packages_for_assembly integer not null check(packages_for_assembly between 1 and held_packages),
  units_per_pack integer not null check(units_per_pack in (1,6,10,12)),
  units_for_demand bigint not null check(units_for_demand>0 and units_for_demand<=packages_for_assembly::bigint*units_per_pack),
  supplier_lot text not null,
  expires_on date not null,
  primary key(hold_id,batch_id)
);
create index shared_stock_assembly_sources_batch on app_private.shared_stock_assembly_sources(batch_id);
create table app_private.shared_stock_assembly_releases (
  hold_id uuid primary key references app_private.shared_stock_assembly_holds(id),
  actor_id uuid not null references auth.users(id),
  request_id uuid not null,
  inspection jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  unique(actor_id,request_id)
);
create table app_private.shared_stock_assembly_completions (
  hold_id uuid primary key references app_private.shared_stock_assembly_holds(id),
  actor_id uuid not null references auth.users(id),
  request_id uuid not null,
  review jsonb not null,
  result jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  unique(actor_id,request_id)
);
alter table app_private.shared_stock_assembly_holds enable row level security;
alter table app_private.shared_stock_assembly_sources enable row level security;
alter table app_private.shared_stock_assembly_releases enable row level security;
alter table app_private.shared_stock_assembly_completions enable row level security;
revoke all on app_private.shared_stock_assembly_holds,app_private.shared_stock_assembly_sources,app_private.shared_stock_assembly_releases,app_private.shared_stock_assembly_completions from public,anon,authenticated,service_role;
create trigger shared_stock_assembly_hold_immutable before update or delete on app_private.shared_stock_assembly_holds
  for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger shared_stock_assembly_source_immutable before update or delete on app_private.shared_stock_assembly_sources
  for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger shared_stock_assembly_release_immutable before update or delete on app_private.shared_stock_assembly_releases
  for each row execute function app_private.reject_fulfillment_immutable_change();
create trigger shared_stock_assembly_completion_immutable before update or delete on app_private.shared_stock_assembly_completions
  for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.guard_shared_stock_assembly_sources()
returns trigger language plpgsql security definer set search_path='' as $$
declare ids uuid[]:='{}';
begin
  if tg_table_name='batches' then
    ids:=array[old.id];
  else
    if tg_op<>'INSERT' then ids:=array_append(ids,old.batch_id); end if;
    if tg_op<>'DELETE' then ids:=array_append(ids,new.batch_id); end if;
    -- Existing batch-before-balance order. Refuse a conflicting write rather
    -- than wait with a balance/transfer/reservation row already locked.
    perform 1 from public.batches where id=any(ids) order by id for share nowait;
  end if;
  if exists(select 1 from app_private.shared_stock_assembly_sources s
    where s.batch_id=any(ids) and not exists(select 1 from app_private.shared_stock_assembly_releases r where r.hold_id=s.hold_id)
      and not exists(select 1 from app_private.shared_stock_assembly_completions c where c.hold_id=s.hold_id)) then
    if tg_table_name='batches' and tg_op='UPDATE' then
      -- Allow a later safety hold or recall. It must invalidate untouched release.
      if new.status in ('held','recalled','expired') and
        (old.status='held' or new.status=old.status) and
        (to_jsonb(new)-array['status','updated_at'])=(to_jsonb(old)-array['status','updated_at']) then
        new.updated_at:=greatest(clock_timestamp(),old.updated_at+interval '1 microsecond');
        return new;
      end if;
    end if;
    raise exception 'shared_stock_source_held' using errcode='23514';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function app_private.guard_shared_stock_assembly_sources() from public,anon,authenticated,service_role;
create trigger guard_shared_stock_assembly_batch before update or delete on public.batches
  for each row execute function app_private.guard_shared_stock_assembly_sources();
create trigger guard_shared_stock_assembly_balance before insert or update or delete on public.fulfillment_stock_balances
  for each row execute function app_private.guard_shared_stock_assembly_sources();
create trigger guard_shared_stock_assembly_ledger before insert on public.fulfillment_stock_ledger
  for each row execute function app_private.guard_shared_stock_assembly_sources();
create trigger guard_shared_stock_assembly_reservation before insert or update or delete on public.order_inventory_reservations
  for each row execute function app_private.guard_shared_stock_assembly_sources();
create trigger guard_shared_stock_assembly_transfer before insert or update or delete on public.fulfillment_transfer_lines
  for each row execute function app_private.guard_shared_stock_assembly_sources();

-- Staff rehearsal or a trusted checkout caller. The latter still must validate
-- the exact reviewed offer and policy before invoking this private stock helper.
create function app_private.require_shared_stock_hold_actor(p_owner uuid,p_custodian uuid,p_location uuid,p_account uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare buyer public.bulk_buyer_accounts; source jsonb;
begin
  if p_account is null then return app_private.require_fulfillment_package_reviewer(p_owner,p_custodian,p_location); end if;
  buyer:=app_private.lock_customer_order_intent_account(p_account);
  perform app_private.require_buyer_commerce_account(buyer);
  if (buyer.tenant_id,buyer.fulfillment_location_id) is distinct from (p_owner,p_location) then
    raise exception 'shared_stock_buyer_scope_denied' using errcode='42501'; end if;
  source:=app_private.buyer_source_target_context(p_owner,p_location);
  if (source->>'provider_id')::uuid is distinct from p_custodian then
    raise exception 'shared_stock_buyer_scope_denied' using errcode='42501'; end if;
  return app_private.require_customer_portal_actor();
end $$;
revoke all on function app_private.require_shared_stock_hold_actor(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function app_private.stage_shared_stock_assembly_hold(p_owner uuid,p_custodian uuid,p_location uuid,p_product uuid,p_targets jsonb,p_request uuid,p_account uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare actor uuid:=app_private.require_shared_stock_hold_actor(p_owner,p_custodian,p_location,p_account);
  previous app_private.shared_stock_assembly_holds; line record; source record; target record;
  hold uuid:=gen_random_uuid(); needed bigint:=0; remaining bigint; used bigint; opened integer;
  held_at timestamptz; reviewed jsonb:='{}'; singles bigint:=0;
begin
  if p_product is null or p_request is null or jsonb_typeof(p_targets) is distinct from 'object' or p_targets='{}' then
    raise exception 'shared_stock_hold_input_invalid' using errcode='22023'; end if;
  for line in select * from jsonb_each(p_targets) loop
    if line.key not in ('1','6','10','12') or jsonb_typeof(line.value)<>'number' or line.value::text !~ '^[1-9][0-9]{0,9}$' or line.value::text::numeric>2147483647 then
      raise exception 'shared_stock_hold_input_invalid' using errcode='22023'; end if;
    needed:=needed+line.key::integer*line.value::text::bigint;
  end loop;
  -- Lock the original key independently of the source pool. A successful retry
  -- returns the original proof even when the sources are no longer available.
  if not pg_try_advisory_xact_lock(hashtextextended('shared-stock-stage:'||actor::text||':'||p_request::text,0)) then
    raise exception 'shared_stock_hold_busy' using errcode='40001'; end if;
  select * into previous from app_private.shared_stock_assembly_holds where actor_id=actor and request_id=p_request;
  if found then
    if (previous.owner_id,previous.custodian_id,previous.location_id,previous.product_id,previous.account_id,previous.targets)
        is distinct from (p_owner,p_custodian,p_location,p_product,p_account,p_targets) then
      raise exception 'shared_stock_hold_request_conflict' using errcode='23505'; end if;
    return jsonb_build_object('hold_id',previous.id,'requested_units',previous.requested_units,'replayed',true,
      'status',case when exists(select 1 from app_private.shared_stock_assembly_releases where hold_id=previous.id) then 'released_untouched'
        when exists(select 1 from app_private.shared_stock_assembly_completions where hold_id=previous.id) then 'awaiting_quality_review' else 'awaiting_assembly' end);
  end if;

  -- Use a stable lock order on real physical rows. After the locks, derive
  -- candidates again under READ COMMITTED; never trust a client stock snapshot.
  perform 1 from public.batches b join app_private.fulfillment_package_receipts r on r.batch_id=b.id
    where b.product_id=p_product and b.tenant_id=p_owner and r.owner_tenant_id=p_owner
      and r.custodian_provider_id is not distinct from p_custodian and r.location_id=p_location
    order by b.id for update of b nowait;
  perform 1 from public.fulfillment_stock_balances s join public.batches b on b.id=s.batch_id
    join app_private.fulfillment_package_receipts r on r.batch_id=b.id
    where b.product_id=p_product and b.tenant_id=p_owner and r.owner_tenant_id=p_owner
      and r.custodian_provider_id is not distinct from p_custodian and r.location_id=p_location
    order by s.batch_id,s.id for update of s nowait;
  perform app_private.require_shared_stock_hold_actor(p_owner,p_custodian,p_location,p_account);
  for target in select vp.units_per_pack,v.id,v.sku from app_private.fulfillment_variant_packs vp
    join public.product_variants v on v.id=vp.variant_id and v.product_id=vp.product_id and v.sku=vp.sku
    join public.products p on p.id=v.product_id
    where vp.product_id=p_product and v.tenant_id=p_owner and p.tenant_id=p_owner
      and v.deleted_at is null and p.deleted_at is null and v.status in ('active','hidden') and p.status in ('active','draft')
    order by v.id for share of v,p nowait loop
    reviewed:=reviewed||jsonb_build_object(target.units_per_pack::text,jsonb_build_object('variant_id',target.id,'sku',target.sku));
  end loop;
  if not reviewed ?& array(select jsonb_object_keys(p_targets)) then
    raise exception 'shared_stock_hold_target_missing' using errcode='23514'; end if;
  insert into app_private.shared_stock_assembly_holds(id,owner_id,custodian_id,location_id,product_id,account_id,actor_id,request_id,targets,reviewed_targets,requested_units)
    values(hold,p_owner,p_custodian,p_location,p_product,p_account,actor,p_request,p_targets,reviewed,needed);
  remaining:=needed;
  for source in select b.id,b.expires_at,r.id as receipt_id,r.units_per_pack,r.supplier_lot_number,
    q.id as quality_id,s.id as balance_id,s.quantity_on_hand,s.version
    from public.batches b join app_private.fulfillment_package_receipts r on r.batch_id=b.id and r.variant_id=b.variant_id
    join app_private.fulfillment_package_quality_events q on q.receipt_id=r.id and q.batch_id=b.id and q.decision='release'
    join public.fulfillment_stock_balances s on s.batch_id=b.id and s.stock_owner_tenant_id=r.owner_tenant_id
      and s.custodian_provider_id is not distinct from r.custodian_provider_id and s.location_id=r.location_id
    where b.product_id=p_product and b.tenant_id=p_owner and b.status='available' and b.deleted_at is null
      and b.expires_at>current_date and b.expires_at=r.expires_at and not r.expired_at_receipt
      and r.owner_tenant_id=p_owner and r.custodian_provider_id is not distinct from p_custodian and r.location_id=p_location
      and reviewed->(r.units_per_pack::text)->>'variant_id'=b.variant_id::text and reviewed->(r.units_per_pack::text)->>'sku'=r.sku
      and s.quantity_on_hand=b.quantity_available and s.quantity_on_hand>0
      and not exists(select 1 from public.fulfillment_stock_balances other where other.batch_id=b.id and other.id<>s.id and other.quantity_on_hand>0)
      and not exists(select 1 from public.order_inventory_reservations res where res.batch_id=b.id and res.status in ('reserved','allocated'))
      and not exists(select 1 from app_private.fulfillment_repack_work w where w.source_batch_id=b.id and w.status='staged')
      and not exists(select 1 from public.fulfillment_transfer_lines l join public.fulfillment_transfers t on t.id=l.transfer_id
        where l.batch_id=b.id and t.status in ('requested','dispatched','exception'))
    order by b.expires_at,b.id loop
    exit when remaining=0;
    used:=least(remaining,source.quantity_on_hand::bigint*source.units_per_pack);
    opened:=((used+source.units_per_pack-1)/source.units_per_pack)::integer;
    singles:=singles+opened::bigint*source.units_per_pack-used;
    update public.batches set status='held',updated_at=greatest(clock_timestamp(),updated_at+interval '1 microsecond')
      where id=source.id returning updated_at into held_at;
    insert into app_private.shared_stock_assembly_sources values(hold,source.id,source.balance_id,source.receipt_id,source.quality_id,
      held_at,source.version,source.quantity_on_hand,opened,source.units_per_pack,used,source.supplier_lot_number,source.expires_at);
    remaining:=remaining-used;
  end loop;
  if remaining>0 then raise exception 'shared_stock_hold_insufficient' using errcode='23514'; end if;
  if singles>0 and not reviewed ? '1' then raise exception 'shared_stock_hold_single_target_missing' using errcode='23514'; end if;
  perform app_private.require_shared_stock_hold_actor(p_owner,p_custodian,p_location,p_account);
  return jsonb_build_object('hold_id',hold,'requested_units',needed,'replayed',false,'status','awaiting_assembly');
exception when lock_not_available then raise exception 'shared_stock_hold_busy' using errcode='40001';
end $$;
revoke all on function app_private.stage_shared_stock_assembly_hold(uuid,uuid,uuid,uuid,jsonb,uuid,uuid) from public,anon,authenticated,service_role;

create function app_private.release_untouched_shared_stock_hold(p_hold uuid,p_inspection jsonb,p_request uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare hold app_private.shared_stock_assembly_holds; saved app_private.shared_stock_assembly_releases; actor uuid; counts jsonb;
begin
  select * into hold from app_private.shared_stock_assembly_holds where id=p_hold for update nowait;
  if hold.id is null then raise exception 'shared_stock_hold_unavailable' using errcode='23514'; end if;
  actor:=app_private.require_fulfillment_package_reviewer(hold.owner_id,hold.custodian_id,hold.location_id);
  if exists(select 1 from app_private.shared_stock_assembly_completions where hold_id=p_hold) then
    raise exception 'shared_stock_release_review_changed' using errcode='23514'; end if;
  if p_request is null or jsonb_typeof(p_inspection) is distinct from 'object' or
    p_inspection-array['counts','untouched','identity_checked','condition_checked','reference']<>'{}' or
    p_inspection->'untouched' is distinct from 'true' or p_inspection->'identity_checked' is distinct from 'true' or
    p_inspection->'condition_checked' is distinct from 'true' or jsonb_typeof(p_inspection->'reference') is distinct from 'string' or
    char_length(btrim(p_inspection->>'reference')) not between 1 and 120 then
    raise exception 'shared_stock_release_inspection_required' using errcode='22023'; end if;
  select * into saved from app_private.shared_stock_assembly_releases where hold_id=p_hold;
  if found then
    if (saved.actor_id,saved.request_id,saved.inspection) is distinct from (actor,p_request,p_inspection) then
      raise exception 'shared_stock_release_request_conflict' using errcode='23505'; end if;
    return jsonb_build_object('hold_id',p_hold,'status','released_untouched','replayed',true);
  end if;
  perform 1 from public.batches b join app_private.shared_stock_assembly_sources s on s.batch_id=b.id
    where s.hold_id=p_hold order by b.id for update of b nowait;
  perform 1 from public.fulfillment_stock_balances b join app_private.shared_stock_assembly_sources s on s.balance_id=b.id
    where s.hold_id=p_hold order by s.batch_id,b.id for update of b nowait;
  perform app_private.require_fulfillment_package_reviewer(hold.owner_id,hold.custodian_id,hold.location_id);
  select jsonb_object_agg(s.batch_id::text,s.held_packages) into counts from app_private.shared_stock_assembly_sources s where s.hold_id=p_hold;
  if counts is null or counts is distinct from p_inspection->'counts' or exists(
    select 1 from app_private.shared_stock_assembly_sources s join public.batches b on b.id=s.batch_id
    join public.fulfillment_stock_balances st on st.id=s.balance_id where s.hold_id=p_hold and (
      b.status<>'held' or b.updated_at<>s.held_at or b.expires_at is distinct from s.expires_on or s.expires_on<=current_date or
      b.deleted_at is not null or b.quantity_available<>s.held_packages or st.quantity_on_hand<>s.held_packages or st.version<>s.balance_version)) then
    raise exception 'shared_stock_release_review_changed' using errcode='23514'; end if;
  insert into app_private.shared_stock_assembly_releases values(p_hold,actor,p_request,p_inspection,clock_timestamp());
  update public.batches b set status='available',updated_at=greatest(clock_timestamp(),b.updated_at+interval '1 microsecond')
    from app_private.shared_stock_assembly_sources s where s.hold_id=p_hold and b.id=s.batch_id;
  return jsonb_build_object('hold_id',p_hold,'status','released_untouched','replayed',false);
exception when lock_not_available then raise exception 'shared_stock_hold_busy' using errcode='40001';
end $$;
revoke all on function app_private.release_untouched_shared_stock_hold(uuid,jsonb,uuid) from public,anon,authenticated,service_role;
commit;
