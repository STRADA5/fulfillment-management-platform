-- Read-only RPCs check the same pause state without requesting write locks.
-- Write transactions retain all original locks and pause/restore serialization.
begin;
do $guard$ begin
 if md5(pg_get_functiondef('app_private.lock_client_workspace_available(uuid)'::regprocedure))<>'48dbf07e0aacb554a2e7fdd6842fccb7' then raise exception 'workspace_pause_gate_source_changed';end if;
end $guard$;
create or replace function app_private.lock_client_workspace_available(p_client uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if current_setting('transaction_read_only')='on' then
  return app_private.client_workspace_available(p_client);
 end if;
 perform 1 from public.tenants where id=p_client for share nowait;
 perform 1 from public.fulfillment_client_entitlements where client_tenant_id=p_client for share nowait;
 perform 1 from app_private.client_workspace_controls where client_tenant_id=p_client for share nowait;
 return app_private.client_workspace_available(p_client);
exception when lock_not_available then raise exception 'client_workspace_access_busy' using errcode='40001';
end$$;
revoke all on function app_private.lock_client_workspace_available(uuid) from public,anon,authenticated,service_role;
commit;
