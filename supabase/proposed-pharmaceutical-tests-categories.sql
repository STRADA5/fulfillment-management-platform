-- New merchandising choices only. No tax exemption, stock release or access grant.
begin;
create or replace function app_private.valid_inventory_category(p_value text) returns boolean
language sql immutable set search_path='' as $$select coalesce(p_value in ('peptides','medical-supplies','cosmetics','vitamins-supplements','pharmaceuticals','tests'),false)$$;
revoke all on function app_private.valid_inventory_category(text) from public,anon,authenticated,service_role;
do $labels$
declare definition text;anchor text:='when ''cosmetics'' then ''Cosmetics'' else ''Vitamins & Supplements'' end';
begin
 definition:=pg_get_functiondef('public.save_fulfillment_item_settings(uuid,uuid,text,text,text,integer,uuid,uuid)'::regprocedure);
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'category_label_source_changed';end if;
 execute replace(definition,anchor,'when ''cosmetics'' then ''Cosmetics'' when ''pharmaceuticals'' then ''Pharmaceutical'' when ''tests'' then ''Tests'' else ''Vitamins & Supplements'' end');
end $labels$;
commit;
