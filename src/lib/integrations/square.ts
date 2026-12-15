import "server-only";
import { settlementClient } from "./stripe";
import { assertSquareBinding, parseSquareBindings, type SquareBinding } from "./square-core";
import type { ProviderRow } from "./stripe-core";

export function configuredSquareBindings() {
  return parseSquareBindings(process.env.SQUARE_MERCHANT_BINDINGS_JSON);
}

/** Fixed API origins, no redirects, bounded wait; never log provider credentials or responses. */
export async function squareRequest<T>(binding: SquareBinding, path: string, body?: object): Promise<T> {
  if (!/^\/v2\/[a-z0-9/_-]+$/i.test(path)) throw new Error("Square request path is invalid.");
  const base = binding.environment === "live" ? "https://connect.squareup.com" : "https://connect.squareupsandbox.com";
  const response = await fetch(base + path, {
    method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${binding.accessToken}`, "Square-Version": "2026-11-18", "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("Square request requires reconciliation.");
  const data = await response.json();
  if (!data || data.errors?.length) throw new Error("Square response requires reconciliation.");
  return data as T;
}

export async function verifiedSquareProvider(providerId: string, checkout = false) {
  const binding = configuredSquareBindings().find(b => b.providerId === providerId);
  if (!binding) throw new Error("Square merchant is not configured.");
  const client = settlementClient();
  const row = await client.from("payment_providers").select("id,tenant_id,external_account_id,provider_type,environment,status,onboarding_status,health_status,deleted_at").eq("id", providerId).single();
  if (row.error || !row.data) throw new Error("Square provider is unavailable.");
  assertSquareBinding(binding, row.data as ProviderRow, checkout);
  const { merchant } = await squareRequest<{ merchant: { id: string; status: string; currency: string } }>(binding, "/v2/merchants/me");
  const { location } = await squareRequest<{ location: { id: string; merchant_id: string; status: string; currency: string; capabilities?: string[] } }>(binding, `/v2/locations/${binding.locationId}`);
  if (merchant?.id !== binding.accountId || location?.id !== binding.locationId || location.merchant_id !== binding.accountId) throw new Error("Square credential ownership does not match.");
  if (checkout && (merchant.status !== "ACTIVE" || location.status !== "ACTIVE" || merchant.currency !== "USD" || location.currency !== "USD" || !location.capabilities?.includes("CREDIT_CARD_PROCESSING"))) throw new Error("Square merchant cannot accept this checkout.");
  // Reversals/disputes and hosted delivery must pass before releasing production Square checkout.
  if (checkout && binding.environment === "live") throw new Error("Square live checkout has not been released.");
  return { binding, client };
}
