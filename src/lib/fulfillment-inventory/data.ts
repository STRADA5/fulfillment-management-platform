import "server-only";

import { getFulfillmentAccessSession } from "@/lib/fulfillment-access/data";
import {
  FulfillmentInventoryConfigurationSchema,
  FulfillmentLinkedOrderSchema,
  FulfillmentStockWorkspaceSchema,
} from "./contracts";

async function rpc(name: string, args: Record<string, unknown>) {
  const { client } = await getFulfillmentAccessSession();
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error("Fulfillment inventory is temporarily unavailable.");
  return data;
}

export async function readFulfillmentInventoryConfiguration(scope: { providerId?: string; clientTenantId?: string }) {
  return FulfillmentInventoryConfigurationSchema.parse(await rpc("read_fulfillment_inventory_configuration", {
    p_provider: scope.providerId ?? null,
    p_client_tenant: scope.clientTenantId ?? null,
  }));
}

export async function readFulfillmentStockWorkspace(scope: { providerId?: string; clientTenantId?: string }) {
  return FulfillmentStockWorkspaceSchema.parse(await rpc("read_fulfillment_stock_workspace", {
    p_provider: scope.providerId ?? null,
    p_client_tenant: scope.clientTenantId ?? null,
  }));
}

export async function readFulfillmentLinkedOrders(clientTenantId: string) {
  return FulfillmentLinkedOrderSchema.array().parse(await rpc("read_fulfillment_linked_orders", {
    p_client_tenant: clientTenantId,
  }));
}
