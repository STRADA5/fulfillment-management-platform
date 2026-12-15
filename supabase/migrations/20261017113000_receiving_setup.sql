-- LOCAL ONLY: read-only choices for receiving. No grants/provisioning/stock.
begin;
create function public.read_fulfillment_receiving_setup(p_owner uuid,p_page integer default 1)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor(); location public.fulfillment_locations;
  sources jsonb:='[]'; packs jsonb; total bigint;
begin
  if auth.role() is distinct from 'authenticated' or not exists(
    select 1 from public.tenants where id=p_owner and status='active' and deleted_at is null
  ) or not (
    app_private.has_fulfillment_client_capability(actor,p_owner,'client.stock.adjust') or exists(
      select 1 from public.fulfillment_provider_accounts where operator_tenant_id=p_owner and status='active'
        and app_private.is_fulfillment_provider_manager(actor,id)
    )
  ) then raise exception 'fulfillment_receiving_access_denied' using errcode='42501'; end if;
  if p_page is null or p_page not between 1 and 1000000 then
    raise exception 'fulfillment_receiving_page_invalid' using errcode='22023'; end if;
  for location in select l.* from public.fulfillment_locations l where l.status='active' and
    (l.client_tenant_id=p_owner or (l.provider_id is not null and exists(
      select 1 from public.fulfillment_provider_accounts p where p.id=l.provider_id and
        (p.operator_tenant_id=p_owner or exists(select 1 from public.fulfillment_client_relationships r
          where r.provider_id=p.id and r.client_tenant_id=p_owner and r.status='active'))
    ))) order by l.id
  loop
    begin
      perform app_private.require_fulfillment_package_receiver(p_owner,location.provider_id,location.id);
    exception when insufficient_privilege or check_violation then continue;
    end;
    sources:=sources||jsonb_build_array(jsonb_build_object('location_id',location.id,
      'custodian_provider_id',location.provider_id,'name',location.name,'code',location.code));
    if jsonb_array_length(sources)>100 then
      -- Never silently hide a usable location or expose an unbounded dropdown.
      raise exception 'fulfillment_receiving_source_limit' using errcode='22023'; end if;
  end loop;
  select count(*) into total from public.product_variants v
    join public.products p on p.id=v.product_id join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id
    where v.tenant_id=p_owner and p.tenant_id=p_owner and v.deleted_at is null and p.deleted_at is null
      and v.status in ('active','hidden') and p.status in ('active','draft');
  select coalesce(jsonb_agg(item order by sku,variant_id),'[]'::jsonb) into packs from (
    select v.sku,v.id variant_id,jsonb_build_object('variant_id',v.id,'product_id',p.id,'product_name',p.name,
      'sku',v.sku,'units_per_pack',vp.units_per_pack) item
    from public.product_variants v join public.products p on p.id=v.product_id
      join app_private.fulfillment_variant_packs vp on vp.variant_id=v.id
    where v.tenant_id=p_owner and p.tenant_id=p_owner and v.deleted_at is null and p.deleted_at is null
      and v.status in ('active','hidden') and p.status in ('active','draft')
    order by v.sku,v.id limit 50 offset ((p_page-1)*50)
  ) choices;
  return jsonb_build_object('owner_tenant_id',p_owner,'sources',sources,'packs',packs,
    'total',total,'page',p_page,'page_size',50);
end $$;
revoke all on function public.read_fulfillment_receiving_setup(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_receiving_setup(uuid,integer) to authenticated;
commit;
