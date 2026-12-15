-- Catalog review for explicitly created company products and their exact price book.
begin;
create function app_private.company_product_publication_snapshot(p_owner uuid,p_product uuid,p_write boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_company_product_manager(p_owner,p_write);
 product public.products;family app_private.fulfillment_product_families;variant public.product_variants;
 pack app_private.fulfillment_variant_packs;link app_private.fulfillment_selling_price_variants;
 binding app_private.fulfillment_selling_price_sellers;book app_private.fulfillment_selling_price_books;
 packs jsonb:='[]';key text;retail jsonb;tier2 jsonb;tier3 jsonb;price jsonb;
begin
 if not exists(select 1 from app_private.fulfillment_selling_price_events e where e.owner_tenant_id=p_owner
  and e.event_kind='company_product_added' and e.result->'product'->>'product_id'=p_product::text) then
  raise exception 'company_product_creation_required' using errcode='23514';end if;
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_owner and status='active' for share nowait;
 select * into book from app_private.fulfillment_selling_price_books where id=binding.book_id;
 if book.id is null then raise exception 'company_price_book_required' using errcode='23514';end if;
 if p_write then select * into product from public.products where id=p_product and tenant_id=p_owner for update nowait;
 else select * into product from public.products where id=p_product and tenant_id=p_owner for share nowait;end if;
 select * into family from app_private.fulfillment_product_families where product_id=p_product and tenant_id=p_owner;
 if product.id is null or family.product_id is null or product.deleted_at is not null or product.status<>'draft' or product.public_visible then
  raise exception 'fulfillment_publication_initial_draft_required' using errcode='23514';end if;
 if p_write then perform 1 from public.product_variants where product_id=p_product order by id for update nowait;
 else perform 1 from public.product_variants where product_id=p_product order by id for share nowait;end if;
 for variant in select * from public.product_variants where product_id=p_product order by id loop
  select * into pack from app_private.fulfillment_variant_packs where variant_id=variant.id and product_id=p_product;
  select * into link from app_private.fulfillment_selling_price_variants where variant_id=variant.id and seller_tenant_id=p_owner for share nowait;
  if pack.variant_id is null or pack.inventory_only or link.variant_id is null or link.book_id<>binding.book_id or link.pack_count<>pack.units_per_pack
   or link.offer_kind<>'standard' or variant.tenant_id<>p_owner or variant.deleted_at is not null or variant.status<>'hidden' or variant.public_visible
   or variant.currency<>'USD' or variant.price_cents not between 1 and 100000000
   or variant.sku is distinct from pack.sku or variant.sku is distinct from family.family_code||(case when pack.units_per_pack=1 then '-S1' else '-K'||pack.units_per_pack::text end) then
   raise exception 'company_product_pack_price_required' using errcode='23514';end if;
  key:=case pack.units_per_pack when 1 then 'single' when 6 then 'six' when 10 then 'ten' when 12 then 'twelve' end;
  retail:=book.retail_rows->link.retail_index->'prices'->key;
  tier2:=coalesce(book.wholesale_rows->link.wholesale_index->'tier_2'->key,'null'::jsonb);
  tier3:=coalesce(book.wholesale_rows->link.wholesale_index->'tier_3'->key,'null'::jsonb);
  foreach price in array array[retail,tier2,tier3] loop
   if price='null'::jsonb then continue;end if;
   if price is null or jsonb_typeof(price)<>'number' or price::text !~ '^[1-9][0-9]{0,9}$' or price::numeric>1000000000 then
    raise exception 'company_product_pack_price_required' using errcode='23514';end if;
  end loop;
  if retail is null or retail='null'::jsonb then raise exception 'company_product_pack_price_required' using errcode='23514';end if;
  packs:=packs||jsonb_build_array(jsonb_build_object('variant_id',variant.id,'sku',variant.sku,'units_per_pack',pack.units_per_pack,
   'price_cents',variant.price_cents,'currency',variant.currency,'status',variant.status,'public_visible',variant.public_visible,
   'updated_at',to_char(variant.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
   'approved_selling_prices',jsonb_build_object('retail_cents',retail,'tier_2_cents',tier2,'tier_3_cents',tier3,'link_version',link.version)));
 end loop;
 if jsonb_array_length(packs) not between 1 and 4 or exists(select 1 from public.bulk_buyer_catalog where tenant_id=p_owner
  and variant_id in(select id from public.product_variants where product_id=p_product)) then
  raise exception 'fulfillment_publication_initial_draft_required' using errcode='23514';end if;
 perform app_private.require_company_product_manager(p_owner,p_write);
 return jsonb_build_object('owner_tenant_id',p_owner,'product_id',p_product,'name',product.name,'family_code',family.family_code,
  'classification',product.classification,'requires_age_gate',product.requires_age_gate,'compliance_summary',product.compliance_summary,
  'status',product.status,'public_visible',product.public_visible,'pricing_mode','approved_book',
  'price_book',jsonb_build_object('id',book.id,'version',book.version,'binding_version',binding.version),
  'product_updated_at',to_char(product.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'packs',packs)||
   app_private.effective_product_specification_fields(p_owner,p_product);
exception when lock_not_available then raise exception 'fulfillment_publication_busy' using errcode='40001';
end$$;
revoke all on function app_private.company_product_publication_snapshot(uuid,uuid,boolean) from public,anon,authenticated,service_role;
create or replace function app_private.require_product_publication_authority(p_owner uuid) returns uuid
language plpgsql security definer set search_path='' as $$
begin
 return app_private.require_company_product_manager(p_owner,true);
exception when lock_not_available then raise exception 'fulfillment_publication_busy' using errcode='40001';
end$$;
revoke all on function app_private.require_product_publication_authority(uuid) from public,anon,authenticated,service_role;
do $guard$
declare definition text;anchor text:=' actor:=app_private.require_product_publication_authority(p_owner);';
begin
 definition:=pg_get_functiondef('app_private.product_publication_snapshot(uuid,uuid,boolean)'::regprocedure);
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'product_publication_source_changed';end if;
 execute replace(definition,anchor,anchor||$branch$
 if exists(select 1 from app_private.fulfillment_selling_price_events e where e.owner_tenant_id=p_owner
  and e.event_kind='company_product_added' and e.result->'product'->>'product_id'=p_product::text) then
  return app_private.company_product_publication_snapshot(p_owner,p_product,p_write);
 end if;
$branch$);
end $guard$;
commit;
