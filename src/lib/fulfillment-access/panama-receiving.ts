import "server-only";

import { z } from "zod";
import { readFulfillmentInventoryConfiguration } from "@/lib/fulfillment-inventory/data";
import type { FulfillmentAccessContextsSchema } from "./contracts";
import { getFulfillmentAccessSession, listFulfillmentAccessContexts, readFulfillmentAccessManagement } from "./data";
import { panamaInspectionScope } from "./panama-inspection";

const receivingSchema = z.strictObject({
  membershipId: z.uuid(),
  membershipVersion: z.number().int().positive(),
  requestId: z.uuid(),
});

const qualityManagerSchema = z.strictObject({
  assignmentId: z.uuid(),
  assignmentVersion: z.number().int().positive().lt(2147483647),
  requestId: z.uuid(),
  receiptId: z.uuid(),
});

function qualityManagerSetting() {
  try {
    const setting = qualityManagerSchema.safeParse(JSON.parse(process.env.FULFILLMENT_PANAMA_QUALITY_MANAGER_SCOPE ?? "null"));
    return setting.success ? setting.data : null;
  } catch {
    return null;
  }
}

function receivingSetting() {
  try {
    const setting = receivingSchema.safeParse(JSON.parse(process.env.FULFILLMENT_PANAMA_RECEIVING_SCOPE ?? "null"));
    return setting.success ? setting.data : null;
  } catch {
    return null;
  }
}

export function panamaReceivingScope(actor: string, contexts: z.infer<typeof FulfillmentAccessContextsSchema>) {
  const pilot = panamaInspectionScope(actor, contexts);
  const receiving = receivingSetting();
  if (!pilot || !receiving || receiving.membershipId === pilot.membershipId || receiving.requestId === pilot.requestId) return null;
  return { ...pilot, ...receiving };
}

export async function readPanamaReceivingGrant() {
  if (!receivingSetting()) return { status: "hidden" } as const;
  const { client, user } = await getFulfillmentAccessSession();
  if (user.is_anonymous) return { status: "hidden" } as const;
  try {
    const scope = panamaReceivingScope(user.id, await listFulfillmentAccessContexts());
    if (!scope) return { status: "hidden" } as const;
    const [roster, inventory] = await Promise.all([
      readFulfillmentAccessManagement({ providerId: scope.providerId }),
      readFulfillmentInventoryConfiguration({ providerId: scope.providerId }),
    ]);
    const currentOwner = roster.scope_kind === "provider" && roster.scope_id === scope.providerId &&
      roster.members.some((member) => member.id === scope.membershipId && member.user_id === user.id &&
        member.role === "provider_manager" && member.status === "active" && member.version === scope.membershipVersion);
    const custody = roster.relationships.some((relationship) => relationship.id === scope.relationshipId &&
      relationship.scope_tenant_id === scope.stockOwnerId && relationship.status === "active" &&
      relationship.provider_status === "active" && relationship.services.some((service) =>
        service.service_key === "fulfillment" && service.status === "enabled"));
    const warehouse = inventory.locations.find((location) => location.id === scope.locationId &&
      location.code === "PCB-1" && location.scope_kind === "provider" && location.provider_id === scope.providerId &&
      location.kind === "warehouse" && location.status === "active");
    if (!currentOwner || !custody || !warehouse) return { status: "unavailable" } as const;

    const assignments = warehouse.assignments.filter((item) =>
      item.membership_scope === "provider" && item.membership_id === scope.membershipId);
    if (!assignments.length) return { status: "ready", client, scope } as const;
    const [assignment] = assignments;
    if (assignments.length === 1 && assignment.status === "active") {
      const manager = qualityManagerSetting();
      const managerMatches = manager && manager.assignmentId === assignment.id &&
        manager.requestId !== scope.requestId;
      if (assignment.role === "receiver") {
        const upgrade = managerMatches && manager.assignmentVersion === assignment.version ? manager : null;
        return { status: "active", assignmentId: assignment.id, upgrade, client, scope } as const;
      }
      if (managerMatches && assignment.role === "manager" && assignment.version === manager.assignmentVersion + 1) {
        const qualityUrl = `/fulfillment/quality?client=${scope.stockOwnerId}&location=${scope.locationId}&receipt=${manager.receiptId}`;
        return { status: "manager", assignmentId: assignment.id, qualityUrl } as const;
      }
    }
  } catch {
    // An incomplete read cannot authorize a grant.
  }
  return { status: "unavailable" } as const;
}
