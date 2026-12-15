-- LOCAL ONLY. Separate hosted approval/backup/compatibility review required.
-- Receipt is not quality release, stock initialization, publication or payment.
begin;

create table app_private.fulfillment_package_receipts (
  id uuid primary key,
  batch_id uuid not null unique references public.batches(id) on delete restrict,
  owner_tenant_id uuid not null references public.tenants(id) on delete restrict,
  custodian_provider_id uuid references public.fulfillment_provider_accounts(id) on delete restrict,
  location_id uuid not null references public.fulfillment_locations(id) on delete restrict,
  variant_id uuid not null references app_private.fulfillment_variant_packs(variant_id) on delete restrict,
  receiving_reference text not null check (char_length(receiving_reference) between 1 and 120),
  supplier_lot_number text not null check (char_length(supplier_lot_number) between 1 and 120),
  sku text not null,
  units_per_pack integer not null check (units_per_pack in (1,6,10,12)),
  package_count integer not null check (package_count > 0),
  item_count bigint generated always as (package_count::bigint * units_per_pack) stored,
  manufactured_at date,
  expires_at date,
  expired_at_receipt boolean not null,
  condition_notes text not null,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  request_id uuid not null,
  created_at timestamptz not null default now(),
  unique (owner_tenant_id, receiving_reference),
  unique (actor_user_id, request_id)
);
alter table app_private.fulfillment_package_receipts enable row level security;
revoke all on app_private.fulfillment_package_receipts from public,anon,authenticated,service_role;
create trigger protect_fulfillment_package_receipts before update or delete
  on app_private.fulfillment_package_receipts for each row execute function app_private.reject_fulfillment_immutable_change();

create function app_private.guard_fulfillment_received_batch_identity()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from app_private.fulfillment_package_receipts where batch_id=old.id) then
    if tg_op='DELETE' then raise exception 'fulfillment_received_batch_immutable' using errcode='42501'; end if;
    if (new.id,new.tenant_id,new.product_id,new.variant_id,new.lot_number,new.manufactured_at,new.expires_at,new.quantity_received,new.deleted_at)
      is distinct from
      (old.id,old.tenant_id,old.product_id,old.variant_id,old.lot_number,old.manufactured_at,old.expires_at,old.quantity_received,old.deleted_at) then
      raise exception 'fulfillment_received_batch_immutable' using errcode='42501';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function app_private.guard_fulfillment_received_batch_identity() from public,anon,authenticated,service_role;
create trigger guard_fulfillment_received_batch_identity before update or delete on public.batches
  for each row execute function app_private.guard_fulfillment_received_batch_identity();

