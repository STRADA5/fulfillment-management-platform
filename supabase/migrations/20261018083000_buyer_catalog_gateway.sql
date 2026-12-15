-- LOCAL ONLY. New exact hosted approval, backup/restore and ACL review required.
-- Gate authenticated application entry points, not privileged SQL maintenance.
-- Keep existing function identities, signatures, SECURITY DEFINER and ACLs.
begin;
do $catalog_gateway$
declare definition text; needle text; replacement text; occurrences integer;
begin
 definition:=pg_get_functiondef('public.manage_bulk_buyer(uuid,text,jsonb)'::regprocedure);
 needle:='      insert into public.bulk_buyer_catalog(';
 occurrences:=(length(definition)-length(replace(definition,needle,'')))/length(needle);
 if occurrences<>1 or position('fulfillment_reviewed_catalog_confirmation_required' in definition)>0 then
  raise exception 'fulfillment_catalog_gateway_source_changed';end if;
 replacement:=$guard$      -- Account authority and variant/batch scope were checked above.
      -- The public configure wrapper delegates here; no caller flag bypasses it.
      if exists(select 1 from app_private.fulfillment_variant_packs pack
        join public.product_variants variant on variant.id=pack.variant_id
        where variant.id=(p_input->>'variant_id')::uuid and variant.tenant_id=p_tenant) then
        raise exception 'fulfillment_reviewed_catalog_confirmation_required' using errcode='23514';
      end if;
      insert into public.bulk_buyer_catalog($guard$;
 execute replace(definition,needle,replacement);

 definition:=pg_get_functiondef('public.read_bulk_buyer_management(uuid)'::regprocedure);
 needle:='''price_cents'',variant.price_cents) order by product.name,variant.name,batch.lot_number)';
 occurrences:=(length(definition)-length(replace(definition,needle,'')))/length(needle);
 if occurrences<>1 or position('''registered_pack''' in definition)>0 then
  raise exception 'fulfillment_catalog_management_source_changed';end if;
 replacement:=$metadata$'price_cents',variant.price_cents,'registered_pack',exists(
        select 1 from app_private.fulfillment_variant_packs pack
        where pack.variant_id=variant.id and pack.product_id=product.id)) order by product.name,variant.name,batch.lot_number)$metadata$;
 execute replace(definition,needle,replacement);
end $catalog_gateway$;
commit;
