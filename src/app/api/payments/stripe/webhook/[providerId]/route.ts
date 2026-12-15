import { boundedWebhookBody } from "@/lib/integrations/stripe-body";
import Stripe from "stripe";
import { reconcileStripeFinancialEvent, stripeFinancialEventTypes } from "@/lib/integrations/stripe-financial";
import { settlementClient } from "@/lib/integrations/stripe";
import { assertBinding, type ProviderRow } from "@/lib/integrations/stripe-core";
import { bindingForProvider, stripeFor, verifiedProvider } from "@/lib/integrations/stripe";
import { paymentEvidence, type StripeEvidence } from "@/lib/integrations/stripe-core";
const durable = new Set(["synced", "already-synced", "already-processed", "stale-transition-ignored", "synced-review-required"]);
export async function POST(request: Request, { params }: { params: Promise<{ providerId: string }> }) {
  const { providerId } = await params;
  let binding;
  try { binding = bindingForProvider(providerId); } catch { return Response.json({ error: "Settlement configuration unavailable" }, { status: 503 }); }
  if (!binding) return Response.json({ error: "Merchant unavailable" }, { status: 503 });
  const body = await boundedWebhookBody(request);
  if (body === null) return new Response(null, { status: 413 });
  let event: Stripe.Event;
  try { event = await stripeFor(binding).webhooks.constructEventAsync(body, request.headers.get("stripe-signature") ?? "", binding.webhookSecret, 300, Stripe.createSubtleCryptoProvider()); }
  catch { return Response.json({ error: "Invalid Stripe signature" }, { status: 400 }); }
  try {
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body)))).map(v => v.toString(16).padStart(2, "0")).join("");
    if (!/^evt_/.test(event.id) || !Number.isSafeInteger(event.created) || event.created <= 0) throw new Error("Invalid event identity.");
    if (event.livemode !== (binding.environment === "live") || (binding.providerType === "stripe_connect" ? event.account !== binding.accountId : !!event.account && event.account !== binding.accountId)) throw new Error("Event account/mode mismatch.");
    if (event.type === "account.application.deauthorized") {
      if (binding.providerType !== "stripe_connect" || !binding.connectApplicationId || event.data.object.id !== binding.connectApplicationId || event.data.object.object !== "application") throw new Error("Stripe application ownership mismatch.");
      const client = settlementClient();
      const provider = await client.from("payment_providers").select("id,tenant_id,external_account_id,provider_type,environment,status,onboarding_status,health_status,deleted_at").eq("id", providerId).single();
      if (provider.error || !provider.data) throw new Error("Provider unavailable.");
      assertBinding(binding, provider.data as ProviderRow);
      const result = await client.rpc("revoke_oauth_payment_provider", { target_provider_type: "stripe_connect", target_external_account_id: binding.accountId, target_event_id: event.id, target_event_type: event.type, target_expected_application_id: binding.connectApplicationId, target_event_created_at: new Date(event.created * 1000).toISOString() }).maybeSingle<{updated:boolean;reason:string}>();
      if (result.error || !result.data || !["revoked", "already_processed", "stale_event"].includes(result.data.reason)) throw new Error("Revocation not committed.");
      return Response.json({ received: true });
    }
    if (stripeFinancialEventTypes.has(event.type)) {
      const { stripe } = await verifiedProvider(providerId);
      await reconcileStripeFinancialEvent(event, { tenantId: binding.tenantId, providerId: binding.providerId, providerType: binding.providerType, accountId: binding.accountId }, hash, stripe);
      return Response.json({ received: true });
    }
    const eventMetadata = 'metadata' in event.data.object ? event.data.object.metadata : null;
    if (binding.environment === 'live' && binding.providerId === process.env.SHARED_STOCK_STRIPE_LIVE_PROVIDER?.trim()
      && eventMetadata?.checkout_source !== 'shared_stock_live' && eventMetadata?.tenant_payment_provider_id !== binding.providerId) {
      return Response.json({ received: true, ignored: 'unrelated-merchant-event' });
    }
    const evidence = paymentEvidence(event as unknown as StripeEvidence, binding);
    // Financial/revocation events must not be silently acknowledged before their dedicated handlers exist.
    if (!evidence) return Response.json({ error: "Event requires separate reconciliation" }, { status: 422 });
    const { client } = await verifiedProvider(providerId);
    const source = evidence.metadata.checkout_source;
    const sharedStockMode = source === 'shared_stock_live' ? 'live' : source === 'shared_stock_test' ? 'test' : null;
    const backorderMode = source === 'supplier_backorder_live';
    if (sharedStockMode || backorderMode) {
      const mode = sharedStockMode ?? 'live';
      if (binding.environment !== mode || binding.providerType !== 'stripe_direct') throw new Error('Checkout mode mismatch.');
      if (event.type !== 'checkout.session.completed' || evidence.status !== 'paid') return Response.json({ received: true });
      if (!new RegExp(`^cs_${mode}_[a-zA-Z0-9]+$`).test(evidence.externalId)) throw new Error('Checkout session mode mismatch.');
      const session = await client.from('payment_transactions').select('external_id')
        .eq('id', evidence.metadata.payment_transaction_id).eq('tenant_id', binding.tenantId)
        .eq('provider_id', binding.providerId).eq('order_id', evidence.metadata.order_id).maybeSingle();
      if (session.error || session.data?.external_id !== evidence.externalId) throw new Error('Checkout session is not attached.');
    }
    if (event.type.startsWith("payment_intent.")) {
      const correlation = await client.from("payment_transactions").select("external_id,amount_cents,currency").eq("id", evidence.metadata.payment_transaction_id).eq("tenant_id", binding.tenantId).eq("provider_id", binding.providerId).eq("provider_type", binding.providerType).eq("order_id", evidence.metadata.order_id).maybeSingle();
      if (correlation.error) throw new Error("Payment correlation unavailable.");
      if (!correlation.data || correlation.data.external_id?.startsWith("cs_")) return Response.json({ received: true, ignored: "unmapped-payment-intent" });
      if (correlation.data.external_id !== null && correlation.data.external_id !== evidence.externalId) throw new Error("Payment identity mismatch.");
      if (correlation.data.amount_cents !== evidence.amountCents || correlation.data.currency.toUpperCase() !== evidence.currency) throw new Error("Payment amount mismatch.");
    }
    const { data, error } = await client.rpc("process_verified_payment_webhook", {
      target_provider_type: binding.providerType, target_external_id: evidence.externalId,
      target_event_id: event.id, target_event_type: event.type, target_status: evidence.status,
      target_raw_response: event.data.object, target_tenant_id: binding.tenantId,
      target_order_id: evidence.metadata.order_id, target_transaction_id: evidence.metadata.payment_transaction_id,
      target_provider_id: binding.providerId, target_provider_account_id: binding.accountId,
      target_amount_cents: evidence.amountCents, target_currency: evidence.currency, target_verified_payload_sha256: hash,
    }).maybeSingle<{ updated: boolean; reason: string }>();
    if (error || !data || !durable.has(data.reason)) throw new Error("Settlement was not durably committed.");
    if (sharedStockMode && data.reason !== 'stale-transition-ignored' && data.reason !== 'synced-review-required') {
      const release = await client.rpc(`release_shared_stock_${sharedStockMode}_payment`, {
        p_order: evidence.metadata.order_id, p_transaction: evidence.metadata.payment_transaction_id, p_event: event.id,
      });
      if (release.error || (sharedStockMode === 'live' && release.data !== true)) throw new Error('Payment release requires reconciliation.');
    }
    // The existing atomic payment ledger handles canonical state; POS transition is convergent
    // and event-idempotent. Retry even when the ledger already processed this event.
    const { data: attempt, error: attemptError } = await client.from("pos_payment_attempts").select("id,amount_cents,client_tenant_id,payment_provider_id").eq("payment_transaction_id", evidence.metadata.payment_transaction_id).maybeSingle();
    if (attemptError) throw new Error("POS lookup failed.");
    if (attempt && data.reason !== "stale-transition-ignored" && data.reason !== "synced-review-required") {
      if (attempt.client_tenant_id !== binding.tenantId || attempt.payment_provider_id !== binding.providerId || attempt.amount_cents !== evidence.amountCents) throw new Error("POS ownership does not match.");
      const result = await client.rpc("reconcile_pos_payment_attempt", { p_attempt: attempt.id, p_event_id: event.id, p_event_at: new Date(event.created * 1000).toISOString(), p_status: evidence.status, p_evidence: { source: "stripe_signed_webhook", event_id: event.id, account_id: binding.accountId, payload_sha256: hash } });
      if (result.error) throw new Error("POS settlement was not committed.");
    }
    return Response.json({ received: true });
  } catch { return Response.json({ error: "Settlement requires reconciliation" }, { status: 503 }); }
}
