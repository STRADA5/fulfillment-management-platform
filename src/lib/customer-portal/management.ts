import "server-only";

import { z } from "zod";
import { getCustomerPortalSession } from "./data";

const ManagementSchema = z.object({
  portal: z.object({ tenant_id: z.uuid(), slug: z.string(), name: z.string(), enabled: z.boolean() }).nullable(),
  accounts: z.array(z.object({ id: z.uuid(), name: z.string(), active: z.boolean(), customer_email: z.string().nullable(), fulfillment_location_id: z.uuid().nullable(), commercial_version: z.number().int() })),
  locations: z.array(z.object({ id: z.uuid(), name: z.string() })),
  // Missing metadata on an older hosted setup means unknown, never legacy false.
  products: z.array(z.object({ variant_id: z.uuid(), batch_id: z.uuid(), name: z.string(), sku: z.string().nullable(), price_cents: z.number().int(), registered_pack: z.boolean().optional() })),
  catalog: z.array(z.object({ id: z.uuid(), account_id: z.uuid(), variant_id: z.uuid(), batch_id: z.uuid(), unit_price_cents: z.number().int(), minimum_quantity: z.number().int(), quantity_increment: z.number().int(), maximum_quantity: z.number().int(), active: z.boolean() })),
  requests: z.array(z.object({ id: z.uuid(), email: z.string(), requested_name: z.string(), status: z.enum(["pending", "approved", "declined"]), created_at: z.string() })),
});

export async function readCustomerPortalManagement(tenantId: string) {
  const { client } = await getCustomerPortalSession();
  const { data, error } = await client.rpc("read_bulk_buyer_management", { p_tenant: tenantId });
  if (error) throw new Error("Customer portal management is unavailable for this workspace.");
  return ManagementSchema.parse(data);
}