create function app_private.require_fulfillment_package_receiver(p_owner uuid,p_custodian uuid,p_location uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor(); operator_id uuid;
begin
  if auth.role() is distinct from 'authenticated' then
    raise exception 'fulfillment_access_denied' using errcode='42501';
  end if;
  -- Lock an existing location against retirement/hold for this transaction.
  perform 1 from public.fulfillment_locations where id=p_location for share;
  perform app_private.validate_fulfillment_stock_location(p_owner,p_custodian,p_location);
  if not exists(select 1 from public.tenants where id=p_owner and status='active' and deleted_at is null) then
    raise exception 'fulfillment_receiving_access_denied' using errcode='42501';
  end if;
  if p_custodian is null then
    if not app_private.has_fulfillment_client_capability(actor,p_owner,'client.stock.adjust') then
      raise exception 'fulfillment_receiving_access_denied' using errcode='42501';
    end if;
  else
    select operator_tenant_id into operator_id from public.fulfillment_provider_accounts where id=p_custodian and status='active';
    if (p_owner=operator_id and not app_private.is_fulfillment_provider_manager(actor,p_custodian)) or
      (p_owner<>operator_id and not app_private.has_fulfillment_client_capability(actor,p_owner,'client.stock.adjust')) then
      raise exception 'fulfillment_receiving_access_denied' using errcode='42501';
    end if;
  end if;
  if not app_private.can_work_fulfillment_location(actor,p_location,array['manager','receiver']) then
    raise exception 'fulfillment_receiving_location_required' using errcode='42501';
  end if;
  return actor;
end $$;
revoke all on function app_private.require_fulfillment_package_receiver(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function public.receive_fulfillment_product_packages(p_owner uuid,p_custodian uuid,p_location uuid,p_data jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=app_private.require_fulfillment_package_receiver(p_owner,p_custodian,p_location);
  variant uuid; product uuid; sku_value text; pack_size integer; packages integer;
  reference_value text; supplier_lot text; notes text; made date; expiry date;
  receipt uuid:=gen_random_uuid(); batch uuid:=gen_random_uuid(); payload jsonb; previous jsonb; result jsonb;
begin
  if p_data is null or jsonb_typeof(p_data)<>'object' or
    not(p_data ?& array['variant_id','receiving_reference','supplier_lot_number','package_count','manufactured_at','expires_at']) or
    p_data-array['variant_id','receiving_reference','supplier_lot_number','package_count','manufactured_at','expires_at','condition_notes']<>'{}'::jsonb then
    raise exception 'fulfillment_receiving_input_invalid' using errcode='22023';
  end if;
  if jsonb_typeof(p_data->'variant_id')<>'string' or (p_data->>'variant_id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' or
    jsonb_typeof(p_data->'receiving_reference')<>'string' or jsonb_typeof(p_data->'supplier_lot_number')<>'string' or
    jsonb_typeof(p_data->'package_count')<>'number' or (p_data->>'package_count') !~ '^[1-9][0-9]{0,9}$' or
    (p_data ? 'condition_notes' and jsonb_typeof(p_data->'condition_notes')<>'string') then
    raise exception 'fulfillment_receiving_input_invalid' using errcode='22023';
  end if;
  if (p_data->>'package_count')::numeric>2147483647 then
    raise exception 'fulfillment_receiving_input_invalid' using errcode='22023';
  end if;
  variant:=(p_data->>'variant_id')::uuid; packages:=(p_data->>'package_count')::integer;
  reference_value:=upper(btrim(p_data->>'receiving_reference')); supplier_lot:=btrim(p_data->>'supplier_lot_number');
  notes:=coalesce(btrim(p_data->>'condition_notes'),'');
  if char_length(reference_value) not between 1 and 120 or reference_value ~ '[[:cntrl:]]' or
    char_length(supplier_lot) not between 1 and 120 or supplier_lot ~ '[[:cntrl:]]' or char_length(notes)>2000 then
    raise exception 'fulfillment_receiving_input_invalid' using errcode='22023';
  end if;
  -- Unknown dates are explicit JSON null, never today's date by default.
  if (jsonb_typeof(p_data->'manufactured_at') not in ('string','null')) or
    (jsonb_typeof(p_data->'expires_at') not in ('string','null')) or
    (p_data->>'manufactured_at' is not null and (p_data->>'manufactured_at') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') or
    (p_data->>'expires_at' is not null and (p_data->>'expires_at') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') then
    raise exception 'fulfillment_receiving_input_invalid' using errcode='22023';
  end if;
  begin
    made:=(p_data->>'manufactured_at')::date; expiry:=(p_data->>'expires_at')::date;
  exception when invalid_datetime_format or datetime_field_overflow then
    raise exception 'fulfillment_receiving_input_invalid' using errcode='22023';
  end;
  if made>current_date or expiry<made then
    raise exception 'fulfillment_receiving_input_invalid' using errcode='22023';
  end if;
  payload:=jsonb_build_object('owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,
    'variant_id',variant,'receiving_reference',reference_value,'supplier_lot_number',supplier_lot,
    'package_count',packages,'manufactured_at',made,'expires_at',expiry,'condition_notes',notes);
  previous:=app_private.begin_fulfillment_access_request(actor,p_request,'receive_product_packages',payload);
  -- A competing request may have held this transaction at the request lock.
  -- Recheck revocation after the wait, including when returning a receipt.
  perform app_private.require_fulfillment_package_receiver(p_owner,p_custodian,p_location);
  if previous is not null then return previous||'{"replayed":true}'::jsonb; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text||':package-receipt:'||reference_value,0));
  perform app_private.require_fulfillment_package_receiver(p_owner,p_custodian,p_location);
  if exists(select 1 from app_private.fulfillment_package_receipts where owner_tenant_id=p_owner and receiving_reference=reference_value) then
    raise exception 'fulfillment_receiving_reference_exists' using errcode='23505';
  end if;
  select v.product_id,v.sku,vp.units_per_pack into product,sku_value,pack_size
    from public.product_variants v join public.products p on p.id=v.product_id
    join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id
    join app_private.fulfillment_product_families f on f.product_id=p.id
    where v.id=variant and v.tenant_id=p_owner and p.tenant_id=p_owner and f.tenant_id=p_owner
      and v.deleted_at is null and p.deleted_at is null and v.status in ('active','hidden') and p.status in ('active','draft')
    for share of v,p;
  if not found then raise exception 'fulfillment_receiving_pack_unavailable' using errcode='23514'; end if;
  -- Separate canonical internal lot avoids tenant-wide supplier-lot collisions
  -- across pack sizes. Original supplier lot remains immutable on the receipt.
  insert into public.batches(id,tenant_id,product_id,variant_id,lot_number,status,manufactured_at,expires_at,quantity_received,quantity_available)
    values(batch,p_owner,product,variant,'RECV-'||receipt::text,'quarantined',made,expiry,packages,0);
  insert into app_private.fulfillment_package_receipts(id,batch_id,owner_tenant_id,custodian_provider_id,location_id,variant_id,
    receiving_reference,supplier_lot_number,sku,units_per_pack,package_count,manufactured_at,expires_at,expired_at_receipt,condition_notes,actor_user_id,request_id)
    values(receipt,batch,p_owner,p_custodian,p_location,variant,reference_value,supplier_lot,sku_value,pack_size,packages,
      made,expiry,coalesce(expiry<current_date,false),notes,actor,p_request);
  result:=payload||jsonb_build_object('receipt_id',receipt,'batch_id',batch,'sku',sku_value,'units_per_pack',pack_size,
    'item_count',packages::bigint*pack_size,'status','received_into_quarantine','batch_status_at_receipt','quarantined',
    'quantity_available_at_receipt',0,'expired_at_receipt',coalesce(expiry<current_date,false),'replayed',false);
  perform app_private.finish_fulfillment_access_request(actor,p_request,'receive_product_packages',payload,result);
  return result;
end $$;
revoke all on function public.receive_fulfillment_product_packages(uuid,uuid,uuid,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.receive_fulfillment_product_packages(uuid,uuid,uuid,jsonb,uuid) to authenticated;

create function public.read_fulfillment_package_receipts(p_owner uuid,p_custodian uuid,p_location uuid,p_page integer default 1)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_package_receiver(p_owner,p_custodian,p_location); rows jsonb;
begin
  if p_page is null or p_page not between 1 and 1000000 then
    raise exception 'fulfillment_receiving_page_invalid' using errcode='22023';
  end if;
  select coalesce(jsonb_agg(item order by created_at desc,id),'[]'::jsonb) into rows from (
    select r.id,r.created_at,jsonb_build_object('receipt_id',r.id,'batch_id',r.batch_id,'variant_id',r.variant_id,
      'sku',r.sku,'units_per_pack',r.units_per_pack,'package_count',r.package_count,'item_count',r.item_count,
      'receiving_reference',r.receiving_reference,'supplier_lot_number',r.supplier_lot_number,
      'manufactured_at',r.manufactured_at,'expires_at',r.expires_at,'expired_at_receipt',r.expired_at_receipt,
      'condition_notes',r.condition_notes,'actor_user_id',r.actor_user_id,'received_at',r.created_at,
      'current_batch_status',b.status,'current_quantity_available',b.quantity_available) item
    from app_private.fulfillment_package_receipts r join public.batches b on b.id=r.batch_id
    where r.owner_tenant_id=p_owner and r.custodian_provider_id is not distinct from p_custodian and r.location_id=p_location
    order by r.created_at desc,r.id limit 50 offset ((p_page-1)*50)
  ) page_rows;
  return jsonb_build_object('owner_tenant_id',p_owner,'custodian_provider_id',p_custodian,'location_id',p_location,
    'page',p_page,'page_size',50,'receipts',rows);
end $$;
revoke all on function public.read_fulfillment_package_receipts(uuid,uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_package_receipts(uuid,uuid,uuid,integer) to authenticated;
commit;
