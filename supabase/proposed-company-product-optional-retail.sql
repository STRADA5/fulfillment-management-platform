-- Wholesale-only products retain unquoted retail prices, no stock or grants.
begin;
do $patch$
declare definition text;anchor text;replacement text;
begin
 definition:=pg_get_functiondef('public.add_fulfillment_company_product(uuid,uuid,integer,uuid,jsonb)'::regprocedure);
 if md5(definition)<>'e380e6d7ca6b8a5b4a9883caf3f15824' then raise exception 'company_product_source_changed';end if;
 definition:=replace(definition,E'\r\n',E'\n');
 anchor:=$old$if pack_key<>'retail_cents' and pack->pack_key='null'::jsonb then continue;end if;$old$;replacement:=$new$if pack->pack_key='null'::jsonb then continue;end if;$new$;
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'company_product_patch_anchor_changed';end if;
 definition:=replace(definition,anchor,replacement);
 anchor:=$old$end loop;
  pack_key:=case n$old$;replacement:=$new$end loop;
  if coalesce(nullif(pack->'retail_cents','null'::jsonb),nullif(pack->'tier_2_cents','null'::jsonb),nullif(pack->'tier_3_cents','null'::jsonb)) is null then raise exception 'company_product_pack_invalid' using errcode='22023';end if;
  pack_key:=case n$new$;
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'company_product_patch_anchor_changed';end if;
 definition:=replace(definition,anchor,replacement);
 anchor:=$old$rrules:=jsonb_set(rrules,array[pack_key],jsonb_build_object('numerator',(pack->>'retail_cents')::integer,'denominator',cost,'fee_cents',0));$old$;replacement:=$new$if pack->'retail_cents'<>'null'::jsonb then rrules:=jsonb_set(rrules,array[pack_key],jsonb_build_object('numerator',(pack->>'retail_cents')::integer,'denominator',cost,'fee_cents',0));end if;$new$;
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'company_product_patch_anchor_changed';end if;
 definition:=replace(definition,anchor,replacement);
 anchor:=$old$'price_cents',(pack->>'retail_cents')::integer$old$;replacement:=$new$'price_cents',coalesce((pack->>'retail_cents')::integer,(pack->>'tier_2_cents')::integer,(pack->>'tier_3_cents')::integer)$new$;
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'company_product_patch_anchor_changed';end if;
 definition:=replace(definition,anchor,replacement);
 execute definition;
 definition:=pg_get_functiondef('app_private.company_product_publication_snapshot(uuid,uuid,boolean)'::regprocedure);
 if md5(definition)<>'0f3c12d20fa520f1d956e88607f61956' then raise exception 'product_publication_source_changed';end if;
 anchor:=$old$if retail is null or retail='null'::jsonb then raise exception 'company_product_pack_price_required' using errcode='23514';end if;$old$;
 replacement:=$new$if (retail is null or retail='null'::jsonb) and (tier2 is null or tier2='null'::jsonb) and (tier3 is null or tier3='null'::jsonb) then raise exception 'company_product_pack_price_required' using errcode='23514';end if;$new$;
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then raise exception 'product_publication_patch_anchor_changed';end if;
 execute replace(definition,anchor,replacement);
end $patch$;
commit;
