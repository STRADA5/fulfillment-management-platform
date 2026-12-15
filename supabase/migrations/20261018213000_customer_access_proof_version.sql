-- Local-only follow-up. Keep immutable approval generations exact over JSON.
begin;
do $proof_version$
declare definition text;
 needle text:=$needle$jsonb_build_object('created_at',to_char(e.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))$needle$;
 replacement text:=$replacement$jsonb_build_object('review_version_before',e.review_version_before::text,'created_at',to_char(e.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))$replacement$;
begin
 definition:=pg_get_functiondef('public.read_fulfillment_customer_access_approval(uuid,uuid,uuid)'::regprocedure);
 if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then
  raise exception 'customer_access_proof_source_changed';end if;
 execute replace(definition,needle,replacement);
end $proof_version$;
commit;
