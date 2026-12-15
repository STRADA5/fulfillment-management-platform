-- Local only. Preserve the existing account contract and pricing/source guards.
-- A request-key wait must not retain authority revoked while it was waiting.
begin;
do $account_setup_authority$
declare definition text;
 needle text:='  if replay is not null then return replay; end if;';
 guard text:=$guard$
  perform app_private.require_bulk_seller(p_tenant);
  perform 1 from auth.users where id=actor for share nowait;
  perform 1 from public.tenants where id=p_tenant for share nowait;
  perform 1 from public.tenant_members where tenant_id=p_tenant and user_id=actor for share nowait;
  perform app_private.require_bulk_seller(p_tenant);
  perform app_private.validate_fulfillment_stock_location(p_tenant,location.provider_id,location.id);
$guard$;
begin
 definition:=pg_get_functiondef('public.configure_bulk_buyer_account(uuid,jsonb,uuid)'::regprocedure);
 if (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 then
  raise exception 'buyer_account_setup_authority_source_changed';end if;
 execute replace(definition,needle,guard||needle);
end $account_setup_authority$;
commit;
