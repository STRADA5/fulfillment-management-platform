"use server";

import { parseTransferReceipt } from "@/lib/fulfillment-inventory/transfer-receipt";

const randomUUID = () => crypto.randomUUID();
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { safeFulfillmentReturn } from "@/lib/auth/redirect";
import { getFulfillmentAccessSession } from "@/lib/fulfillment-access/data";

const uuid = z.uuid();
const optionalUuid = z.union([uuid, z.literal("")]).transform((value) => value || null);
const positive = z.coerce.number().int().positive();

function returnTo(formData: FormData) {
  return safeFulfillmentReturn(formData.get("returnTo"), ["/fulfillment/inventory"], "/fulfillment/inventory");
}

function message(path: string, kind: "error" | "updated", value: string) {
  const url = new URL(safeFulfillmentReturn(path, ["/fulfillment/inventory"], "/fulfillment/inventory"), "https://fulfillment.invalid");
  url.searchParams.set(kind, value);
  return `${url.pathname}${url.search}`;
}

async function call(name: string, args: Record<string, unknown>) {
  const { client } = await getFulfillmentAccessSession();
  const { data, error } = await client.rpc(name, args);
  return { data, error };
}

async function finish(path: string, name: string, args: Record<string, unknown>, success: string, errorMessages?: ReadonlyMap<string, string>) {
  const { error } = await call(name, args);
  if (error) {
    const reason = errorMessages?.get(error.message) ?? (error.code === "40001" ? "changed" : "save-failed");
    redirect(message(path, "error", reason));
  }
  revalidatePath("/fulfillment/inventory");
  redirect(message(path, "updated", success));
}

const createLocationErrors = new Map([
  ["fulfillment_location_invalid", "location-invalid"],
  ["fulfillment_location_scope_invalid", "location-invalid"],
  ["fulfillment_location_code_exists", "location-code-exists"],
  ["fulfillment_provider_manager_required", "location-access"],
  ["fulfillment_provider_unavailable", "location-access"],
  ["fulfillment_client_settings_required", "location-access"],
]);

export async function createFulfillmentLocationAction(formData: FormData) {
  const path = returnTo(formData);
  const parsed = z.object({
    scopeKind: z.enum(["provider", "client"]), scopeId: uuid, kind: z.enum(["warehouse", "store", "rep"]),
    code: z.string().trim().regex(/^[a-z0-9][a-z0-9._-]{0,31}$/i),
    name: z.string().trim().min(2).max(120),
    timezone: z.string().trim().min(1).max(80),
    line1: z.string().trim().min(2).max(160),
    city: z.string().trim().min(2).max(100),
    region: z.string().trim().min(2).max(100),
    postalCode: z.string().trim().min(3).max(20),
    countryCode: z.string().trim().toUpperCase().pipe(z.literal("US")),
  }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(message(path, "error", "location-invalid"));
  const value = parsed.data;
  await finish(path, "create_fulfillment_location", {
    p_scope_kind: value.scopeKind, p_provider: value.scopeKind === "provider" ? value.scopeId : null,
    p_client_tenant: value.scopeKind === "client" ? value.scopeId : null, p_kind: value.kind, p_code: value.code,
    p_name: value.name, p_timezone: value.timezone,
    p_address: { name: value.name, line1: value.line1, city: value.city, region: value.region, postal_code: value.postalCode, country_code: value.countryCode },
    p_request: randomUUID(),
  }, "location-created", createLocationErrors);
}

export async function saveFulfillmentLocationAssignmentAction(formData: FormData) {
  const path = returnTo(formData);
  const fields = ["locationId", "scopeKind", "membershipId", "role", "status", "version", "requestId"] as const;
  if (fields.some((field) => formData.getAll(field).length !== 1)) redirect(message(path, "error", "invalid"));
  const input = z.object({
    locationId: uuid,
    scopeKind: z.enum(["provider", "client"]),
    membershipId: uuid,
    role: z.enum(["manager", "operator", "receiver", "viewer"]),
    status: z.enum(["active", "disabled"]),
    version: z.union([z.literal(""), z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().int().max(2147483647))]),
    requestId: uuid,
  }).safeParse(Object.fromEntries(fields.map((field) => [field, formData.get(field)])));
  if (!input.success) redirect(message(path, "error", "invalid"));
  const value = input.data;
  if (value.version === "" && value.status !== "active") redirect(message(path, "error", "invalid"));
  const result = await call("set_fulfillment_location_assignment", {
    p_location: value.locationId, p_membership_scope: value.scopeKind, p_membership: value.membershipId,
    p_role: value.role, p_status: value.status, p_expected_version: value.version || null,
    p_request: value.requestId,
  });
  const receipt = z.object({ assignment_id: uuid, status: z.literal(value.status), version: z.number().int() }).safeParse(result.data);
  if (result.error || !receipt.success || receipt.data.version !== (Number(value.version) + 1)) {
    redirect(message(path, "error", result.error?.code === "40001" ? "changed" : "assignment-unverified"));
  }
  revalidatePath("/fulfillment/inventory");
  redirect(message(path, "updated", "assignment-saved"));
}

