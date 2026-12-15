begin;
do $guard$begin if md5(replace(pg_get_functiondef('app_private.shared_pos_catalog(uuid)'::regprocedure),E'\r\n',E'\n'))<>'b89bdde66e147eeba10029a11222d15b'then raise exception 'shared_pos_price_identity_predecessor_changed';end if;end $guard$;
CREATE OR REPLACE FUNCTION app_private.shared_pos_catalog(p_client uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare setup jsonb; stock jsonb; result jsonb;
begin
 perform app_private.require_company_quote_actor(p_client);
 setup:=public.read_fulfillment_client_quote_setup(p_client);
 stock:=public.read_fulfillment_shared_stock(p_client,'all','',1);
 if (stock->>'total')::integer>200 then
  raise exception 'shared_pos_catalog_pagination_required' using errcode='23514';
 end if;
 -- Source price identities are read from the current registered warehouse
 -- book. Match exact code + complete specification, never a name/strength guess.
 with physical as materialized (
  select (r->>'product_id')::uuid product_id,(r->>'owner_id')::uuid owner_id,
   sum((r->>'packages_available')::bigint*(r->>'units_per_pack')::integer) available_units
  from jsonb_array_elements(stock->'rows')r group by 1,2
 ), source_owners as (
  select distinct f.operator_tenant_id owner_id from public.fulfillment_provider_accounts f
  join public.tenants t on t.id=f.operator_tenant_id and t.status='active'and t.deleted_at is null
  join public.fulfillment_provider_services s on s.provider_id=f.id and s.service_key='fulfillment'and s.status='enabled'
  where f.status='active'and(f.operator_tenant_id=p_client or exists(
   select 1 from public.fulfillment_client_relationships r
   join public.fulfillment_client_services cs on cs.relationship_id=r.id and cs.service_key='fulfillment'and cs.status='enabled'
   join public.fulfillment_client_entitlements e on e.client_tenant_id=r.client_tenant_id and e.status='active'
   where r.provider_id=f.id and r.client_tenant_id=p_client and r.status='active'))
 ), identities as materialized (
  select distinct variant.product_id,p.owner_id,coalesce(stock.available_units,0) available_units,
   source.value->>'source_code' source_code,source.value->>'name' source_name,source.value->>'specification' specification
  from source_owners p
  join app_private.fulfillment_selling_price_sellers seller on seller.seller_tenant_id=p.owner_id and seller.status='active'
  join app_private.fulfillment_selling_price_books book on book.id=seller.book_id
  join app_private.fulfillment_selling_price_variants mapping on mapping.seller_tenant_id=p.owner_id and mapping.book_id=book.id
  join public.product_variants variant on variant.id=mapping.variant_id and variant.tenant_id=p.owner_id and variant.deleted_at is null
  join public.products product on product.id=variant.product_id and product.tenant_id=p.owner_id and product.status='active'and product.deleted_at is null
  left join physical stock on stock.product_id=variant.product_id and stock.owner_id=p.owner_id
  cross join lateral (values(book.retail_rows->mapping.retail_index),(book.wholesale_rows->mapping.wholesale_index))source(value)
  where source.value is not null and source.value->>'catalog_status' is distinct from 'removed'
   and exists(select 1 from app_private.fulfillment_product_publication_events e where e.product_id=product.id and e.owner_tenant_id=p.owner_id)
 ), price_rows as (
  select 'retail'::text mode,x.ordinality-1 source_index,x.value source
   from jsonb_array_elements(setup->'retail_rows')with ordinality x(value,ordinality)
  union all select 'tier_2',x.ordinality-1,x.value
   from jsonb_array_elements(setup->'wholesale_rows')with ordinality x(value,ordinality)
  union all select 'top_tier',x.ordinality-1,x.value
   from jsonb_array_elements(coalesce(setup->'top_tier'->'rows','[]'::jsonb))with ordinality x(value,ordinality)
 ), matches as (
  select r.mode,r.source_index,i.product_id,i.owner_id,i.available_units
  from price_rows r join identities i on (
   (i.source_code=r.source->>'source_code' and i.specification=r.source->>'specification')
   or exists(select 1 from app_private.shared_stock_price_identity_links a
    where a.client_id=p_client and a.source_product_id=i.product_id and a.source_owner_id=i.owner_id
     and a.seller_code=r.source->>'source_code' and a.seller_name=r.source->>'name'
     and a.seller_specification=r.source->>'specification' and a.source_code=i.source_code
     and a.source_name=i.source_name and a.source_specification=i.specification))
  where r.source->>'catalog_status' is distinct from 'removed'
 ), exact as (
  select mode,source_index,min(product_id::text)::uuid product_id,min(owner_id::text)::uuid owner_id,
   min(available_units) available_units
  from matches group by mode,source_index having count(distinct(product_id,owner_id))=1
 )
 select coalesce(jsonb_agg(to_jsonb(exact)order by mode,source_index),'[]'::jsonb) into result from exact;
 return jsonb_build_object('client_id',p_client,'setup',setup,'stock',stock,'price_stock_links',result);
end $function$
;
commit;