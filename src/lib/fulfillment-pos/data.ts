import "server-only";
import { getFulfillmentAccessSession } from "@/lib/fulfillment-access/data";
import { PosSellerWorkspaceSchema } from "./contracts";

export async function readPosSellerWorkspace(clientTenantId: string) {
  const { client } = await getFulfillmentAccessSession();
  const { data, error } = await client.rpc("read_pos_seller_workspace_approved", { p_client: clientTenantId });
  if (error) throw new Error("Seller POS workspace is temporarily unavailable.");
  const parsed=PosSellerWorkspaceSchema.parse(data);
  if(!parsed.approved_prices||parsed.approved_prices.seller_tenant_id!==clientTenantId)throw new Error('Selling price company mismatch.');
  return parsed;
}

export async function readPosHardwareWorkspace(clientTenantId: string) {
  const { client } = await getFulfillmentAccessSession();
  const { data, error } = await client.rpc("read_pos_hardware_workspace", { p_client: clientTenantId });
  if (error || !data || typeof data !== "object") throw new Error("POS hardware workspace is temporarily unavailable.");
  return data as { capabilities: Array<{id:string;payment_provider_id:string;capability:string;model:string;status:string;version:number}>;readers:Array<{id:string;payment_provider_id:string;location_id:string;register_id:string|null;model:string;status:string;version:number}>;attempts:Array<{id:string;status:string;amount_cents:number;created_at:string}> };
}
