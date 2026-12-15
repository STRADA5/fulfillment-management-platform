"use server";

import { z } from "zod";
import { readPanamaInspectionGrant } from "@/lib/fulfillment-access/panama-inspection";

export type InspectionGrantState = { status: "ready" | "recorded" | "error"; message?: string };

const receiptSchema = z.object({
  delegation_id: z.uuid(),
  owner_id: z.uuid(),
  provider_id: z.uuid(),
  location_id: z.uuid(),
  membership_id: z.uuid(),
  assignment_id: z.uuid(),
  enabled: z.literal(true),
  version: z.literal(1),
});

export async function grantPanamaInspection(
  _previous: InspectionGrantState,
  formData: FormData,
): Promise<InspectionGrantState> {
  if (formData.getAll("confirm").length !== 1 || formData.get("confirm") !== "yes") {
    return { status: "error", message: "Confirm the inspection scope before granting access." };
  }
  const review = await readPanamaInspectionGrant();
  if (review.status !== "ready") {
    return { status: "error", message: "The approved inspection scope could not be verified. Refresh and review access." };
  }
  const { client, scope } = review;
  try {
    const { data, error } = await client.rpc("set_shared_stock_inspection_delegation", {
      p_owner: scope.stockOwnerId,
      p_assignment: scope.assignmentId,
      p_enabled: true,
      p_expected_version: null,
      p_request: scope.requestId,
    });
    const receipt = receiptSchema.safeParse(data);
    if (!error && receipt.success && receipt.data.owner_id === scope.stockOwnerId &&
        receipt.data.provider_id === scope.providerId && receipt.data.location_id === scope.locationId &&
        receipt.data.membership_id === scope.membershipId && receipt.data.assignment_id === scope.assignmentId) {
      return { status: "recorded" };
    }
  } catch {
    // A lost response can be retried with the same approved request key.
  }
  return { status: "error", message: "The inspection grant could not be confirmed. You can retry this same request." };
}
