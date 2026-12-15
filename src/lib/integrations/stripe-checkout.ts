import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { verifiedProvider } from "./stripe";
/** Quote consumption runs under the actor JWT. No amount or owner supplied by the browser is trusted. */
export async function startStripePosCheckout(input: { client: SupabaseClient; clientTenantId: string; quoteId: string; expectedVersion: number; providerId: string; customerEmail: string; requestId: string }) {
  const origin = new URL(process.env.APP_ORIGIN ?? "");
  if (origin.protocol !== "https:" || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) throw new Error("Approved HTTPS application origin required.");
  const { binding, client: settlement, stripe } = await verifiedProvider(input.providerId, true);
  if (binding.tenantId !== input.clientTenantId) throw new Error("Stripe tenant does not match.");
  const { data, error } = await input.client.rpc("begin_pos_online_sale", { p_quote: input.quoteId, p_expected_version: input.expectedVersion, p_provider: input.providerId, p_customer_email: input.customerEmail, p_request: input.requestId });
  if (error || !data?.payment_attempt_id || data.provider_id !== binding.providerId || data.provider_type !== binding.providerType || !Number.isSafeInteger(data.amount_cents) || data.amount_cents <= 0) throw new Error("POS quote changed or was rejected.");
  const metadata = { tenant_id: binding.tenantId, tenant_payment_provider_id: binding.providerId, order_id: String(data.order_id), payment_transaction_id: String(data.payment_transaction_id) };
  const integrationSuffix = String(data.payment_transaction_id).replace(/-/g, "").slice(0, 8).split("").map(v => String.fromCharCode(97 + parseInt(v, 16))).join("");
  const session = await stripe.checkout.sessions.create({ integration_identifier: `strada_fulfillment_${integrationSuffix}`, mode: "payment", customer_email: input.customerEmail, line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: data.amount_cents, product_data: { name: "Fulfillment POS order" } } }], metadata, payment_intent_data: { metadata }, success_url: `${origin.origin}/fulfillment/pos?payment=returned`, cancel_url: `${origin.origin}/fulfillment/pos?payment=cancelled` }, { idempotencyKey: `storefront-checkout:${data.payment_transaction_id}`, ...(binding.providerType === "stripe_connect" ? { stripeAccount: binding.accountId } : {}) });
  if (!session.url || new URL(session.url).hostname !== "checkout.stripe.com") throw new Error("Stripe checkout requires reconciliation.");
  const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
  const checkoutToken = Array.from(tokenBytes).map(v => v.toString(16).padStart(2, "0")).join("");
  const tokenHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(checkoutToken)))).map(v => v.toString(16).padStart(2, "0")).join("");
  const attached = await settlement.rpc("attach_pos_payment_link", { p_attempt: data.payment_attempt_id, p_external_id: session.id, p_checkout_url: session.url, p_token_sha256: tokenHash });
  if (attached.error) throw new Error("Checkout attachment requires reconciliation.");
  return { saleId: data.sale_id, orderId: data.order_id, checkoutToken, checkoutUrl: session.url };
}

/** Public bearer link: unguessable token, no order/customer fields returned. */
export async function resolvePosPaymentLink(token: string): Promise<string | null> {
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const { settlementClient, configuredBindings } = await import("./stripe");
  const client = settlementClient();
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map(v => v.toString(16).padStart(2, "0")).join("");
  const { data: link, error } = await client.from("pos_payment_links").select("attempt_id,checkout_url,expires_at").eq("token_sha256", hash).maybeSingle();
  if (error || !link || !Number.isFinite(Date.parse(link.expires_at)) || Date.parse(link.expires_at) <= Date.now()) return null;
  const { data: attempt, error: attemptError } = await client.from("pos_payment_attempts").select("status,client_tenant_id,payment_provider_id,expires_at").eq("id", link.attempt_id).maybeSingle();
  if (attemptError || !attempt || attempt.status !== "pending" || !Number.isFinite(Date.parse(attempt.expires_at)) || Date.parse(attempt.expires_at) <= Date.now()) return null;
  const { configuredSquareBindings, verifiedSquareProvider } = await import("./square");
  const square = configuredSquareBindings().find(b => b.tenantId === attempt.client_tenant_id && b.providerId === attempt.payment_provider_id);
  const stripe = configuredBindings().find(b => b.tenantId === attempt.client_tenant_id && b.providerId === attempt.payment_provider_id);
  if (Boolean(square) === Boolean(stripe)) return null;
  if (square) {
    const { approvedSquareCheckoutUrl } = await import("./square-core");
    if (square.environment !== "test") return null;
    await verifiedSquareProvider(attempt.payment_provider_id, true);
    return approvedSquareCheckoutUrl(link.checkout_url, square.environment);
  }
  const url = new URL(link.checkout_url);
  if (url.protocol !== "https:" || url.hostname !== "checkout.stripe.com" || url.username || url.password || url.port) return null;
  return url.toString();
}
// Compatibility for existing server callers.
export const resolveStripePosLink = resolvePosPaymentLink;
