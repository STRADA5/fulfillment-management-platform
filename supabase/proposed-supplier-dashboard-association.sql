-- Recognize existing provider-manager authority only for its operator company.
-- Does not create account links, memberships, stock, orders, or prices.
begin;
do $guard$ begin
 if pg_get_functiondef('app_private.require_client_supplier_manager(uuid)'::regprocedure) is distinct from $predecessor$CREATE OR REPLACE FUNCTION app_private.require_client_supplier_manager(p_supplier uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=app_private.require_fulfillment_actor();begin
 if not exists(select 1 from public.tenants where id=p_supplier and status='active' and deleted_at is null)
 or not (app_private.is_direct_tenant_owner(actor,p_supplier) or (
 app_private.has_fulfillment_client_capability(actor,p_supplier,'client.catalog.manage') and
 app_private.has_fulfillment_client_capability(actor,p_supplier,'client.pricing.manage')))
 then raise exception 'supplier_manager_required' using errcode='42501';end if;
 if not app_private.lock_client_workspace_available(p_supplier) then raise exception 'client_workspace_paused' using errcode='42501';end if;
return actor;
end$function$
$predecessor$ then raise exception 'supplier_manager_predecessor_changed';end if;
end$guard$;
create or replace function app_private.require_client_supplier_manager(p_supplier uuid) returns uuid
language plpgsql security definer set search_path='' as $body$
declare actor uuid:=app_private.require_fulfillment_actor();begin
 if not exists(select 1 from public.tenants where id=p_supplier and status='active' and deleted_at is null)
 then raise exception 'supplier_manager_required' using errcode='42501';end if;
 if not (app_private.is_direct_tenant_owner(actor,p_supplier) or (
 app_private.has_fulfillment_client_capability(actor,p_supplier,'client.catalog.manage') and
 app_private.has_fulfillment_client_capability(actor,p_supplier,'client.pricing.manage'))) then
  -- Only an existing manager of this provider's own operator company.
  -- Supplier relationships never confer management of another client's business.
  if not exists(select 1 from public.fulfillment_provider_accounts p
   join public.fulfillment_provider_members m on m.provider_id=p.id and m.user_id=actor and m.role='provider_manager' and m.status='active'
   join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled'
   where p.operator_tenant_id=p_supplier and p.status='active')
  then raise exception 'supplier_manager_required' using errcode='42501';end if;
  perform app_private.require_pricing_cost_manager(p_supplier);
 end if;
 if not app_private.lock_client_workspace_available(p_supplier) then raise exception 'client_workspace_paused' using errcode='42501';end if;
 return actor;
end$body$;
revoke all on function app_private.require_client_supplier_manager(uuid) from public,anon,authenticated,service_role;
commit;
