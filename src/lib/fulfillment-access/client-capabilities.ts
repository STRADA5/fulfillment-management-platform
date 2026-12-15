type ClientCapabilityContext = {
  capabilities: string[];
};

type FulfillmentProviderContext = {
  role: "provider_manager" | "warehouse_staff" | "viewer" | null;
};

export function canSwitchFulfillmentWorkspaces(contexts: {
  platform_admin?: boolean;
  providers: FulfillmentProviderContext[];
}) {
  return contexts.platform_admin === true || contexts.providers.some(
    (provider) => provider.role === "provider_manager",
  );
}

export function canManageFulfillmentInventory(context: ClientCapabilityContext) {
  return context.capabilities.includes("client.settings.manage");
}

/** Presentation only. Every read and write retains its existing server checks. */
export function isClientWorkspaceView(contexts:{platform_admin?:boolean;providers:unknown[];clients:{client_tenant_id:string}[]},client?:string){
  return Boolean(client)&&!contexts.platform_admin&&contexts.providers.length===0&&contexts.clients.some(item=>item.client_tenant_id===client);
}

export function canUseFulfillmentPos(context: ClientCapabilityContext) {
  return (
    context.capabilities.includes("client.pos.manage") ||
    context.capabilities.includes("client.pos.checkout")
  );
}

export function canManageFulfillmentPos(context: ClientCapabilityContext) {
  return context.capabilities.includes("client.pos.manage");
}
