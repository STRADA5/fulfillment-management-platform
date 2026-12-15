-- Source-backed navigation groups only. No data, price, stock or access mutation.
begin;
create function app_private.peptide_product_section(p_name text) returns text
language sql immutable set search_path='' as $section$
 select case when coalesce(p_name,'') ~* '\m(cagrilintide|cagrilinitide|cagri|eloralintide|eloralinitide)\M' then 'weight-management'
 else coalesce('{"retatrutide":"weight-management","tirzepatide":"weight-management","aod9604":"weight-management","cagrilintide":"weight-management","lipoc":"weight-management","mazdutide":"weight-management","survodutide":"weight-management","adipotide":"weight-management","ghkcu":"longevity-cellular-health","nad":"longevity-cellular-health","ss31":"longevity-cellular-health","epithalonepitalon":"longevity-cellular-health","aicar":"longevity-cellular-health","motschuman":"longevity-cellular-health","glutathione":"longevity-cellular-health","ipamorelin":"energy-performance-growth","tesamorelin":"energy-performance-growth","cjc1295withoutdac":"energy-performance-growth","cjc1295withdac":"energy-performance-growth","hgh191aasomatropin":"energy-performance-growth","b12":"energy-performance-growth","sermorelin":"energy-performance-growth","igf1lr3":"energy-performance-growth","5amino1mq":"energy-performance-growth","hexarelinacetate":"energy-performance-growth","ghrp2acetate":"energy-performance-growth","ghrp6acetate":"energy-performance-growth","kpv":"inflammation-repair-recovery","tb500thymosinb4acetate":"inflammation-repair-recovery","bpc157":"inflammation-repair-recovery","ara290":"inflammation-repair-recovery","dermorphin":"inflammation-repair-recovery","selank":"cognitive-mood-sleep","semax":"cognitive-mood-sleep","snap8":"cognitive-mood-sleep","dsip":"cognitive-mood-sleep","pt141":"reproductive-sexual-health","kisspeptin10":"reproductive-sexual-health","hmg":"reproductive-sexual-health","gonadorelinacetate":"reproductive-sexual-health","oxytocinacetate":"reproductive-sexual-health","thymosinalpha1":"immune-regulatory-support","thymalin":"immune-regulatory-support","melanotanii":"aesthetic-cosmetic","melanotani":"aesthetic-cosmetic","lemonbottle":"aesthetic-cosmetic","bacteriostaticwater09benzylalcohol":"research-support","acetate":"research-support","10amino1mq":"research-support","lcarnitine":"research-support","lc526":"research-support","bpc1575mgtb5005mg":"blends","bpc15710mgtb50010mg":"blends","bpc15710mgghkcu50mgtb50010mg":"blends","bpc15710mgghkcu50mgtb50010mgkpv10mg":"blends","cjc1295withoutdac5mgipamorelin5mg":"blends","cagrilintide5mgsemaglutide5mg":"blends","tesamorelin5mgipamorelin5mg":"blends","tesamorelin10mgipamorelin3mg":"blends","tesamorelin13mgipamorelin3mg":"blends","tesamorelin20mgipamorelin10mg":"blends","ss3120mgmotsc20mg":"blends","retatrutide20mgtirzepatide40mg":"blends","retatrutide5mgcagrilintide5mg":"blends","semax5mgselank5mg":"blends","semax10mgselank10mg":"blends","ghkcu50mgkpv10mg":"blends","ghkcu100mgkpv10mg":"blends","semaglutide":"weight-management","eloralintide":"weight-management","eloralinitide":"weight-management","cagrilinitide":"weight-management","ara290cibinetide":"inflammation-repair-recovery","lysineprolinevalinekpv":"inflammation-repair-recovery","motsc":"longevity-cellular-health","epithlon":"longevity-cellular-health","epithalon":"longevity-cellular-health","epitalon":"longevity-cellular-health","cjc1295nodac":"energy-performance-growth","sermorelinactetate":"energy-performance-growth","melanotano1":"aesthetic-cosmetic","melanotano2":"aesthetic-cosmetic","bac":"research-support","wolverinestackbpc1575mgtb5005mg":"blends","wolverinestackbpc15710mgtb50010mg":"blends","cjc1295nodac5mgipa5mg":"blends","bpc15710mgghkco50mgtb500":"blends","cu50tb10bc10kpv10":"blends","retatrutide20mgtrizepatide40mg":"blends"}'::jsonb ->> regexp_replace(lower(coalesce(p_name,'')),'[^a-z0-9]','','g'),'uncategorized') end
