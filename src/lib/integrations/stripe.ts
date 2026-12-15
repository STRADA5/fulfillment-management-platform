import "server-only";
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { requireSupabasePublicConfig } from "@/lib/supabase/env";
import { assertBinding, type StripeBinding, type ProviderRow } from "./stripe-core";
export function configuredBindings(): StripeBinding[] {
  const raw = process.env.STRIPE_MERCHANT_BINDINGS_JSON;
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error("Stripe configuration is invalid.");
  const bindings = parsed as StripeBinding[];
  if (new Set(bindings.map(b => b.providerId)).size !== bindings.length || new Set(bindings.map(b => `${b.providerType}:${b.accountId}:${b.environment}`)).size !== bindings.length) throw new Error("Stripe account configuration is ambiguous.");
  return bindings;
}
export function sharedStockSandboxBinding(): StripeBinding | undefined {
  const providerId = process.env.SHARED_STOCK_STRIPE_TEST_PROVIDER?.trim();
  const tenantId = process.env.SHARED_STOCK_STRIPE_TEST_TENANT?.trim();
  const accountId = process.env.SHARED_STOCK_STRIPE_TEST_MERCHANT?.trim();
  const apiKey = process.env.SHARED_STOCK_STRIPE_TEST_API_KEY?.trim();
  const webhookSecret = process.env.SHARED_STOCK_STRIPE_TEST_WEBHOOK_SECRET?.trim();
  if (!providerId || !tenantId || !accountId || !apiKey?.startsWith("rk_test_") || !webhookSecret?.startsWith("whsec_")) return undefined;
  const bindings = configuredBindings();
  if (bindings.some(binding => binding.providerId === providerId ||
    (binding.providerType === "stripe_direct" && binding.accountId === accountId && binding.environment === "test"))) {
    throw new Error("Stripe sandbox configuration is ambiguous.");
  }
  return { providerId, tenantId, accountId, apiKey, webhookSecret, providerType: "stripe_direct", environment: "test" };
}

export function bindingForProvider(providerId: string): StripeBinding | undefined {
  if (providerId === process.env.SHARED_STOCK_STRIPE_LIVE_PROVIDER?.trim()) {
    const tenantId = process.env.SHARED_STOCK_STRIPE_LIVE_TENANT?.trim();
    const accountId = process.env.SHARED_STOCK_STRIPE_LIVE_MERCHANT?.trim();
    const apiKey = process.env.SHARED_STOCK_STRIPE_LIVE_API_KEY?.trim();
    const webhookSecret = process.env.SHARED_STOCK_STRIPE_LIVE_WEBHOOK_SECRET?.trim();
    if (!tenantId || !accountId || !apiKey || !/^rk_live_[A-Za-z0-9]+$/.test(apiKey) || !webhookSecret?.startsWith('whsec_')) return undefined;
    if (configuredBindings().some(binding => binding.providerId === providerId ||
      (binding.providerType === 'stripe_direct' && binding.accountId === accountId && binding.environment === 'live'))) {
      throw new Error('Stripe live configuration is ambiguous.');
    }
    return {providerId,tenantId,accountId,apiKey,webhookSecret,providerType:'stripe_direct',environment:'live'};
  }
  if (providerId === process.env.SHARED_STOCK_STRIPE_TEST_PROVIDER?.trim()) {
    const sandbox = sharedStockSandboxBinding();
    if (sandbox) return sandbox;
  }
  return configuredBindings().find(binding => binding.providerId === providerId);
}
export function stripeFor(binding: StripeBinding) {
  return new Stripe(binding.apiKey, { httpClient: Stripe.createFetchHttpClient() });
}
/** Limited to trusted server settlement/linking. Never use this client for actor authorization. */
export function settlementClient() {
  const { url } = requireSupabasePublicConfig();
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!key?.startsWith("sb_secret_")) throw new Error("Settlement is not configured.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
export async function verifiedProvider(providerId: string, checkout = false) {
  const binding = bindingForProvider(providerId);
  if (!binding) throw new Error("Stripe merchant is not configured.");
  const client = settlementClient();
  const { data, error } = await client.from("payment_providers").select("id,tenant_id,external_account_id,provider_type,environment,status,onboarding_status,health_status,deleted_at").eq("id", providerId).single();
  if (error || !data) throw new Error("Stripe provider is unavailable.");
  assertBinding(binding, data as ProviderRow, checkout);
  const isPilotSandbox = binding.environment === "test" &&
    binding.providerId === process.env.SHARED_STOCK_STRIPE_TEST_PROVIDER?.trim();
  if (isPilotSandbox && !/^(?:rk|sk)_test_[A-Za-z0-9]+$/.test(binding.apiKey)) {
    console.warn("Pilot Stripe account verification failed", { reason: "key_format" });
    throw new Error("Stripe test key has an invalid format.");
  }
  const stripe = stripeFor(binding);
  // A credential must prove its own account context; stored metadata alone cannot do this.
  const account = await (binding.providerType === "stripe_direct"
    ? stripe.accounts.retrieveCurrent()
    : stripe.accounts.retrieve(binding.accountId)).catch((error: unknown) => {
      if (isPilotSandbox) {
        const reason = error instanceof Stripe.errors.StripeAuthenticationError ? "authentication"
          : error instanceof Stripe.errors.StripePermissionError ? "permission"
          : error instanceof Stripe.errors.StripeConnectionError ? "connection"
          : error instanceof Stripe.errors.StripeInvalidRequestError ? "invalid_request"
          : "other";
        const status = error instanceof Stripe.errors.StripeError ? error.statusCode : undefined;
        console.warn("Pilot Stripe account verification failed", { reason, status });
      }
      throw error;
    });
  if (account.id !== binding.accountId) {
    if (isPilotSandbox) {
      console.warn("Pilot Stripe account verification failed", { reason: "account_mismatch" });
    }
    throw new Error("Stripe credential account does not match.");
  }
  if (checkout && binding.environment === "live" && binding.providerId === process.env.SHARED_STOCK_STRIPE_LIVE_PROVIDER?.trim()
    && !account.charges_enabled) throw new Error("Stripe merchant cannot accept live charges.");
  return { binding, client, stripe };
}
