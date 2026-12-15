-- Current draft preset follows the owner's approved seven-times retail rule.
-- Existing approved books and prior cost/audit event snapshots are unchanged.
begin;
do $preset$
declare source text;old text;begin
 source:=pg_get_functiondef('app_private.pricing_cost_draft(integer,integer)'::regprocedure);old:='retail bigint:=p_cost::bigint*6;';
 if (length(source)-length(replace(source,old,'')))/length(old)<>1 then raise exception 'pricing_draft_preset_source_drift';end if;
 execute replace(source,old,'retail bigint:=p_cost::bigint*7;');
 source:=pg_get_functiondef('public.read_fulfillment_pricing_worksheet(uuid)'::regprocedure);old:='''retail_multiplier'',6';
 if (length(source)-length(replace(source,old,'')))/length(old)<>1 then raise exception 'pricing_worksheet_preset_source_drift';end if;
 execute replace(source,old,'''retail_multiplier'',7');
end $preset$;
commit;
