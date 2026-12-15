-- Scoped read-only existing-client lookup; no grants or business merging.
begin;
create function public.find_fulfillment_client_setup(p_provider uuid,p_company text,p_owner_email text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform app_private.require_client_onboarding_manager(p_provider);
 if p_company is null or length(btrim(p_company)) not between 2 and 160 or p_company~'[[:cntrl:]]'
  or p_owner_email is null or length(p_owner_email)>254 or p_owner_email<>lower(btrim(p_owner_email))
  or p_owner_email!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'client_lookup_invalid' using errcode='22023';end if;
 return coalesce((select jsonb_agg(to_jsonb(item) order by item.created_at desc,item.id) from(
  select o.id,o.client_tenant_id,o.owner_email,o.status,o.version,o.expires_at,o.created_at,t.name company_name,t.slug workspace_code
  from app_private.fulfillment_client_onboardings o join public.tenants t on t.id=o.client_tenant_id
  where o.provider_id=p_provider and o.owner_email=p_owner_email
   and lower(btrim(regexp_replace(t.name,'[[:space:]]+',' ','g')))=lower(btrim(regexp_replace(p_company,'[[:space:]]+',' ','g')))
  order by o.created_at desc,o.id limit 2
 ) item),'[]'::jsonb);
end$$;
revoke all on function public.find_fulfillment_client_setup(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.find_fulfillment_client_setup(uuid,text,text) to authenticated;
commit;
