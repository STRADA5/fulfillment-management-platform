"use server";

const randomUUID = () => crypto.randomUUID();
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getFulfillmentAccessSession } from "@/lib/fulfillment-access/data";
import { FulfillmentPosCheckoutError, startFulfillmentPosOnlineCheckout } from "@/lib/fulfillment-pos/online-checkout";
import { FulfillmentHardwareError, reconcileFulfillmentHardwareCheckout, startFulfillmentHardwareCheckout } from "@/lib/fulfillment-pos/hardware";
import {prepareTaxReview} from "@/lib/fulfillment-tax/review";

const uuid = z.uuid();
const money = z.coerce.number().int().nonnegative();
const positive = z.coerce.number().int().positive();
const optionalUuid = z.preprocess(
  (value) => typeof value === "string" && value.trim() === "" ? undefined : value,
  uuid.optional(),
);
const optionalEmail = z.preprocess(
  (value) => typeof value === "string" && value.trim() === "" ? undefined : value,
  z.email().optional(),
);
const optionalText = z.preprocess(
  (value) => typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().trim().max(200).optional(),
);
const quoteLines = z.array(z.object({
  variant_id: uuid,
  batch_id: uuid,
  quantity: positive,
}).strict()).min(1).max(100);

function base(formData: FormData) {
  const client = z.uuid().safeParse(formData.get("clientTenantId"));
  return client.success ? `/fulfillment/pos?client=${client.data}` : "/fulfillment/pos";
}
function go(path: string, kind: "error" | "updated", value: string, extra?: Record<string, string>): never {
  const url = new URL(path, "http://local"); url.searchParams.set(kind, value);
  for (const [key, item] of Object.entries(extra ?? {})) url.searchParams.set(key, item);
  redirect(`${url.pathname}${url.search}`);
}
async function call(name: string, args: Record<string, unknown>) {
  const { client } = await getFulfillmentAccessSession(); return client.rpc(name, args);
}
async function mutation(formData: FormData, name: string, args: Record<string, unknown>, success: string) {
  const path = base(formData); const { error } = await call(name, args);
  if (error) go(path, "error", error.code === "40001" ? "changed" : "rejected");
  revalidatePath("/fulfillment/pos"); go(path, "updated", success);
}

