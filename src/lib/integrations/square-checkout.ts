import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { squareRequest, verifiedSquareProvider } from "./square";
import { approvedSquareCheckoutUrl } from "./square-core";

/** The existing actor-scoped RPC locks totals and reserves stock; Square receives no browser price. */
export async function startSquarePosCheckout(input: { client: SupabaseClient; clientTenantId: string; quoteId: string; expectedVersion: number; providerId: string; customerEmail: string; requestId: string }) {
  const origin = new URL(process.env.APP_ORIGIN ?? "");
  if (origin.protocol !== "https:" || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) throw new Error("Approved application origin required.");
  const { binding, client } = await verifiedSquareProvider(input.providerId, true);
  if (binding.tenantId !== input.clientTenantId) throw new Error("Square tenant does not match.");
  const { data, error } = await input.client.rpc("begin_pos_online_sale", { p_quote: input.quoteId, p_expected_version: input.expectedVersion, p_provider: input.providerId, p_customer_email: input.customerEmail, p_request: input.requestId });
  if (error || !data?.payment_attempt_id || data.provider_id !== binding.providerId || data.provider_type !== "square" || !Number.isSafeInteger(data.amount_cents) || data.amount_cents <= 0) throw new Error("POS quote changed or was rejected.");
  const metadata = { tenant_id: binding.tenantId, tenant_payment_provider_id: binding.providerId, order_id: String(data.order_id), payment_transaction_id: String(data.payment_transaction_id) };
  const result = await squareRequest<{ payment_link: { id: string; order_id: string; url: string } }>(binding, "/v2/online-checkout/payment-links", {
    idempotency_key: `solseal-pos:${data.payment_transaction_id}`,
    order: { location_id: binding.locationId, reference_id: String(data.payment_transaction_id), metadata, line_items: [{ name: "Fulfillment order", quantity: "1", base_price_money: { amount: data.amount_cents, currency: "USD" } }] },
    checkout_options: { allow_tipping: false, ask_for_shipping_address: false, redirect_url: `${origin.origin}/fulfillment/pos?payment=returned` },
    pre_populated_data: { buyer_email: input.customerEmail },
  });
  const link = result.payment_link;
  if (!link?.id || !/^[A-Za-z0-9_-]+$/.test(link.order_id ?? "")) throw new Error("Square checkout requires reconciliation.");
  const checkoutUrl = approvedSquareCheckoutUrl(link.url, binding.environment);
  const checkoutToken = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, "0")).join("");
  const tokenHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(checkoutToken))), b => b.toString(16).padStart(2, "0")).join("");
  const attached = await client.rpc("attach_pos_payment_link", { p_attempt: data.payment_attempt_id, p_external_id: link.order_id, p_checkout_url: checkoutUrl, p_token_sha256: tokenHash });
  if (attached.error) throw new Error("Square checkout attachment requires reconciliation.");
  return { saleId: data.sale_id, orderId: data.order_id, checkoutToken, checkoutUrl };
}