$section$;
create function app_private.peptide_section_rank(p_section text) returns integer language sql immutable set search_path='' as $$select case p_section when 'weight-management' then 0 when 'inflammation-repair-recovery' then 1 when 'longevity-cellular-health' then 2 when 'energy-performance-growth' then 3 when 'cognitive-mood-sleep' then 4 when 'reproductive-sexual-health' then 5 when 'immune-regulatory-support' then 6 when 'aesthetic-cosmetic' then 7 when 'research-support' then 8 when 'blends' then 9 when 'hair-regrowth-regeneration' then 10 when 'uncategorized' then 11 else 999 end$$;
revoke all on function app_private.peptide_product_section(text),app_private.peptide_section_rank(text) from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.read_fulfillment_product_setup_v3(p_tenant uuid, p_page integer DEFAULT 1, p_category text DEFAULT 'all'::text, p_section text DEFAULT 'all'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_fulfillment_catalog_writer(p_tenant); products jsonb; total integer;
begin
  if p_section is null or p_section not in ('all','weight-management','inflammation-repair-recovery','longevity-cellular-health','energy-performance-growth','cognitive-mood-sleep','reproductive-sexual-health','immune-regulatory-support','aesthetic-cosmetic','research-support','blends','hair-regrowth-regeneration','uncategorized') then raise exception 'product_section_invalid' using errcode='22023';end if;
  if p_category is null or (p_category<>'all' and not app_private.valid_inventory_category(p_category)) then raise exception 'inventory_category_filter_invalid' using errcode='22023';end if;
  if p_page is null or p_page not between 1 and 1000000 then
    raise exception 'fulfillment_product_page_invalid' using errcode='22023';
  end if;
  select count(*)::integer into total from app_private.fulfillment_product_families f
    join public.products p on p.id=f.product_id where f.tenant_id=p_tenant and p.deleted_at is null and (p_category='all' or exists(select 1 from public.product_categories c where c.id=p.category_id and c.tenant_id=p_tenant and c.slug=p_category)) and (p_section='all' or app_private.peptide_product_section(p.name)=p_section);
  select coalesce(jsonb_agg(row.data order by row.section_rank,row.created_at desc,row.id),'[]') into products from (
    select p.id,p.created_at,app_private.peptide_section_rank(app_private.peptide_product_section(p.name)) as section_rank,jsonb_build_object('product_id',p.id,'name',p.name,'slug',p.slug,
      'subcategory',app_private.peptide_product_section(p.name),'classification',p.classification,'status',p.status,'family_code',f.family_code,'item_settings',app_private.inventory_item_settings(p_tenant,p.id),
      'requires_age_gate',p.requires_age_gate,'compliance_summary',p.compliance_summary,
      'variants',(select coalesce(jsonb_agg(jsonb_build_object('variant_id',v.id,'sku',vp.sku,
        'units_per_pack',vp.units_per_pack,'name',v.name,'price_cents',v.price_cents,'currency',v.currency,
        'status',v.status)||case when vp.inventory_only then '{"inventory_only":true}'::jsonb else '{}'::jsonb end order by vp.units_per_pack),'[]')
        from app_private.fulfillment_variant_packs vp join public.product_variants v on v.id=vp.variant_id
        where vp.product_id=p.id and v.deleted_at is null))||
      coalesce((select jsonb_build_object('specification',s.specification)
        from app_private.fulfillment_product_specifications s where s.product_id=p.id and s.tenant_id=p_tenant),'{}'::jsonb)||
   case when (app_private.current_product_specification(p_tenant,p.id)->>'version')::integer>0 then
    jsonb_build_object('specification_correction',app_private.current_product_specification(p_tenant,p.id)) else '{}'::jsonb end as data
    from app_private.fulfillment_product_families f join public.products p on p.id=f.product_id
    where f.tenant_id=p_tenant and p.deleted_at is null and (p_category='all' or exists(select 1 from public.product_categories c where c.id=p.category_id and c.tenant_id=p_tenant and c.slug=p_category)) and (p_section='all' or app_private.peptide_product_section(p.name)=p_section) order by section_rank,p.created_at desc,p.id limit 50 offset (p_page-1)*50
  ) row;
  return jsonb_build_object('products',products,'total',total,'page',p_page,'page_size',50,
    'unclassified_product_count',(select count(*) from public.products p where p.tenant_id=p_tenant and p.deleted_at is null
      and not exists(select 1 from app_private.fulfillment_product_families f where f.product_id=p.id)));
end $function$;

revoke all on function public.read_fulfillment_product_setup_v3(uuid,integer,text,text) from public,anon,authenticated,service_role;
grant execute on function public.read_fulfillment_product_setup_v3(uuid,integer,text,text) to authenticated;
commit;
