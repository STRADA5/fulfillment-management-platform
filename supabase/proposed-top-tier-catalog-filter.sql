-- Hide explicitly retired offers; keep immutable sheet history and prices intact.
begin;
do $guard$ begin
 if md5(pg_get_functiondef('public.read_vitality_top_tier_sheet(uuid)'::regprocedure))<>'308f8495dbd6ba2acd6ea96f10f16409' then raise exception 'top_tier_reader_source_changed';end if;
end $guard$;
create or replace function public.read_vitality_top_tier_sheet(p_seller uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare sheet app_private.fulfillment_named_price_sheets;active_rows jsonb;begin
 perform app_private.require_selling_price_staff(p_seller,false);
 select * into sheet from app_private.fulfillment_named_price_sheets where owner_tenant_id=p_seller and plan_key='top-tier' order by version desc limit 1;
 if sheet.owner_tenant_id is null then return jsonb_build_object('configured',false,'seller_tenant_id',p_seller);end if;
 select coalesce(jsonb_agg(r.value order by r.ordinality),'[]'::jsonb) into active_rows
 from jsonb_array_elements(sheet.rows) with ordinality r
 where not exists(select 1 from app_private.fulfillment_selling_price_sellers s
 join app_private.fulfillment_selling_price_books b on b.id=s.book_id
 cross join lateral jsonb_array_elements(b.wholesale_rows) old
 where s.seller_tenant_id=p_seller and s.status='active' and old->>'catalog_status'='removed'
 and old->>'source_code'=r.value->>'source_code' and old->>'specification'=r.value->>'specification');
 return jsonb_build_object('configured',true,'seller_tenant_id',p_seller,'plan_name','Top Tier','version',sheet.version,'currency',sheet.currency,'rows',active_rows,'checkout_configured',false);
end$$;
revoke all on function public.read_vitality_top_tier_sheet(uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_vitality_top_tier_sheet(uuid) to authenticated;
commit;
