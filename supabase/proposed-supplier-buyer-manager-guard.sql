begin;
do $guard$begin
 if md5(pg_get_functiondef('app_private.require_bulk_seller(uuid)'::regprocedure))<>'02c8d96d4998a8dd630274352e4ee7f8'then raise exception 'supplier_buyer_manager_predecessor_changed';end if;
end $guard$;
create or replace function app_private.require_bulk_seller(p_tenant uuid)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=app_private.require_fulfillment_actor();
begin
 if auth.role() is distinct from 'authenticated' then raise exception 'bulk_seller_access_denied' using errcode='42501';end if;
 -- This exact provider's operator company only. Being a supplier to a client
 -- never makes staff an owner or administrator of that client's business.
 if exists(select 1 from public.fulfillment_provider_accounts p
  join public.tenants t on t.id=p.operator_tenant_id and t.status='active' and t.deleted_at is null
  join public.fulfillment_provider_members m on m.provider_id=p.id and m.user_id=actor and m.role='provider_manager' and m.status='active'
  join public.fulfillment_provider_services s on s.provider_id=p.id and s.service_key='fulfillment' and s.status='enabled'
  where p.operator_tenant_id=p_tenant and p.status='active') then
  -- Reuse the existing authenticated manager guard and its revocation locks.
  -- Do not create a tenant role, capability, buyer membership or identity.
  perform app_private.require_pricing_cost_manager(p_tenant);
 else
  perform app_private.before_workspace_pause_require_bulk_seller(p_tenant);
 end if;
 if not app_private.lock_client_workspace_available(p_tenant)then raise exception 'client_workspace_paused'using errcode='42501';end if;
end$$;
revoke all on function app_private.require_bulk_seller(uuid) from public,anon,authenticated,service_role;
commit;