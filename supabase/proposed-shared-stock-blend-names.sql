-- Display aliases only. Product identities, price anchors and ownership are unchanged.
begin;
create function app_private.fulfillment_blend_display_name(p_name text,p_code text)returns text
language plpgsql immutable security invoker set search_path=''as $$
declare nickname text:=case p_code when 'KLW80'then'KLOW'when'GLOW70'then'GLOW'when'BB10'then'Wolverine'when'BB20'then'Wolverine'else null end;
begin
 if nickname is null or lower(p_name)~('^'||lower(nickname)||'([[:space:][:punct:]]|$)')then return p_name;end if;
 return nickname||' — '||p_name;
end $$;
revoke all on function app_private.fulfillment_blend_display_name(text,text)from public,anon,authenticated,service_role;
do $guard$begin
 if md5(replace(pg_get_functiondef('public.read_fulfillment_shared_stock(uuid,text,text,integer)'::regprocedure),E'\r\n',E'\n'))<>'9ca9969604ad1baf309ee1af18cd2dbd'then raise exception 'shared_stock_blend_predecessor_changed';end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.read_fulfillment_shared_stock(p_client uuid, p_category text DEFAULT 'all'::text, p_query text DEFAULT ''::text, p_page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare workspace jsonb; owners uuid[]; providers uuid[];
begin
 workspace:=app_private.require_fulfillment_workspace(p_client);
 if p_category is null or (p_category<>'all' and not app_private.valid_inventory_category(p_category))
 or p_query is null or length(p_query)>100 or p_page is null or p_page not between 1 and 1000000
 then raise exception 'shared_stock_filter_invalid' using errcode='22023';end if;
 select array_agg(distinct f.operator_tenant_id),array_agg(distinct f.id) into owners,providers
 from public.fulfillment_provider_accounts f
 join public.tenants t on t.id=f.operator_tenant_id and t.status='active' and t.deleted_at is null
 join public.fulfillment_provider_services service on service.provider_id=f.id and service.service_key='fulfillment' and service.status='enabled'
 where f.status='active' and (f.operator_tenant_id=p_client or exists(
  select 1 from public.fulfillment_client_relationships r
  join public.fulfillment_client_entitlements e on e.client_tenant_id=r.client_tenant_id and e.status='active'
  join public.fulfillment_client_services service on service.relationship_id=r.id and service.service_key='fulfillment' and service.status='enabled'
  where r.client_tenant_id=p_client and r.provider_id=f.id and r.status='active'));
 return (with stock as materialized (
  select s.id as balance_id,b.id as batch_id,p.id as product_id,app_private.fulfillment_blend_display_name(p.name,(select coalesce(book.wholesale_rows->mapping.wholesale_index->>'source_code',book.retail_rows->mapping.retail_index->>'source_code') from app_private.fulfillment_selling_price_variants mapping join app_private.fulfillment_selling_price_books book on book.id=mapping.book_id join app_private.fulfillment_selling_price_sellers seller on seller.seller_tenant_id=mapping.seller_tenant_id and seller.book_id=mapping.book_id and seller.status='active' where mapping.variant_id=v.id and mapping.seller_tenant_id=p.tenant_id limit 1)) as product_name,v.sku,
   coalesce((select coalesce(book.wholesale_rows->mapping.wholesale_index->>'specification',book.retail_rows->mapping.retail_index->>'specification')
    from app_private.fulfillment_selling_price_variants mapping join app_private.fulfillment_selling_price_books book on book.id=mapping.book_id
    join app_private.fulfillment_selling_price_sellers seller on seller.seller_tenant_id=mapping.seller_tenant_id and seller.book_id=mapping.book_id and seller.status='active'
    where mapping.variant_id=v.id and mapping.seller_tenant_id=p.tenant_id limit 1),'') as specification,
   coalesce(c.slug,'unclassified') as category,owner.id as owner_id,owner.name as owner_name,
   l.name as location_name,b.lot_number,b.expires_at,b.status,
   pack.units_per_pack,s.quantity_on_hand as packages_on_hand,
   case when b.status='available' and (b.expires_at is null or b.expires_at>current_date)
    and app_private.buyer_catalog_repack_lot_visible(b.id)
    then least(b.quantity_available,s.quantity_on_hand) else 0 end as packages_available
  from public.fulfillment_stock_balances s join public.batches b on b.id=s.batch_id and b.tenant_id=s.stock_owner_tenant_id
  join public.products p on p.id=b.product_id and p.tenant_id=b.tenant_id and p.status='active' and p.deleted_at is null
  join public.product_variants v on v.id=b.variant_id and v.product_id=p.id and v.tenant_id=p.tenant_id and v.deleted_at is null
  join app_private.fulfillment_variant_packs pack on pack.variant_id=v.id and pack.product_id=p.id and pack.sku=v.sku
  join public.tenants owner on owner.id=s.stock_owner_tenant_id
  join public.fulfillment_locations l on l.id=s.location_id and l.status='active'
  left join public.product_categories c on c.id=p.category_id and c.tenant_id=p.tenant_id
  where s.stock_owner_tenant_id=any(coalesce(owners,'{}'::uuid[]))
   and s.custodian_provider_id=any(coalesce(providers,'{}'::uuid[])) and l.provider_id=s.custodian_provider_id and b.deleted_at is null
   and s.quantity_on_hand>0 and exists(select 1 from app_private.fulfillment_product_publication_events e where e.owner_tenant_id=p.tenant_id and e.product_id=p.id)
   and (p_category='all' or c.slug=p_category)
 ), filtered as (
  select * from stock where position(lower(btrim(p_query)) in lower(product_name||' '||specification||' '||coalesce(sku,'')||' '||lot_number||' '||owner_name||' '||location_name))>0
   or (regexp_replace(lower(p_query),'[^a-z0-9]','','g')<>'' and position(regexp_replace(lower(p_query),'[^a-z0-9]','','g') in regexp_replace(lower(product_name||' '||specification||' '||coalesce(sku,'')||' '||lot_number),'[^a-z0-9]','','g'))>0)
 ), rows as (
  select * from filtered order by product_name,sku,expires_at nulls last,batch_id limit 200 offset (p_page-1)*200
 ) select jsonb_build_object('client_id',p_client,'category',p_category,'query',p_query,'page',p_page,
  'source_count',coalesce(cardinality(owners),0),'total',(select count(*)from filtered),
  'rows',coalesce((select jsonb_agg(to_jsonb(rows)order by product_name,sku,expires_at nulls last,batch_id)from rows),'[]'::jsonb)));
end $function$
;
commit;
