import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getFulfillmentAccessSession } from "@/lib/fulfillment-access/data";
import { startStripePosCheckout } from "@/lib/integrations/stripe-checkout";
import { configuredBindings } from "@/lib/integrations/stripe";
import { configuredSquareBindings } from "@/lib/integrations/square";
import { startSquarePosCheckout } from "@/lib/integrations/square-checkout";
export class FulfillmentPosCheckoutError extends Error {
 constructor(readonly code: "provider-not-ready" | "reconciliation-required") { super(code); }
}
export async function startFulfillmentPosOnlineCheckout(input: {client:SupabaseClient;clientTenantId:string;quoteId:string;expectedVersion:number;providerId:string;customerEmail:string;requestId:string}) {
 await getFulfillmentAccessSession();
 const stripe = configuredBindings().some(binding => binding.providerId === input.providerId && binding.tenantId === input.clientTenantId);
 const square = configuredSquareBindings().some(binding => binding.providerId === input.providerId && binding.tenantId === input.clientTenantId && binding.environment === "test");
 if (stripe === square) throw new FulfillmentPosCheckoutError("provider-not-ready");
 try { return square ? await startSquarePosCheckout(input) : await startStripePosCheckout(input); }
 catch { throw new FulfillmentPosCheckoutError("reconciliation-required"); }
}
