import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { readAuthSession } from "@/lib/auth/session";
import type { FulfillmentWorkspace } from "./routing";
import {categoryFilter,type CategoryFilter} from "@/lib/fulfillment-inventory/categories";
import { operationFilter } from "./filters";

export const getFulfillmentSession = cache(async () => {
  const { client, user } = await readAuthSession();
  if (!user) redirect("/login?next=/fulfillment");
  const { data: userCode, error: codeError } = await client.rpc("read_my_fulfillment_user_code");
  if (codeError) throw new Error("Your fulfillment identity could not be loaded. Refresh and try again.");
  return { client, user, userCode: typeof userCode === "string" ? userCode : null };
});

export async function listFulfillmentWorkspaces() {
  const { client } = await getFulfillmentSession();
  const { data, error } = await client.rpc("list_fulfillment_workspaces");
  if (error) throw new Error("Fulfillment access is temporarily unavailable.");
  return data as FulfillmentWorkspace[];
}

export type OperationsSnapshot = {
  workspace: FulfillmentWorkspace;
  pos_enabled: boolean;
  filter: string;
  category?:CategoryFilter;
  page: number;
  totals: { orders: number; inventory: number; stock: number; shipments: number };
  metrics: {
    open_orders: number;
    awaiting_fulfillment: number;
    awaiting_payment: number;
    held_orders: number;
    inventory_review: number;
    inventory_expiring: number;
    low_stock_products: number;
    inventory_batches: number;
    shipments_today: number;
  };
  orders: Array<{
    id: string;
    order_number: string;
    submitted_by_code: string | null;
    status: string;
    created_at: string;
    released: boolean;
    compliance_hold: boolean;
    managed: boolean;
    source: "bulk" | "pos";
    shipping_address: Record<string, string | null> | null;
    items: Array<{ name: string; sku: string; quantity: number }>;
  }>;
  stock: Array<{ id: string; name: string; available_quantity: number; threshold: number }>;
  inventory: Array<{
    id: string;
    lot_number: string;
    expires_at: string | null;
    needs_review: boolean;
    status: string;
    quantity_available: number;
    name: string;
    sku: string | null;
  }>;
  shipments: Array<{
    id: string;
    order_number: string;
    status: string;
    carrier: string | null;
    tracking_number: string | null;
    shipped_at: string | null;
  }>;
};

export async function readFulfillmentOperations(tenantId: string, view = "dashboard", filter = "all", page = 1, category:unknown = "all") {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(tenantId))
    notFound();
  const { client } = await getFulfillmentSession();
  const { data, error } = await client.rpc(view==="inventory"?"read_fulfillment_operations_v3":"read_fulfillment_operations_v2", {
    p_tenant: tenantId,
    p_view: view,
    p_filter: operationFilter(view, filter),
    p_page: page,
    ...(view==="inventory"?{p_category:categoryFilter(category)}:{}),
  });
  if (error?.code === "42501") notFound();
  if (error)
    throw new Error("Fulfillment operations are temporarily unavailable.");
  if(view==="inventory"&&(!data||typeof data!=="object"||data.category!==categoryFilter(category)))throw new Error("Inventory categories are temporarily unavailable.");
  return data as OperationsSnapshot;
}
