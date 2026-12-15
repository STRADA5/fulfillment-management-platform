import type { ProviderRow } from "./stripe-core.ts";

export type SquareBinding = {
  providerId: string; tenantId: string; accountId: string; locationId: string;
  providerType: "square"; environment: "live" | "test"; accessToken: string;
  webhookSignatureKey: string; webhookNotificationUrl: string;
};
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const identity = /^[A-Za-z0-9_-]{1,192}$/;

export function parseSquareBindings(raw: string | undefined): SquareBinding[] {
  if (!raw) return [];
  const values: unknown = JSON.parse(raw);
  if (!Array.isArray(values)) throw new Error("Square configuration is invalid.");
  const bindings: SquareBinding[] = values.map(value => {
    if (!value || typeof value !== "object" || !uuid.test(value.providerId) || !uuid.test(value.tenantId)
      || value.providerType !== "square" || !["live", "test"].includes(value.environment)
      || typeof value.accountId !== "string" || !identity.test(value.accountId) || typeof value.locationId !== "string" || !identity.test(value.locationId)
      || typeof value.accessToken !== "string" || !value.accessToken.trim() || /\s/.test(value.accessToken)
      || typeof value.webhookSignatureKey !== "string" || !value.webhookSignatureKey.trim()) {
      throw new Error("Square configuration is invalid.");
    }
    const url = new URL(value.webhookNotificationUrl);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash || url.search
      || url.pathname !== `/api/payments/square/webhook/${value.providerId}`) throw new Error("Square notification address is invalid.");
    return value as SquareBinding;
  });
  if (new Set(bindings.map(b => b.providerId)).size !== bindings.length
    || new Set(bindings.map(b => `${b.accountId}:${b.environment}`)).size !== bindings.length) throw new Error("Square account configuration is ambiguous.");
  return bindings;
}

export function assertSquareBinding(binding: SquareBinding, row: ProviderRow, checkout = false) {
  if (row.id !== binding.providerId || row.tenant_id !== binding.tenantId || row.external_account_id !== binding.accountId
    || row.provider_type !== "square" || row.environment !== binding.environment || row.deleted_at) throw new Error("Square ownership does not match.");
  if (checkout && (row.status !== "active" || row.onboarding_status !== "connected" || row.health_status !== "healthy")) throw new Error("Square provider is not ready.");
}

export async function verifySquareSignature(body: string, signature: string, binding: Pick<SquareBinding,'webhookSignatureKey'|'webhookNotificationUrl'>): Promise<boolean> {
  if (!/^[A-Za-z0-9+/]{43}=$/.test(signature)) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(binding.webhookSignatureKey), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const bytes = Uint8Array.from(atob(signature), c => c.charCodeAt(0));
  // Verify with the configured subscription URL, never an attacker-controlled Host header.
  return crypto.subtle.verify("HMAC", key, bytes, encoder.encode(binding.webhookNotificationUrl + body));
}

export function approvedSquareCheckoutUrl(value: string, environment: "live" | "test"): string {
  const url = new URL(value);
  const host = environment === "test" ? "sandbox.square.link" : "square.link";
  if (url.protocol !== "https:" || url.hostname !== host || url.port || url.username || url.password || url.hash || !/^\/u\/[A-Za-z0-9_-]+$/.test(url.pathname)) throw new Error("Square checkout address is invalid.");
  return url.toString();
}

type Money = { amount: number; currency: string };
export type SquarePayment = {
  id: string; order_id?: string; location_id?: string; status: string;
  amount_money?: Money; total_money?: Money; tip_money?: Money; refunded_money?: Money;
};
export type SquareOrder = {
  id: string; location_id?: string; reference_id?: string; metadata?: Record<string, string>;
  total_money?: Money; tenders?: { id?: string; payment_id?: string }[];
};
export type SquareEvent = { event_id: string; merchant_id: string; type: string; created_at: string; data: { id: string; type: string; object: { payment?: SquarePayment } } };
export type SquareTransaction = { id: string; order_id: string; external_id: string | null; amount_cents: number; currency: string };
export type SquareSettlementDependencies = {
  retrievePayment(id: string): Promise<SquarePayment>;
  retrieveOrder(id: string): Promise<SquareOrder>;
  findTransaction(externalId: string): Promise<SquareTransaction | null>;
  commit(args: Record<string, unknown>): Promise<{ reason: string }>;
  reconcile(transactionId: string, event: SquareEvent, status: "pending" | "paid", payloadHash: string): Promise<void>;
};
const durable = new Set(["synced", "already-synced", "already-processed", "stale-transition-ignored", "synced-review-required"]);

