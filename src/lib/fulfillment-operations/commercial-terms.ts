/** Approved by Kale on 2026-09-16 from Shane's 2026-09-15 message.
 * Access pricing is independent of fulfillment usage, postage and materials.
 * This offer does not create or activate a payment-provider subscription.
 */
export const fulfillmentPlatformOffer = Object.freeze({
  version: "strada-fulfillment-2026-09-15",
  currency: "USD" as const,
  setupCents: 22500,
  monthlyCents: 14900,
  billingInterval: "month" as const,
});

export function fulfillmentPrice(cents: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: fulfillmentPlatformOffer.currency, maximumFractionDigits: 0 }).format(cents / 100);
}
