import "server-only";
import { getFulfillmentAccessSession } from "@/lib/fulfillment-access/data";
export class FulfillmentHardwareError extends Error { readonly code = "provider-not-ready"; }
export async function startFulfillmentHardwareCheckout(_input: unknown): Promise<never> {
 await getFulfillmentAccessSession(); throw new FulfillmentHardwareError("Reader payments require independently configured provider integration.");
}
export async function reconcileFulfillmentHardwareCheckout(_input: unknown): Promise<never> {
 await getFulfillmentAccessSession(); throw new FulfillmentHardwareError("Trusted provider reconciliation is not configured.");
}
