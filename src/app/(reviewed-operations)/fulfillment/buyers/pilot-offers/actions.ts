"use server";

import { z } from "zod";
import { getCustomerApprovalSession } from "@/lib/customer-portal/access-approval";

export type PilotOfferState = { status: "ready" | "saved" | "error"; message?: string };

const scopeSchema = z.object({
  owner_id: z.uuid(),
  account_id: z.uuid(),
  actor_id: z.uuid(),
});
const resultSchema = scopeSchema.extend({
  request_id: z.uuid(),
  six_offer_id: z.uuid(),
  twelve_offer_id: z.uuid(),
  replayed: z.boolean(),
});

export async function approvePilotOffers(
  _previous: PilotOfferState,
  form: FormData,
): Promise<PilotOfferState> {
  const confirmation = form.getAll("confirm");
  const request = z.uuid().safeParse(form.get("request"));
  const original = form.get("snapshot");
  if (confirmation.length !== 1 || confirmation[0] !== "yes" || !request.success ||
      typeof original !== "string" || original.length > 50_000) {
    return { status: "error", message: "Confirm the account, quantity policy, and both offers before saving." };
  }

  try {
    const snapshot: unknown = JSON.parse(original);
    const scope = scopeSchema.parse(snapshot);
    const { client, user } = await getCustomerApprovalSession();
    if (scope.actor_id !== user.id) throw new Error("Review belongs to a different staff member.");
    const response = await client.rpc("private_pilot_offer_approval", {
      p_owner: scope.owner_id,
      p_account: scope.account_id,
      p_request: request.data,
      p_snapshot: snapshot,
    });
    if (response.error) throw response.error;
    const proof = resultSchema.parse(response.data);
    if (proof.owner_id !== scope.owner_id || proof.account_id !== scope.account_id ||
        proof.actor_id !== user.id || proof.request_id !== request.data || proof.six_offer_id === proof.twelve_offer_id) {
      throw new Error("The approval receipt did not match the reviewed request.");
    }
    return { status: "saved" };
  } catch {
    return { status: "error", message: "Approval could not be confirmed. Keep this page open and retry the same approval to recover its result." };
  }
}
