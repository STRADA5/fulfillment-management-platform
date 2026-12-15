"use server";

import { z } from "zod";
import { readPanamaReceivingGrant } from "@/lib/fulfillment-access/panama-receiving";

export type ReceivingGrantState = { status: "ready" | "active" | "error"; message?: string };
export type QualityManagerGrantState = { status: "ready" | "error"; message?: string } |
  { status: "active"; qualityUrl: string };

const receiptSchema = z.object({ assignment_id: z.uuid(), status: z.literal("active"), version: z.literal(1) });

export async function grantPanamaReceiving(
  _previous: ReceivingGrantState,
  form: FormData,
): Promise<ReceivingGrantState> {
  if (form.getAll("confirm").length !== 1 || form.get("confirm") !== "yes") {
    return { status: "error", message: "Confirm the receiving access scope before saving." };
  }
  const review = await readPanamaReceivingGrant();
  if (review.status === "active") return { status: "active" };
  if (review.status !== "ready") {
    return { status: "error", message: "The approved receiving access could not be verified. Refresh and review the assignment." };
  }
  const { client, scope } = review;
  try {
    const { data, error } = await client.rpc("set_fulfillment_location_assignment", {
      p_location: scope.locationId,
      p_membership_scope: "provider",
      p_membership: scope.membershipId,
      p_role: "receiver",
      p_status: "active",
      p_expected_version: null,
      p_request: scope.requestId,
    });
    const receipt = receiptSchema.safeParse(data);
    if (!error && receipt.success) {
      const saved = await readPanamaReceivingGrant();
      if (saved.status === "active" && saved.assignmentId === receipt.data.assignment_id) return { status: "active" };
    }
  } catch {
    // Refresh or retry the same fixed request after an uncertain response.
  }
  return { status: "error", message: "Receiving access could not be confirmed. Refresh to check the current assignment before retrying." };
}

export async function grantPanamaQualityManager(
  _previous: QualityManagerGrantState,
  form: FormData,
): Promise<QualityManagerGrantState> {
  if (form.getAll("confirmManager").length !== 1 || form.get("confirmManager") !== "yes") {
    return { status: "error", message: "Confirm the Manager assignment at Panama City before saving." };
  }
  const review = await readPanamaReceivingGrant();
  if (review.status === "manager") return { status: "active", qualityUrl: review.qualityUrl };
  if (review.status !== "active" || !review.upgrade) {
    return { status: "error", message: "The approved Receiver assignment could not be verified. Refresh to review the current access." };
  }

  const { client, scope, upgrade } = review;
  try {
    const { data, error } = await client.rpc("set_fulfillment_location_assignment", {
      p_location: scope.locationId,
      p_membership_scope: "provider",
      p_membership: scope.membershipId,
      p_role: "manager",
      p_status: "active",
      p_expected_version: upgrade.assignmentVersion,
      p_request: upgrade.requestId,
    });
    const receipt = z.object({
      assignment_id: z.literal(upgrade.assignmentId),
      status: z.literal("active"),
      version: z.literal(upgrade.assignmentVersion + 1),
    }).safeParse(data);
    if (!error && receipt.success) {
      const saved = await readPanamaReceivingGrant();
      if (saved.status === "manager" && saved.assignmentId === receipt.data.assignment_id) {
        return { status: "active", qualityUrl: saved.qualityUrl };
      }
    }
  } catch {
    // Refresh to resolve an uncertain result before retrying the same request.
  }
  return { status: "error", message: "Manager access could not be confirmed. Refresh to check the current assignment before retrying." };
}