/** A signed snapshot identifies what to fetch; only current Square reads can settle an attached order. */
export async function reconcileSquarePayment(event: SquareEvent, binding: SquareBinding, hash: string, deps: SquareSettlementDependencies) {
  if (!identity.test(event.event_id ?? "") || event.merchant_id !== binding.accountId
    || !Number.isFinite(Date.parse(event.created_at)) || !/^[a-f0-9]{64}$/.test(hash)) throw new Error("Square event identity does not match.");
  if (!["payment.created", "payment.updated"].includes(event.type)) throw new Error("Square event requires separate reconciliation.");
  const paymentId = event.data?.object?.payment?.id;
  if (event.data?.type !== "payment" || !paymentId || !identity.test(paymentId) || event.data.id !== paymentId) throw new Error("Square payment identity is incomplete.");
  const payment = await deps.retrievePayment(paymentId);
  if (payment.id !== paymentId || payment.location_id !== binding.locationId || !payment.order_id || !identity.test(payment.order_id)) throw new Error("Square payment ownership does not match.");
  const order = await deps.retrieveOrder(payment.order_id);
  const transaction = await deps.findTransaction(payment.order_id);
  // An account may have storefront payments unrelated to this app. No ledger entry is fabricated.
  if (!transaction) {
    // Do not acknowledge an app-owned payment that raced checkout attachment or timed out.
    if (order.metadata?.tenant_payment_provider_id === binding.providerId || order.metadata?.tenant_id === binding.tenantId) throw new Error("Square checkout attachment requires reconciliation.");
    return { reason: "unrelated-payment" };
  }
  const metadata = order.metadata;
  if (order.id !== payment.order_id || order.location_id !== binding.locationId || order.reference_id !== transaction.id
    || metadata?.tenant_id !== binding.tenantId || metadata?.tenant_payment_provider_id !== binding.providerId
    || metadata?.order_id !== transaction.order_id || metadata?.payment_transaction_id !== transaction.id
    || !uuid.test(transaction.id) || !uuid.test(transaction.order_id) || transaction.external_id !== order.id) throw new Error("Square order correlation does not match.");
  const amount = transaction.amount_cents;
  if (!Number.isSafeInteger(amount) || amount <= 0 || transaction.currency !== "USD"
    || [payment.amount_money, payment.total_money, order.total_money].some(m => !m || m.amount !== amount || m.currency !== "USD")
    || (payment.tip_money && (payment.tip_money.amount !== 0 || payment.tip_money.currency !== "USD"))
    || (payment.refunded_money && (payment.refunded_money.amount !== 0 || payment.refunded_money.currency !== "USD"))) throw new Error("Square amount or reversal requires reconciliation.");
  // A failed card attempt does not cancel a reusable Square checkout link or release its stock.
  // Square can issue a new payment on that same order. Leave the reservation pending.
  const status = payment.status === "COMPLETED" ? "paid" : "pending";
  if (!["COMPLETED", "APPROVED", "PENDING", "FAILED", "CANCELED"].includes(payment.status)) throw new Error("Square payment status is unknown.");
  // Pending is already the initial local state. Do not consume an event ID before it has
  // a terminal proof or regress an order after a different card attempt has completed.
  if (status === "pending") return { reason: "payment-pending" };
  if (status === "paid" && (order.tenders?.length !== 1 || (order.tenders[0].payment_id ?? order.tenders[0].id) !== payment.id)) throw new Error("Square completed tender does not match.");
  const result = await deps.commit({
    target_provider_type: "square", target_external_id: order.id, target_event_id: event.event_id,
    target_event_type: event.type, target_status: status, target_raw_response: { payment, order },
    target_tenant_id: binding.tenantId, target_order_id: transaction.order_id, target_transaction_id: transaction.id,
    target_provider_id: binding.providerId, target_provider_account_id: binding.accountId,
    target_amount_cents: amount, target_currency: "USD", target_verified_payload_sha256: hash,
  });
  if (!durable.has(result.reason)) throw new Error("Square settlement was not committed.");
  if (!["stale-transition-ignored", "synced-review-required"].includes(result.reason)) await deps.reconcile(transaction.id, event, status, hash);
  return result;
}
