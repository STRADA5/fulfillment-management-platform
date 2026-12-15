begin;
create function app_private.fulfillment_sale_pack_allowed(p_owner uuid,p_variant uuid)returns boolean
language sql stable security definer set search_path=''as $$
 select coalesce(bool_and(not(source.value?'sale_pack_sizes') or
  (jsonb_typeof(source.value->'sale_pack_sizes')='array'and source.value->'sale_pack_sizes'@>to_jsonb(array[m.pack_count]))),true)
 from app_private.fulfillment_selling_price_variants m
 join app_private.fulfillment_selling_price_sellers s on s.seller_tenant_id=m.seller_tenant_id and s.book_id=m.book_id and s.status='active'
 join app_private.fulfillment_selling_price_books b on b.id=s.book_id
 cross join lateral(values(b.retail_rows->m.retail_index),(b.wholesale_rows->m.wholesale_index))source(value)
 where m.seller_tenant_id=p_owner and m.variant_id=p_variant and source.value is not null
$$;
revoke all on function app_private.fulfillment_sale_pack_allowed(uuid,uuid)from public,anon,authenticated,service_role;
do $guard$begin if md5(replace(pg_get_functiondef('app_private.approved_selling_variant_price(uuid,uuid,text)'::regprocedure),E'\r\n',E'\n'))<>'7372615313f3424c4afd1ff54381202a'then raise exception 'sale_pack_pricing_predecessor_changed';end if;end $guard$;
CREATE OR REPLACE FUNCTION app_private.approved_selling_variant_price(p_seller uuid, p_variant uuid, p_mode text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare binding app_private.fulfillment_selling_price_sellers;link app_private.fulfillment_selling_price_variants;
 book app_private.fulfillment_selling_price_books;source jsonb;pack_key text;amount bigint;cost jsonb;
begin
 if not app_private.fulfillment_sale_pack_allowed(p_seller,p_variant)then return null;end if;
 if p_mode='top_tier' then return app_private.approved_top_tier_variant_price(p_seller,p_variant);end if;
 if p_mode is null or p_mode not in('retail','tier_2','tier_3') then raise exception 'selling_price_mode_invalid' using errcode='22023';end if;
 select * into binding from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_seller and status='active';
 select * into link from app_private.fulfillment_selling_price_variants where seller_tenant_id=p_seller and variant_id=p_variant;
 if binding.book_id is null or link.book_id is distinct from binding.book_id then return null;end if;
 if not exists(select 1 from public.product_variants v where v.id=p_variant and v.tenant_id=p_seller and v.deleted_at is null) then return null;end if;
 if not exists(select 1 from app_private.fulfillment_variant_packs pack where pack.variant_id=p_variant
  and pack.units_per_pack=link.pack_count and not pack.inventory_only) then return null;end if;
 select * into book from app_private.fulfillment_selling_price_books where id=link.book_id;
 pack_key:=case link.pack_count when 1 then 'single' when 6 then 'six' when 10 then 'ten' when 12 then 'twelve' when 100 then 'hundred' end;
 if p_mode='retail' then source:=book.retail_rows->link.retail_index;else source:=book.wholesale_rows->link.wholesale_index;end if;
 if source is null then return null;end if;
 if source->>'catalog_status'='removed' then return null;end if;
 if link.offer_kind='with_materials' and (p_mode<>'retail' or link.pack_count not in(6,12) or not exists(
  select 1 from public.product_variants v where v.id=p_variant and v.tenant_id=p_seller and v.option_values->>'fulfillment_offer_kind'='with_materials'
 ))then return null;end if;
 if link.offer_kind='standard' and exists(select 1 from public.product_variants v where v.id=p_variant and v.option_values->>'fulfillment_offer_kind'='with_materials') then return null;end if;
 if p_mode='retail' then amount:=(source->(case when link.offer_kind='with_materials' then 'material_prices' else 'prices' end)->>pack_key)::bigint;
 else amount:=(source->p_mode->>pack_key)::bigint;end if;
 if amount is null or amount not between 1 and 1000000000 then return null;end if;
 return jsonb_build_object('book_id',book.id,'book_version',book.version,'link_version',link.version,
  'price_mode',p_mode,'pack_count',link.pack_count,'offer_kind',link.offer_kind,'unit_price_cents',amount);
end$function$
;
do $guard$begin if md5(replace(pg_get_functiondef('app_private.company_buyer_price_evidence(uuid,uuid,text,boolean)'::regprocedure),E'\r\n',E'\n'))<>'f483c30464439579d0ff4828ffa3428e'then raise exception 'sale_pack_pricing_predecessor_changed';end if;end $guard$;
CREATE OR REPLACE FUNCTION app_private.company_buyer_price_evidence(p_owner uuid, p_variant uuid, p_plan text, p_lock boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare route app_private.buyer_company_price_routes;anchor app_private.buyer_pack_price_anchors;identity jsonb;basis jsonb;
 selected jsonb;amount bigint;units integer;cost bigint;matches integer;source_owner uuid;begin
 if not app_private.fulfillment_sale_pack_allowed(p_owner,p_variant)then return null;end if;
 route:=app_private.buyer_company_route(p_owner,p_lock);
 if route.id is null or p_plan is null or p_plan not in('retail','tier_2','top_tier','internal_cost')then return null;end if;
 select * into anchor from app_private.buyer_pack_price_anchors where route_id=route.id and variant_id=p_variant and owner_tenant_id=p_owner;
 if anchor.id is null then return null;end if;
 identity:=app_private.company_buyer_pack_identity(p_owner,p_variant,p_lock);
 if identity is null or identity is distinct from anchor.snapshot then return null;end if;
 if p_lock then
  perform 1 from app_private.fulfillment_selling_price_sellers where seller_tenant_id=p_owner for share nowait;
  perform 1 from app_private.fulfillment_selling_price_variants where seller_tenant_id=p_owner and variant_id=p_variant for share nowait;
 end if;
 if not exists(select 1 from app_private.fulfillment_selling_price_sellers b
  join app_private.fulfillment_selling_price_variants v on v.seller_tenant_id=b.seller_tenant_id and v.book_id=b.book_id
  join app_private.fulfillment_selling_price_books bk on bk.id=b.book_id
  where b.seller_tenant_id=p_owner and b.status='active'and b.owner_tenant_id=p_owner and v.variant_id=p_variant
   and v.offer_kind='standard'and v.pack_count=(identity->>'units_per_pack')::integer
   and(bk.wholesale_rows->v.wholesale_index is not null or bk.retail_rows->v.retail_index is not null)
   and coalesce(bk.wholesale_rows->v.wholesale_index->>'catalog_status','active')='active'
   and coalesce(bk.retail_rows->v.retail_index->>'catalog_status','active')='active')then return null;end if;
 units:=(identity->>'units_per_pack')::integer;
 if p_plan='internal_cost'then
  if not app_private.can_read_internal_buyer_cost(p_owner,p_lock)then return null;end if;
  if route.cost_source_snapshot is distinct from app_private.company_buyer_cost_source(p_owner,p_lock)then return null;end if;
  select count(*),jsonb_agg(x)->0 into matches,basis from jsonb_array_elements(route.cost_manifest)x where x->>'product_id'=identity->>'product_id';
  if matches<>1 then return null;end if;
  cost:=(basis->'purchase_basis'->>'purchase_cost_cents')::bigint;
  if cost<1 or (basis->'purchase_basis'->>'purchase_units')::integer<1 then return null;end if;
  -- Round the full physical package once, retaining fractional ampule bases.
  amount:=round(cost::numeric*units/(basis->'purchase_basis'->>'purchase_units')::numeric)::bigint;
  selected:=jsonb_build_object('price_mode',p_plan,'route_id',route.id,'route_version',route.version,
   'product_id',identity->'product_id','pack_count',units,'purchase_basis',basis->'purchase_basis','unit_price_cents',amount);
 else
  if p_lock then
   if p_plan='top_tier'then
    source_owner:=app_private.company_quote_top_tier_source(p_owner);
    if source_owner is null then return null;end if;
    if not pg_try_advisory_xact_lock_shared(hashtextextended('named-price-sheet:'||source_owner::text||':top-tier',0))then
     raise exception 'company_buyer_pricing_busy'using errcode='40001';end if;
   end if;
  end if;
  selected:=app_private.approved_selling_variant_price(p_owner,p_variant,p_plan);
  amount:=(selected->>'unit_price_cents')::bigint;
 end if;
 if selected is null or amount is null or amount not between 1 and 100000000 then return null;end if;
 return jsonb_build_object('anchor_id',anchor.id,'route_id',route.id,'route_version',route.version,'plan',p_plan,'selection',selected,
  'terms',jsonb_build_object('unit_price_cents',amount,'minimum_quantity',1,'quantity_increment',1,'maximum_quantity',100000));
exception when lock_not_available then raise exception 'company_buyer_pricing_busy'using errcode='40001';end$function$
;
commit;