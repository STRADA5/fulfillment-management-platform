-- Generated from captured current Main definitions; no change to ownership.
begin;
CREATE OR REPLACE FUNCTION public.list_fulfillment_access_contexts()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid := app_private.require_fulfillment_actor();
begin
  return jsonb_build_object(
    'platform_admin', app_private.is_fulfillment_platform_admin(actor),
    'platform_capabilities', case when app_private.is_fulfillment_platform_admin(actor)
      then to_jsonb(app_private.fulfillment_role_capabilities('platform_admin')) else '[]'::jsonb end,
    'providers', coalesce((select jsonb_agg(to_jsonb(item) order by item.name, item.id) from (
      select provider.id, tenant.id as tenant_id, tenant.name, provider.account_kind, provider.status,
        member.role, member.version as membership_version,
        app_private.fulfillment_role_capabilities(case when app_private.is_fulfillment_platform_admin(actor) then 'platform_admin' else member.role end) as capabilities
      from public.fulfillment_provider_accounts provider
      join public.fulfillment_provider_services provider_service
        on provider_service.provider_id = provider.id
        and provider_service.service_key = 'fulfillment'
        and provider_service.status = 'enabled'
      join public.tenants tenant
        on tenant.id = provider.operator_tenant_id
        and tenant.status = 'active'
        and tenant.deleted_at is null
      left join public.fulfillment_provider_members member
        on member.provider_id = provider.id
        and member.user_id = actor
        and member.status = 'active'
      where provider.status = 'active'
        and (member.id is not null or app_private.is_fulfillment_platform_admin(actor))
    ) item), '[]'::jsonb),
    'clients', coalesce((select jsonb_agg(to_jsonb(item) order by item.name, item.client_tenant_id, item.provider_id) from (
      select relationship.id as relationship_id, relationship.provider_id, relationship.client_tenant_id,
        tenant.name, relationship.status,
        client_member.role,
        client_member.version as membership_version,
        app_private.fulfillment_role_capabilities(case when app_private.is_fulfillment_platform_admin(actor) then 'platform_admin' else coalesce(client_member.role, provider_member.role) end) as capabilities
      from public.fulfillment_client_relationships relationship
      join public.fulfillment_provider_accounts provider
        on provider.id = relationship.provider_id and provider.status = 'active'
      join public.fulfillment_provider_services provider_service
        on provider_service.provider_id = provider.id
        and provider_service.service_key = 'fulfillment'
        and provider_service.status = 'enabled'
      join public.fulfillment_client_services client_service
        on client_service.relationship_id = relationship.id
        and client_service.service_key = 'fulfillment'
        -- A service pause does not remove an entitled company’s own workspace.
      join public.fulfillment_client_entitlements entitlement
        on entitlement.client_tenant_id = relationship.client_tenant_id
        and entitlement.status = 'active'
      join public.tenants tenant
        on tenant.id = relationship.client_tenant_id
        and tenant.status = 'active'
        and tenant.deleted_at is null
      left join public.fulfillment_client_members client_member
        on client_member.client_tenant_id = relationship.client_tenant_id
        and client_member.user_id = actor
        and client_member.status = 'active'
        and app_private.client_workspace_available(relationship.client_tenant_id)
      left join public.fulfillment_provider_members provider_member
        on provider_member.provider_id = relationship.provider_id
        and provider_member.user_id = actor
        and provider_member.status = 'active'
        and client_service.status = 'enabled'
      where relationship.status = 'active'
        and (client_member.id is not null or provider_member.id is not null or (app_private.is_fulfillment_platform_admin(actor) and client_service.status = 'enabled'))
    ) item), '[]'::jsonb)
  );
end
$function$;
CREATE OR REPLACE FUNCTION public.list_fulfillment_workspaces()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid := app_private.require_fulfillment_actor();
begin
  return coalesce((select jsonb_agg(to_jsonb(workspace) order by workspace.name, workspace.id) from (
    select relationship.client_tenant_id as id, tenant.name, tenant.slug,
      case when app_private.is_fulfillment_platform_admin(actor) then 'platform' when bool_or(provider_member.id is not null) then 'staff' else 'owner' end as access,
      bool_or(client_service.status = 'enabled' and app_private.is_fulfillment_platform_admin(actor)) or bool_or(
        provider_member.id is not null
        and 'fulfillment.ship' = any(app_private.fulfillment_role_capabilities(provider_member.role))
      ) as can_ship
    from public.fulfillment_client_relationships relationship
    join public.fulfillment_provider_accounts provider
      on provider.id = relationship.provider_id and provider.status = 'active'
    join public.fulfillment_provider_services provider_service
      on provider_service.provider_id = provider.id
      and provider_service.service_key = 'fulfillment'
      and provider_service.status = 'enabled'
    join public.fulfillment_client_services client_service
      on client_service.relationship_id = relationship.id
      and client_service.service_key = 'fulfillment'
      -- A service pause does not remove an entitled company’s own workspace.
    join public.fulfillment_client_entitlements entitlement
      on entitlement.client_tenant_id = relationship.client_tenant_id
      and entitlement.status = 'active'
    join public.tenants tenant
      on tenant.id = relationship.client_tenant_id
      and tenant.status = 'active'
      and tenant.deleted_at is null
    left join public.fulfillment_client_members client_member
      on client_member.client_tenant_id = relationship.client_tenant_id
      and client_member.user_id = actor
      and client_member.status = 'active'
        and app_private.client_workspace_available(relationship.client_tenant_id)
      and 'fulfillment.read' = any(app_private.fulfillment_role_capabilities(client_member.role))
    left join public.fulfillment_provider_members provider_member
      on provider_member.provider_id = relationship.provider_id
      and provider_member.user_id = actor
      and provider_member.status = 'active'
        and client_service.status = 'enabled'
      and 'fulfillment.read' = any(app_private.fulfillment_role_capabilities(provider_member.role))
    where relationship.status = 'active'
      and (client_member.id is not null or provider_member.id is not null or (app_private.is_fulfillment_platform_admin(actor) and client_service.status = 'enabled'))
    group by relationship.client_tenant_id, tenant.name, tenant.slug
  ) workspace), '[]'::jsonb);
end
$function$;
commit;