export async function proposeFulfillmentSkuMappingAction(formData: FormData) {
  const path = returnTo(formData);
  const parsed = z.object({ relationshipId: uuid, providerVariantId: uuid, clientVariantId: uuid }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(message(path, "error", "invalid"));
  await finish(path, "propose_fulfillment_sku_mapping", {
    p_relationship: parsed.data.relationshipId, p_provider_variant: parsed.data.providerVariantId,
    p_client_variant: parsed.data.clientVariantId, p_request: randomUUID(),
  }, "mapping-proposed");
}

export async function decideFulfillmentSkuMappingAction(formData: FormData) {
  const path = returnTo(formData);
  const parsed = z.object({ mappingId: uuid, status: z.enum(["active", "rejected", "disabled"]), expectedVersion: positive }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(message(path, "error", "invalid"));
  await finish(path, "decide_fulfillment_sku_mapping", {
    p_mapping: parsed.data.mappingId, p_status: parsed.data.status, p_expected_version: parsed.data.expectedVersion, p_request: randomUUID(),
  }, "mapping-updated");
}

export async function initializeFulfillmentStockAction(formData: FormData) {
  const path = returnTo(formData);
  const parsed = z.object({ ownerTenantId: uuid, custodianProviderId: optionalUuid, locationId: uuid, batchId: uuid }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(message(path, "error", "invalid"));
  await finish(path, "initialize_fulfillment_batch_stock", {
    p_owner_tenant: parsed.data.ownerTenantId, p_custodian_provider: parsed.data.custodianProviderId,
    p_location: parsed.data.locationId, p_batch: parsed.data.batchId, p_request: randomUUID(),
  }, "stock-initialized");
}

export async function requestFulfillmentTransferAction(formData: FormData) {
  const path = returnTo(formData);
  const parsed = z.object({ sourceLocationId: uuid, destinationLocationId: uuid, batchId: uuid, destinationBatchId: optionalUuid, quantity: positive, titleTransfer: z.string().optional() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(message(path, "error", "invalid"));
  await finish(path, "request_fulfillment_transfer", {
    p_source_location: parsed.data.sourceLocationId, p_destination_location: parsed.data.destinationLocationId,
    p_title_transfer: parsed.data.titleTransfer === "on", p_lines: [{ batch_id: parsed.data.batchId, destination_batch_id: parsed.data.destinationBatchId, quantity: parsed.data.quantity }],
    p_request: randomUUID(),
  }, "transfer-requested");
}

export async function dispatchFulfillmentTransferAction(formData: FormData) {
  const path = returnTo(formData);
  const parsed = z.object({ transferId: uuid, expectedVersion: positive }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(message(path, "error", "invalid"));
  await finish(path, "dispatch_fulfillment_transfer", { p_transfer: parsed.data.transferId, p_expected_version: parsed.data.expectedVersion, p_request: randomUUID() }, "transfer-dispatched");
}

export async function receiveFulfillmentTransferAction(formData: FormData) {
  const path = returnTo(formData);
  const parsed = parseTransferReceipt(formData);
  if (!parsed.success) redirect(message(path, "error", "invalid"));
  await finish(path, "receive_fulfillment_transfer", {
    p_transfer: parsed.data.transferId, p_expected_version: parsed.data.expectedVersion,
    p_received_lines: parsed.data.lines, p_request: randomUUID(),
  }, "transfer-received");
}

export async function registerFulfillmentOrderSplitAction(formData: FormData) {
  const path = returnTo(formData);
  const parsed = z.object({ clientTenantId: uuid, orderOne: uuid, locationOne: uuid, methodOne: z.enum(["local_handover", "shipment"]), orderTwo: uuid, locationTwo: uuid, methodTwo: z.enum(["local_handover", "shipment"]) }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(message(path, "error", "invalid"));
  await finish(path, "register_fulfillment_order_split", {
    p_client_tenant: parsed.data.clientTenantId,
    p_orders: [
      { order_id: parsed.data.orderOne, stock_source_location_id: parsed.data.locationOne, fulfillment_method: parsed.data.methodOne },
      { order_id: parsed.data.orderTwo, stock_source_location_id: parsed.data.locationTwo, fulfillment_method: parsed.data.methodTwo },
    ], p_request: randomUUID(),
  }, "split-registered");
}

export async function linkFulfillmentOrderAction(formData: FormData) {
  const path = returnTo(formData);
  const parsed = z.object({
    clientTenantId: uuid, retailOrderId: uuid, workflow: z.enum(["local", "client_warehouse", "supplier_owned"]), providerId: optionalUuid,
    relationshipId: optionalUuid, wholesaleOrderId: optionalUuid, fulfillmentOperationId: optionalUuid, splitGroupId: optionalUuid,
    sourceLocationId: uuid, fulfillmentMethod: z.enum(["local_handover", "shipment"]),
  }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(message(path, "error", "invalid"));
  await finish(path, "link_fulfillment_order_workflow", {
    p_client_tenant: parsed.data.clientTenantId, p_retail_order: parsed.data.retailOrderId, p_workflow: parsed.data.workflow,
    p_provider: parsed.data.providerId, p_relationship: parsed.data.relationshipId, p_wholesale_order: parsed.data.wholesaleOrderId,
    p_fulfillment_operation: parsed.data.fulfillmentOperationId, p_split_group: parsed.data.splitGroupId,
    p_source_location: parsed.data.sourceLocationId, p_fulfillment_method: parsed.data.fulfillmentMethod, p_request: randomUUID(),
  }, "order-linked");
}

export async function cancelFulfillmentLinkAction(formData: FormData) {
  const path = returnTo(formData);
  const parsed = z.object({ linkedOrderId: uuid, expectedVersion: positive }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(message(path, "error", "invalid"));
  await finish(path, "record_fulfillment_link_cancellation", { p_link: parsed.data.linkedOrderId, p_expected_version: parsed.data.expectedVersion, p_request: randomUUID() }, "link-cancelled");
}

export async function receiveFulfillmentReturnAction(formData: FormData) {
  const path = returnTo(formData);
  const parsed = z.object({ linkedOrderId: uuid, locationId: uuid, orderItemId: uuid, destinationBatchId: uuid, quantity: positive }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(message(path, "error", "invalid"));
  await finish(path, "receive_fulfillment_return", {
    p_link: parsed.data.linkedOrderId, p_location: parsed.data.locationId,
    p_lines: [{ order_item_id: parsed.data.orderItemId, destination_batch_id: parsed.data.destinationBatchId, quantity: parsed.data.quantity }],
    p_request: randomUUID(),
  }, "return-received");
}
