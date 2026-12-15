begin;
do $guard$begin
 if md5(replace(pg_get_functiondef('app_private.fulfillment_blend_display_name(text,text)'::regprocedure),E'\r\n',E'\n'))<>'30ba1e6e9b6c439dd490ccd11172c570' then raise exception 'blend_display_predecessor_changed';end if;
end $guard$;
CREATE OR REPLACE FUNCTION app_private.fulfillment_blend_display_name(p_name text, p_code text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare nickname text:=case p_code when 'KLOW80'then'KLOW'when 'KLW80'then'KLOW'when'GLOW70'then'GLOW'when'BB10'then'Wolverine'when'BB20'then'Wolverine'else null end;
begin
 if nickname is null or lower(p_name)~('^'||lower(nickname)||'([[:space:][:punct:]]|$)')then return p_name;end if;
 return nickname||' — '||p_name;
end $function$
;
commit;