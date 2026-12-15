import "server-only";
import { z } from "zod";
import { getFulfillmentAccessSession } from "@/lib/fulfillment-access/data";
import { PurchasingWorkspace, SupplierSetup } from "./contracts";

export async function readClientPurchasing(clientId: string, orderId?: string) {
  if (!z.uuid().safeParse(clientId).success || (orderId && !z.uuid().safeParse(orderId).success)) return null;
  const { client } = await getFulfillmentAccessSession();
  try {
    const args={p_client:clientId,p_order:orderId??null};
    let response = await client.rpc("read_client_purchase_workspace_v2", args);
    if(response.error?.code==='PGRST202')response=await client.rpc('read_client_purchase_workspace',args);
    const parsed = PurchasingWorkspace.safeParse(response.data);
    return !response.error && parsed.success && parsed.data.client_id === clientId ? parsed.data : null;
  } catch { return null; }
}
export async function readSupplierSetup(supplier: string) {
 if(!z.uuid().safeParse(supplier).success)return null;
 const {client}=await getFulfillmentAccessSession();
 try{const response=await client.rpc('read_client_supplier_setup',{p_supplier:supplier});const parsed=SupplierSetup.safeParse(response.data);return !response.error&&parsed.success&&parsed.data.supplier_id===supplier?parsed.data:null;}catch{return null;}
}
