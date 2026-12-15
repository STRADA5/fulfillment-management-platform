-- Merchandising choice only; no stock release, tax exemption or access grant.
begin;
do $guard$ begin
 if md5(pg_get_functiondef('app_private.valid_inventory_category(text)'::regprocedure))<>'ca6fddf948d726bbc2a557c7443923a2' then raise exception 'category_validation_source_changed';end if;
 if md5(pg_get_functiondef('public.save_fulfillment_item_settings(uuid,uuid,text,text,text,integer,uuid,uuid)'::regprocedure))<>'0db10079fd3c413249faa83e9c6eacc3' then raise exception 'category_settings_source_changed';end if;
end $guard$;
create or replace function app_private.valid_inventory_category(p_value text) returns boolean
language sql immutable set search_path='' as $$select coalesce(p_value in ('peptides','cartridges','medical-supplies','cosmetics','vitamins-supplements','pharmaceuticals','tests'),false)$$;
revoke all on function app_private.valid_inventory_category(text) from public,anon,authenticated,service_role;
do $labels$
declare definition text;anchor text:='when ''pharmaceuticals'' then ''Pharmaceutical''';
begin
 definition:=pg_get_functiondef('public.save_fulfillment_item_settings(uuid,uuid,text,text,text,integer,uuid,uuid)'::regprocedure);
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'category_label_source_changed';end if;
 execute replace(definition,anchor,'when ''cartridges'' then ''Cartridges'' '||anchor);
end $labels$;
commit;
