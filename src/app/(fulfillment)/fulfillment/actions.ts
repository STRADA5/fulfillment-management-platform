"use server";
import { revalidatePath } from "next/cache";
import { getFulfillmentSession } from "@/lib/fulfillment-operations/data";

export type TrackingState = { error?: string; success?: string };
export async function recordTracking(_: TrackingState, form: FormData): Promise<TrackingState> {
  const { client } = await getFulfillmentSession();
  const tenant = String(form.get("tenantId") ?? "");
  const order = String(form.get("orderId") ?? "");
  const request = String(form.get("requestId") ?? "");
  const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  if (![tenant, order, request].every(value => uuid.test(value))) return { error: "Invalid shipment request." };
  const carrier = String(form.get("carrier") ?? "").trim();
  const tracking = String(form.get("tracking") ?? "").trim();
  if (carrier.length < 2 || carrier.length > 80 || tracking.length < 4 || tracking.length > 120) return { error: "Enter the carrier and tracking number." };
  const { error } = await client.rpc("record_fulfillment_tracking", { p_tenant: tenant, p_order: order, p_request: request, p_carrier: carrier, p_tracking: tracking });
  if (error) return { error: error.code === "42501" ? "Your warehouse assignment is not active for this order." : "This order is not ready for manual shipment. Confirm payment, allocation and fulfillment ownership." };
  revalidatePath(`/fulfillment/${tenant}/shipments`);
  return { success: "Tracking recorded. No shipping label was purchased." };
}
