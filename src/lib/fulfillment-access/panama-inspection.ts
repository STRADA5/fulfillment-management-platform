import "server-only";

import { z } from "zod";
import { readFulfillmentInventoryConfiguration } from "@/lib/fulfillment-inventory/data";
import type { FulfillmentAccessContextsSchema } from "./contracts";
import {
  getFulfillmentAccessSession,
  listFulfillmentAccessContexts,
  readFulfillmentAccessManagement,
} from "./data";

const scopeSchema = z.strictObject({
  projectRef: z.string().regex(/^[a-z0-9]{20}$/),
  ownerUserId: z.uuid(),
  stockOwnerId: z.uuid(),
  providerId: z.uuid(),
  relationshipId: z.uuid(),
  locationId: z.uuid(),
  inspectorUserId: z.uuid(),
  membershipId: z.uuid(),
  membershipVersion: z.number().int().positive(),
  assignmentId: z.uuid(),
  assignmentVersion: z.number().int().positive(),
  requestId: z.uuid(),
});

function configuredScope() {
  const raw = process.env.FULFILLMENT_PANAMA_INSPECTION_SCOPE;
  if (!raw) return null;
  try {
    const parsed = scopeSchema.safeParse(JSON.parse(raw));
    if (!parsed.success || parsed.data.projectRef !== process.env.SUPABASE_PROJECT_REF ||
        parsed.data.ownerUserId === parsed.data.inspectorUserId) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export function panamaInspectionScope(actor: string, contexts: z.infer<typeof FulfillmentAccessContextsSchema>) {
  const scope = configuredScope();
  if (!scope || scope.ownerUserId !== actor) return null;
  const manager = contexts.providers.some((provider) => provider.id === scope.providerId &&
    provider.name === "Strada Fulfillment" && provider.status === "active" && provider.role === "provider_manager");
  const owner = contexts.clients.some((client) => client.client_tenant_id === scope.stockOwnerId &&
    client.provider_id === scope.providerId && client.relationship_id === scope.relationshipId &&
    client.name === "Strada Vitality" && client.status === "active" && client.role === "client_owner");
  return manager && owner ? scope : null;
}

export async function readPanamaInspectionGrant() {
  if (!configuredScope()) return { status: "hidden" } as const;
  const { client, user } = await getFulfillmentAccessSession();
  if (user.is_anonymous || user.id !== configuredScope()?.ownerUserId) return { status: "hidden" } as const;
  try {
    const scope = panamaInspectionScope(user.id, await listFulfillmentAccessContexts());
    if (!scope) return { status: "unavailable" } as const;
    const [roster, inventory] = await Promise.all([
      readFulfillmentAccessManagement({ providerId: scope.providerId }),
      readFulfillmentInventoryConfiguration({ providerId: scope.providerId }),
    ]);
    const inspector = roster.scope_kind === "provider" && roster.scope_id === scope.providerId &&
      roster.members.some((member) => member.id === scope.membershipId && member.user_id === scope.inspectorUserId &&
        member.role === "warehouse_staff" && member.status === "active" && member.version === scope.membershipVersion);
    const custody = roster.relationships.some((relationship) => relationship.id === scope.relationshipId &&
      relationship.scope_tenant_id === scope.stockOwnerId && relationship.status === "active" &&
      relationship.provider_status === "active" && relationship.services.some((service) =>
        service.service_key === "fulfillment" && service.status === "enabled"));
    const warehouse = inventory.locations.find((location) => location.id === scope.locationId &&
      location.code === "PCB-1" && location.scope_kind === "provider" && location.provider_id === scope.providerId &&
      location.kind === "warehouse" && location.status === "active");
    const assignment = warehouse?.assignments.some((item) => item.id === scope.assignmentId &&
      item.membership_scope === "provider" && item.membership_id === scope.membershipId && item.role === "viewer" &&
      item.status === "active" && item.version === scope.assignmentVersion);
    if (inspector && custody && assignment) return { status: "ready", client, scope } as const;
  } catch {
    // A failed or incomplete read cannot authorize a grant.
  }
  return { status: "unavailable" } as const;
}
