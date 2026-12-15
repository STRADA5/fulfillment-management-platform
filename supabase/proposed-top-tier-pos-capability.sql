-- Set the truthful capability flag after the named-price POS release is installed.
begin;
do $flag$
declare definition text;old_text text:='''checkout_configured'',false';begin
 if to_regprocedure('public.pos_quote_with_named_sheet(uuid,uuid,uuid,text,text,text,jsonb,integer,integer,jsonb,uuid,text,uuid,integer,integer,uuid,jsonb)') is null then raise exception 'named_pos_checkout_not_installed';end if;
 definition:=pg_get_functiondef('public.read_vitality_top_tier_sheet(uuid)'::regprocedure);
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'named_pos_capability_source_changed';end if;
 execute replace(definition,old_text,'''checkout_configured'',true');
end $flag$;
commit;
