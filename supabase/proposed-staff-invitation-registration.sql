-- Invitation-bound self-registration. Does not create users or grant membership.
begin;
create function public.staff_invitation_signup_eligible(p_invitation uuid,p_email text) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(length(p_email) between 3 and 254 and p_email=btrim(p_email) and exists(
  select 1 from public.fulfillment_staff_invitations i
  where i.id=p_invitation and lower(i.invited_email)=lower(p_email) and i.status='pending' and i.expires_at>now()
   and ((i.scope_kind='provider' and exists(select 1 from public.fulfillment_provider_accounts p join public.tenants t on t.id=p.operator_tenant_id where p.id=i.provider_id and p.status='active' and t.status='active' and t.deleted_at is null))
    or (i.scope_kind='client' and exists(select 1 from public.tenants t join public.fulfillment_client_entitlements e on e.client_tenant_id=t.id where t.id=i.client_tenant_id and t.status='active' and t.deleted_at is null and e.status='active')))
 ),false)
$$;
revoke all on function public.staff_invitation_signup_eligible(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.staff_invitation_signup_eligible(uuid,text) to anon,authenticated;
commit;
