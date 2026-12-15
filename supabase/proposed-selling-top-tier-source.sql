-- Read the approved Top Tier source in the seller workspace. No price or stock writes.
begin;
do $guard$ begin
 if md5(pg_get_functiondef('public.read_vitality_top_tier_sheet(uuid)'::regprocedure))<>'81d0a44ba42ca6ef9c54d3a5338912fd' then raise exception 'selling_top_tier_reader_changed';end if;
end $guard$;
-- A read-only lookup must enforce the same provider/user/service checks without row locks.
-- The mutation branch still calls the original locking authority function.
do $reader_authority$
declare definition text;old_text text:='  perform app_private.require_pricing_cost_manager(p_seller);return actor;';replacement text;begin
 definition:=pg_get_functiondef('app_private.require_selling_price_staff(uuid,boolean)'::regprocedure);
 if (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 then raise exception 'selling_price_reader_authority_changed';end if;
 replacement:=$branch$  if p_lock then perform app_private.require_pricing_cost_manager(p_seller);else
   perform 1 from public.fulfillment_provider_accounts p
   join public.tenants t on t.id=p.operator_tenant_id and t.status='active' and t.deleted_at is null
   join public.fulfillment_provider_members m on m.provider_id=p.id and m.user_id=actor and m.role='provider_manager' and m.status='active'
   join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled'
   where p.operator_tenant_id=p_seller and p.status='active';
   if not found then raise exception 'pricing_worksheet_manager_required' using errcode='42501';end if;
  end if;return actor;$branch$;
 execute replace(definition,old_text,replacement);
end $reader_authority$;
create or replace function public.read_vitality_top_tier_sheet(p_seller uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare sheet app_private.fulfillment_named_price_sheets;source_owner uuid;begin
 perform app_private.require_selling_price_staff(p_seller,false);
 source_owner:=app_private.company_quote_top_tier_source(p_seller);
 if source_owner is null then return jsonb_build_object('configured',false,'seller_tenant_id',p_seller);end if;
 select * into sheet from app_private.fulfillment_named_price_sheets where owner_tenant_id=source_owner and plan_key='top-tier' order by version desc limit 1;
 if sheet.owner_tenant_id is null then return jsonb_build_object('configured',false,'seller_tenant_id',p_seller);end if;
 return jsonb_build_object('configured',true,'seller_tenant_id',p_seller,'plan_name','Top Tier','version',sheet.version,'currency',sheet.currency,
 'rows',app_private.client_named_price_rows(source_owner,sheet.version),'checkout_configured',false);
end$$;
revoke all on function public.read_vitality_top_tier_sheet(uuid) from public,anon,authenticated,service_role;
grant execute on function public.read_vitality_top_tier_sheet(uuid) to authenticated;
commit;
