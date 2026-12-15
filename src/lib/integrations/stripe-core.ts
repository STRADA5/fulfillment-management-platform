export type StripeBinding = { providerId: string; tenantId: string; accountId: string; providerType: "stripe_direct" | "stripe_connect"; environment: "live" | "test"; apiKey: string; webhookSecret: string; connectApplicationId?: string };
export type ProviderRow = { id: string; tenant_id: string; external_account_id: string | null; provider_type: string; environment: string; status: string; onboarding_status: string; health_status: string; deleted_at: string | null };
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function assertBinding(binding: StripeBinding, provider: ProviderRow, checkout = false) {
  if (!uuid.test(binding.providerId) || !uuid.test(binding.tenantId) || !/^acct_[A-Za-z0-9]+$/.test(binding.accountId) || !["live", "test"].includes(binding.environment) || !["stripe_direct", "stripe_connect"].includes(binding.providerType) || !new RegExp(`^(sk|rk)_${binding.environment}_`).test(binding.apiKey) || !binding.webhookSecret?.startsWith("whsec_")) throw new Error("Stripe configuration is invalid.");
  if (provider.id !== binding.providerId || provider.tenant_id !== binding.tenantId || provider.external_account_id !== binding.accountId || provider.provider_type !== binding.providerType || provider.environment !== binding.environment || provider.deleted_at) throw new Error("Stripe ownership does not match.");
  if (checkout && (provider.status !== "active" || provider.onboarding_status !== "connected" || provider.health_status !== "healthy")) throw new Error("Stripe provider is not ready.");
}
export type StripeEvidence = { id: string; type: string; created: number; livemode: boolean; account?: string; data: { object: Record<string, unknown> } };
export function paymentEvidence(event: StripeEvidence, binding: StripeBinding) {
  if (!/^evt_/.test(event.id) || !Number.isSafeInteger(event.created) || event.created <= 0 || event.livemode !== (binding.environment === "live") || (binding.providerType === "stripe_connect" ? event.account !== binding.accountId : !!event.account && event.account !== binding.accountId)) throw new Error("Stripe event account or mode does not match.");
  if (!["checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.async_payment_failed", "checkout.session.expired", "payment_intent.succeeded", "payment_intent.processing", "payment_intent.payment_failed", "payment_intent.canceled"].includes(event.type)) return null;
  const object = event.data.object;
  const metadata = object.metadata as Record<string, string> | undefined;
  if (!metadata || metadata.tenant_id !== binding.tenantId || metadata.tenant_payment_provider_id !== binding.providerId || !uuid.test(metadata.order_id ?? "") || !uuid.test(metadata.payment_transaction_id ?? "")) throw new Error("Stripe payment ownership is incomplete.");
  let status: "pending" | "paid" | "failed" | "expired";
  if (event.type.startsWith("payment_intent.")) {
    if (event.type === "payment_intent.succeeded" || object.status === "succeeded") status = "paid";
    else if (event.type === "payment_intent.canceled" || object.status === "canceled") status = "failed";
    else status = "pending";
  }
  else if (event.type === "checkout.session.completed") status = object.payment_status === "paid" ? "paid" : "pending";
  else if (event.type === "checkout.session.async_payment_succeeded" && object.payment_status === "paid") status = "paid";
  else if (event.type === "checkout.session.async_payment_failed") status = "failed";
  else if (event.type === "checkout.session.expired") status = "expired";
  else return null;
  const amount = event.type.startsWith("payment_intent.") ? object.amount : object.amount_total;
  const currency = object.currency;
  if (typeof object.id !== "string" || !object.id.startsWith(event.type.startsWith("payment_intent.") ? "pi_" : "cs_") || !Number.isSafeInteger(amount) || (amount as number) <= 0 || typeof currency !== "string" || !/^[a-z]{3}$/.test(currency)) throw new Error("Stripe payment evidence is invalid.");
  return { externalId: object.id, status, amountCents: amount as number, currency: currency.toUpperCase(), metadata };
}
