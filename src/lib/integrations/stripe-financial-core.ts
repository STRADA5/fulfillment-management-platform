import type Stripe from "stripe";

export const stripeFinancialEventTypes = new Set<string>([
  "charge.refunded", "refund.created", "refund.updated", "refund.failed",
  "charge.refund.updated", "charge.dispute.created", "charge.dispute.updated",
  "charge.dispute.closed", "charge.dispute.funds_withdrawn", "charge.dispute.funds_reinstated",
]);

type Correlation = { id: string; order_id: string; external_id: string | null; amount_cents: number; currency: string };
export type StripeFinancialOwner = {
  tenantId: string; providerId: string; providerType: "stripe_connect" | "stripe_direct"; accountId: string;
};
export type StripeFinancialDependencies = {
  retrieveCharge(id: string): Promise<Stripe.Charge>;
  retrievePaymentIntent(id: string): Promise<Stripe.PaymentIntent>;
  retrieveDispute(id: string): Promise<Stripe.Dispute>;
  retrieveSession(id: string): Promise<Stripe.Checkout.Session>;
  findTransaction(paymentIntentId: string, transactionId?: string): Promise<Correlation | null>;
  commit(args: Record<string, string | number | null>): Promise<{ updated: boolean; reason: string }>;
};
function objectId(value: string | { id: string } | null | undefined) {
  return typeof value === "string" ? value : value?.id;
}

/** Only current provider reads are used as financial evidence; event snapshots can be stale. */
export async function reconcileStripeFinancialEventCore(
  event: Stripe.Event, owner: StripeFinancialOwner, payloadHash: string,
  deps: StripeFinancialDependencies,
): Promise<{ updated: boolean; reason: string }> {
  if (!stripeFinancialEventTypes.has(event.type)) return { updated: false, reason: "unsupported-event" };
  if (!event.livemode || (owner.providerType === "stripe_connect" && event.account !== owner.accountId)
    || (event.account && event.account !== owner.accountId)) throw new Error("Stripe financial account mismatch.");
  if (!event.id || !Number.isSafeInteger(event.created) || event.created <= 0 || !/^[a-f0-9]{64}$/.test(payloadHash)) {
    throw new Error("Stripe financial event evidence is incomplete.");
  }
  const object = event.data.object as Stripe.Charge | Stripe.Refund | Stripe.Dispute;
  const dispute = object.object === "dispute" ? await deps.retrieveDispute(object.id) : null;
  const chargeId = object.object === "charge" ? object.id : objectId(dispute?.charge ?? (object as Stripe.Refund).charge);
  if (!chargeId) throw new Error("Stripe financial event has no charge.");
  const charge = await deps.retrieveCharge(chargeId);
  const paymentIntentId = objectId(charge.payment_intent);
  if (!paymentIntentId) return { updated: false, reason: "unrelated-charge" };
  const intent = await deps.retrievePaymentIntent(paymentIntentId);
  if (charge.id !== chargeId || intent.id !== paymentIntentId || !charge.livemode || !intent.livemode
    || (dispute && (dispute.id !== object.id || !dispute.livemode || objectId(dispute.charge) !== charge.id))) {
    throw new Error("Stripe financial provider evidence mismatch.");
  }
  const metadata = intent.metadata;
  const transaction = await deps.findTransaction(intent.id, metadata.payment_transaction_id);
  if (!transaction) return { updated: false, reason: "unmapped-payment-intent" };
  if ((metadata.tenant_id && metadata.tenant_id !== owner.tenantId)
    || (metadata.tenant_payment_provider_id && metadata.tenant_payment_provider_id !== owner.providerId)
    || (metadata.order_id && metadata.order_id !== transaction.order_id)
    || (metadata.payment_transaction_id && metadata.payment_transaction_id !== transaction.id)) {
    throw new Error("Stripe financial ownership mismatch.");
  }
  // A historical Checkout Session is correlated through a fresh account-scoped read,
  // never through metadata alone or a caller-supplied payment intent identifier.
  if (transaction.external_id?.startsWith("cs_")) {
    const session = await deps.retrieveSession(transaction.external_id);
    if (session.id !== transaction.external_id || !session.livemode || objectId(session.payment_intent) !== intent.id
      || session.amount_total !== transaction.amount_cents || session.currency?.toLowerCase() !== transaction.currency.toLowerCase()) {
      throw new Error("Stripe financial checkout correlation mismatch.");
    }
  } else if (transaction.external_id !== intent.id) {
    throw new Error("Stripe financial transaction mismatch.");
  }
  const amount = transaction.amount_cents;
  const currency = transaction.currency.toLowerCase();
  if (!Number.isSafeInteger(amount) || amount <= 0 || charge.amount !== amount || intent.amount !== amount
    || charge.currency.toLowerCase() !== currency || intent.currency.toLowerCase() !== currency
    || !Number.isSafeInteger(charge.amount_refunded) || charge.amount_refunded < 0 || charge.amount_refunded > amount
    || (dispute && (dispute.currency.toLowerCase() !== currency || !Number.isSafeInteger(dispute.amount)
      || dispute.amount <= 0 || dispute.amount > amount))) {
    throw new Error("Stripe financial amount or currency mismatch.");
  }
  return deps.commit({
    target_tenant_id: owner.tenantId, target_provider_id: owner.providerId,
    target_provider_type: owner.providerType, target_provider_account_id: owner.accountId,
    target_payment_transaction_id: transaction.id, target_order_id: transaction.order_id,
    target_external_id: transaction.external_id, target_charge_id: charge.id,
    target_payment_intent_id: intent.id, target_amount_cents: amount, target_currency: currency,
    target_refunded_amount_cents: charge.amount_refunded, target_dispute_id: dispute?.id ?? null,
    target_dispute_status: dispute?.status ?? null, target_event_id: event.id, target_event_type: event.type,
    target_event_created_at: new Date(event.created * 1000).toISOString(), target_verified_payload_sha256: payloadHash,
  });
}
