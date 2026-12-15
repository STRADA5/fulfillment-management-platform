import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { readAuthSession } from "@/lib/auth/session";
import {
  FulfillmentAccessContextsSchema,
  FulfillmentAccessManagementSchema,
  FulfillmentAdminOverviewSchema,
  FulfillmentPendingInvitationSchema,
  FulfillmentPendingRelationshipSchema,
} from "./contracts";

export const getFulfillmentAccessSession = cache(async () => {
  const { client, user } = await readAuthSession();
  if (!user) redirect("/login?next=/fulfillment");
  return { client, user };
});

async function rpc(name: string, args?: Record<string, unknown>) {
  const { client,user } = await getFulfillmentAccessSession();
  let result = await client.rpc(name, args);
  // A newly refreshed, Auth-verified session can briefly fail PostgREST claim
  // validation. Retry one read only, retaining the same verified identity and
  // all database permission checks. Never retry a mutation through this helper.
  const reads=new Set(['list_fulfillment_access_contexts','list_fulfillment_pending_invitations','list_fulfillment_pending_relationships','list_fulfillment_admin_overview','read_fulfillment_access_management']);
  if(result.error?.code==='PGRST303'&&reads.has(name)){
    const verified=await client.auth.getUser();
    if(!verified.error&&verified.data.user?.id===user.id){
      await new Promise(resolve=>setTimeout(resolve,500));
      result=await client.rpc(name,args);
    }
  }
  if(result.error){
    const code=typeof result.error.code==='string'&&/^[A-Z0-9_]{1,24}$/.test(result.error.code)?result.error.code:'UNAVAILABLE';
    console.error('Fulfillment access read failed',{rpc:name,code});
    throw new Error("Fulfillment access is temporarily unavailable.");
  }
  return result.data;
}

export async function listFulfillmentAccessContexts() {
  return FulfillmentAccessContextsSchema.parse(await rpc("list_fulfillment_access_contexts"));
}

export async function listFulfillmentPendingInvitations() {
  return FulfillmentPendingInvitationSchema.array().parse(await rpc("list_fulfillment_pending_invitations"));
}

export async function listFulfillmentPendingRelationships() {
  return FulfillmentPendingRelationshipSchema.array().parse(await rpc("list_fulfillment_pending_relationships"));
}

export async function listFulfillmentAdminOverview() {
  return FulfillmentAdminOverviewSchema.parse(await rpc("list_fulfillment_admin_overview"));
}

export async function readFulfillmentAccessManagement(scope: { providerId?: string; clientTenantId?: string }) {
  return FulfillmentAccessManagementSchema.parse(await rpc("read_fulfillment_access_management", {
    p_provider: scope.providerId ?? null,
    p_client_tenant: scope.clientTenantId ?? null,
  }));
}