export async function configurePosTaxAction(formData: FormData) {
  const parsed = z.object({ clientTenantId: uuid, region: z.string().trim().regex(/^[A-Za-z]{2}$/).transform(v => v.toUpperCase()), status: z.enum(["active", "disabled"]) }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) go(base(formData), "error", "invalid");
  await mutation(formData, "configure_pos_tax_coverage", { p_client: parsed.data.clientTenantId, p_region: parsed.data.region, p_status: parsed.data.status, p_expected_version: null, p_request: randomUUID() }, "tax-updated");
}
export async function createPosRegisterAction(formData: FormData) {
  const parsed = z.object({ clientTenantId: uuid, locationId: uuid, code: z.string().trim().min(1), name: z.string().trim().min(1), acceptsCash: z.string().optional() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) go(base(formData), "error", "invalid");
  await mutation(formData, "create_pos_register", { p_client: parsed.data.clientTenantId, p_location: parsed.data.locationId, p_code: parsed.data.code, p_name: parsed.data.name, p_accepts_cash: parsed.data.acceptsCash === "on", p_request: randomUUID() }, "register-created");
}
export async function assignPosRegisterAction(formData: FormData) {
  const parsed = z.object({ clientTenantId: uuid, registerId: uuid, membershipId: uuid, role: z.enum(["operator", "manager"]) }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) go(base(formData), "error", "invalid");
  await mutation(formData, "assign_pos_register", { p_register: parsed.data.registerId, p_membership: parsed.data.membershipId, p_role: parsed.data.role, p_status: "active", p_expected_version: null, p_request: randomUUID() }, "register-assigned");
}
export async function openPosSessionAction(formData: FormData) {
  const parsed = z.object({ clientTenantId: uuid, registerId: uuid, openingCashCents: money }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) go(base(formData), "error", "invalid");
  await mutation(formData, "open_pos_register_session", { p_register: parsed.data.registerId, p_opening_cash: parsed.data.openingCashCents, p_request: randomUUID() }, "session-opened");
}
export async function createPosQuoteAction(formData: FormData) {
  // A retail draft must never be silently quoted at wholesale/base prices.
  const modes=formData.getAll("priceMode");
  if(modes.length>1||modes.some(mode=>mode!=="retail"&&mode!=="wholesale"))go(base(formData),"error","invalid");
  if(modes[0]==="retail")go(base(formData),"error","retail-prices-required");
  if(formData.getAll("quoteRequestId").length!==1)go(base(formData),"error","invalid");
  const parsed = z.object({
    quoteRequestId: uuid,
    clientTenantId: uuid,
    registerId: uuid,
    locationId: uuid,
    fulfillmentMethod: z.enum(["local_handover", "shipment"]),
    region: z.string().trim().regex(/^[A-Za-z]{2}$/).transform(v => v.toUpperCase()),
    linesJson: z.string().min(2),
    discountCents: money,
    customerName: z.string().trim().min(1).max(200),
    organizationAccountId: optionalUuid,
    customerEmail: optionalEmail,
    customerPhone: optionalText,
    addressLine1: optionalText,
    addressLine2: optionalText,
    addressCity: optionalText,
    addressPostalCode: optionalText,
  }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) go(base(formData), "error", "invalid");
  let rawLines: unknown;
  try { rawLines = JSON.parse(parsed.data.linesJson); } catch { go(base(formData), "error", "invalid"); }
  const lines = quoteLines.safeParse(rawLines);
  if (!lines.success) go(base(formData), "error", "invalid");
  if (parsed.data.fulfillmentMethod === "shipment" && (
    !parsed.data.customerEmail || !parsed.data.addressLine1 ||
    !parsed.data.addressCity || !parsed.data.addressPostalCode
  )) go(base(formData), "error", "shipping-customer-required");
  const {client,user}=await getFulfillmentAccessSession();
  const args={
    p_client: parsed.data.clientTenantId,
    p_register: parsed.data.registerId,
    p_location: parsed.data.locationId,
    p_method: parsed.data.fulfillmentMethod,
    p_country: "US",
    p_region: parsed.data.region,
    p_lines: lines.data,
    p_discount: parsed.data.discountCents,
    p_customer: {
      name: parsed.data.customerName,
      email: parsed.data.customerEmail ?? null,
      phone: parsed.data.customerPhone ?? null,
      address: {
        name: parsed.data.customerName,
        line1: parsed.data.addressLine1 ?? null,
        line2: parsed.data.addressLine2 ?? null,
        city: parsed.data.addressCity ?? null,
        region: parsed.data.region,
        postal_code: parsed.data.addressPostalCode ?? null,
        country: "US",
      },
    },
    p_organization: parsed.data.organizationAccountId ?? null,
    p_request: parsed.data.quoteRequestId,
  };
  try{await prepareTaxReview(client,{actor:user.id,kind:"pos",scope:args.p_client,request:args.p_request},{register:args.p_register,location:args.p_location,method:args.p_method,region:args.p_region,lines:args.p_lines,discount:args.p_discount,customer:args.p_customer,organization:args.p_organization});}
  catch{go(base(formData),"error","tax-settings-required");}
  const {data,error}=await client.rpc("pos_quote_v5",args);
  if (error || !data || typeof data !== "object" || !("quote_id" in data)) {
    const reason = error?.message === "item_tax_review_required" ? "item-tax-review-required"
      : ["item_tax_collection_settings_required","pos_tax_coverage_required"].includes(error?.message??"") ? "tax-settings-required"
      : error?.message === "pos_organization_tier_required"
      ? "organization-tier-required"
      : error?.message === "pos_tier_price_unavailable"
        ? "tier-price-unavailable"
        : error?.code === "40001" ? "changed" : "rejected";
    go(base(formData), "error", reason);
  }
  revalidatePath("/fulfillment/pos"); go(base(formData), "updated", "quote-created");
}
export async function completePosCashSaleAction(formData: FormData) {
  const parsed = z.object({ clientTenantId: uuid, quoteId: uuid, expectedVersion: positive, sessionId: uuid, cashReceivedCents: money }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) go(base(formData), "error", "invalid");
  await mutation(formData, "complete_pos_cash_sale", { p_quote: parsed.data.quoteId, p_expected_version: parsed.data.expectedVersion, p_session: parsed.data.sessionId, p_cash_received: parsed.data.cashReceivedCents, p_request: randomUUID() }, "cash-sale-complete");
}
export async function closePosSessionAction(formData: FormData) {
  const parsed = z.object({ clientTenantId: uuid, sessionId: uuid, expectedVersion: positive, actualCashCents: money }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) go(base(formData), "error", "invalid");
  await mutation(formData, "close_pos_register_session", { p_session: parsed.data.sessionId, p_expected_version: parsed.data.expectedVersion, p_actual_cash: parsed.data.actualCashCents, p_request: randomUUID() }, "session-closed");
}
export async function requestPosRefundAction(formData: FormData) {
  const parsed = z.object({ clientTenantId: uuid, saleId: uuid, amountCents: positive, reason: z.string().trim().min(1).max(500) }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) go(base(formData), "error", "invalid");
  await mutation(formData, "request_pos_refund", { p_sale: parsed.data.saleId, p_amount: parsed.data.amountCents, p_reason: parsed.data.reason, p_request: randomUUID() }, "refund-requested");
}

export async function beginPosOnlineSaleAction(formData: FormData) {
  const path = base(formData);
  const parsed = z.object({ clientTenantId: uuid, quoteId: uuid, expectedVersion: positive, providerId: uuid, customerEmail: z.email() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) go(path, "error", "invalid");
  const { client } = await getFulfillmentAccessSession();
  try {
    const result = await startFulfillmentPosOnlineCheckout({ client, clientTenantId: parsed.data.clientTenantId, quoteId: parsed.data.quoteId, expectedVersion: parsed.data.expectedVersion, providerId: parsed.data.providerId, customerEmail: parsed.data.customerEmail, requestId: randomUUID() });
    revalidatePath("/fulfillment/pos"); go(path, "updated", "online-checkout-ready", { checkout: result.checkoutToken });
  } catch (error) {
    go(path, "error", error instanceof FulfillmentPosCheckoutError ? error.code : "reconciliation-required");
  }
}
export async function configurePosHardwareAction(formData: FormData) {
  const parsed=z.object({clientTenantId:uuid,providerId:uuid,capability:z.enum(["square_terminal","stripe_internet_reader","square_tap_to_pay","stripe_tap_to_pay"]),status:z.enum(["enabled","disabled"]),expectedVersion:positive.optional()}).safeParse(Object.fromEntries(formData));
  if(!parsed.success)go(base(formData),"error","invalid");await mutation(formData,"configure_pos_hardware_capability",{p_client:parsed.data.clientTenantId,p_provider:parsed.data.providerId,p_capability:parsed.data.capability,p_status:parsed.data.status,p_expected_version:parsed.data.expectedVersion??null,p_request:randomUUID()},"hardware-configured");
}
export async function beginPosHardwareSaleAction(formData:FormData){const path=base(formData);const parsed=z.object({clientTenantId:uuid,quoteId:uuid,expectedVersion:positive,readerId:uuid}).safeParse(Object.fromEntries(formData));if(!parsed.success)go(path,"error","invalid");const {client}=await getFulfillmentAccessSession();try{await startFulfillmentHardwareCheckout({client,clientTenantId:parsed.data.clientTenantId,quoteId:parsed.data.quoteId,expectedVersion:parsed.data.expectedVersion,readerId:parsed.data.readerId,requestId:randomUUID()});revalidatePath("/fulfillment/pos");go(path,"updated","hardware-started");}catch(error){go(path,"error",error instanceof FulfillmentHardwareError?error.code:"reconciliation-required");}}
export async function reconcilePosHardwareSaleAction(formData:FormData){const parsed=z.object({clientTenantId:uuid,attemptId:uuid}).safeParse(Object.fromEntries(formData));if(!parsed.success)go(base(formData),"error","invalid");const {client}=await getFulfillmentAccessSession();try{await reconcileFulfillmentHardwareCheckout({client,clientTenantId:parsed.data.clientTenantId,attemptId:parsed.data.attemptId});revalidatePath("/fulfillment/pos");go(base(formData),"updated","hardware-reconciled");}catch{go(base(formData),"error","reconciliation-required");}}
