-- LOCAL ONLY. Exact hosted approval and compatibility/ACL/recovery review.
-- Bounded protective discovery, never a sale-ready candidate list.
begin;
create function public.list_fulfillment_buyer_catalog_offerings(p_owner uuid,p_after uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare items jsonb; more boolean; next_value uuid;
begin
 perform app_private.require_product_publication_authority(p_owner);
 if p_owner is null then raise exception 'fulfillment_catalog_withdrawal_input_invalid' using errcode='22023';end if;
 with candidates as materialized (
  select c.id catalog_id,c.account_id,a.name account_name,a.active account_active,c.variant_id,p.name product_name,
   pack.sku,pack.units_per_pack,c.batch_id,b.lot_number,c.active,c.version
  from public.bulk_buyer_catalog c
  join public.bulk_buyer_accounts a on a.id=c.account_id and a.tenant_id=c.tenant_id
  join app_private.fulfillment_variant_packs pack on pack.variant_id=c.variant_id
  join public.product_variants v on v.id=pack.variant_id and v.tenant_id=c.tenant_id and v.product_id=pack.product_id
  join public.products p on p.id=pack.product_id and p.tenant_id=c.tenant_id
  join public.batches b on b.id=c.batch_id and b.tenant_id=c.tenant_id and b.variant_id=c.variant_id and b.product_id=pack.product_id
  where c.tenant_id=p_owner and (p_after is null or c.id>p_after)
  order by c.id limit 51
 ),page as (select * from candidates order by catalog_id limit 50)
 select coalesce((select jsonb_agg(to_jsonb(page) order by catalog_id) from page),'[]'::jsonb),
  (select count(*)>50 from candidates),(select catalog_id from page order by catalog_id desc limit 1)
 into items,more,next_value;
 -- No stock/source/status filter: held, depleted, archived and inactive
 -- offerings must remain discoverable for protective withdrawal/history.
 perform app_private.require_product_publication_authority(p_owner);
 return jsonb_build_object('owner_tenant_id',p_owner,'preview_only',true,'inventory_changed',false,'catalog_saved',false,
  'items',items,'next_cursor',case when more then next_value else null end);
end $$;
revoke all on function public.list_fulfillment_buyer_catalog_offerings(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.list_fulfillment_buyer_catalog_offerings(uuid,uuid) to authenticated;
commit;
