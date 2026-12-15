import "server-only";
import type Stripe from "stripe";
import { settlementClient } from "./stripe";
import { reconcileStripeFinancialEventCore, type StripeFinancialOwner } from "./stripe-financial-core";
export { stripeFinancialEventTypes } from "./stripe-financial-core";

export async function reconcileStripeFinancialEvent(
  event: Stripe.Event, owner: StripeFinancialOwner, payloadHash: string, stripe: Stripe,
) {
  const supabase = settlementClient();
  const options: Stripe.RequestOptions = {
    ...(owner.providerType === "stripe_connect" ? { stripeAccount: owner.accountId } : {}),
    timeout: 15_000, maxNetworkRetries: 1,
  };
  // Direct credentials must still belong to the stored merchant, even after rotation.
  if (owner.providerType === "stripe_direct") {
    const account = await stripe.accounts.retrieveCurrent({}, options);
    if (account.id !== owner.accountId) throw new Error("Stripe Direct account ownership mismatch.");
  }
  return reconcileStripeFinancialEventCore(event, owner, payloadHash, {
    retrieveCharge: (id) => stripe.charges.retrieve(id, {}, options),
    retrievePaymentIntent: (id) => stripe.paymentIntents.retrieve(id, {}, options),
    retrieveDispute: (id) => stripe.disputes.retrieve(id, {}, options),
    retrieveSession: (id) => stripe.checkout.sessions.retrieve(id, {}, options),
    findTransaction: async (paymentIntentId, transactionId) => {
      const query = () => supabase.from("payment_transactions")
        .select("id,order_id,external_id,amount_cents,currency")
        .eq("tenant_id", owner.tenantId).eq("provider_id", owner.providerId).eq("provider_type", owner.providerType);
      const direct = await query().eq("external_id", paymentIntentId).maybeSingle();
      if (direct.error) throw new Error("Stripe financial correlation unavailable.");
      if (direct.data || !transactionId) return direct.data;
      if (!/^[0-9a-f-]{36}$/i.test(transactionId)) throw new Error("Invalid Stripe transaction metadata.");
      const legacy = await query().eq("id", transactionId).maybeSingle();
      if (legacy.error) throw new Error("Stripe historical correlation unavailable.");
      return legacy.data;
    },
    commit: async (args) => {
      const { data, error } = await supabase.rpc("process_stripe_financial_event", args);
      if (error || !data || typeof data.updated !== "boolean" || typeof data.reason !== "string") {
        throw new Error("Stripe financial reconciliation could not be committed.");
      }
      if (!["synced-review-required", "already-synced", "already-processed"].includes(data.reason)) {
        throw new Error("Stripe financial reconciliation evidence was rejected.");
      }
      return data;
    },
  });
}
