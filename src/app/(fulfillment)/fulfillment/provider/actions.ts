"use server";
const randomUUID = () => crypto.randomUUID();
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getFulfillmentAccessSession } from "@/lib/fulfillment-access/data";
const uuid = z.uuid();
const version = z.coerce.number().int().positive().optional();

function path(form: FormData) {
  const id = z.uuid().safeParse(form.get("providerId"));
  const clientId = z.uuid().safeParse(form.get("clientId"));
  return id.success ? `/fulfillment/provider?provider=${id.data}${clientId.success ? `&client=${clientId.data}` : ""}` : "/fulfillment/provider";
}

function withMessage(target: string, kind: "error" | "updated", value: string) {
  const url = new URL(target, "http://local");
  url.searchParams.set(kind, value);
  return `${url.pathname}${url.search}`;
}

async function run(form: FormData, name: string, args: Record<string, unknown>, notice: string) {
  const target = path(form);
  const { client } = await getFulfillmentAccessSession();
  const { error } = await client.rpc(name, args);
  if (error) redirect(withMessage(target, "error", error.code === "40001" ? "changed" : "rejected"));
  revalidatePath("/fulfillment/provider");
  redirect(withMessage(target, "updated", notice));
}

export async function configureProviderProfileAction(form: FormData) {
  const parsed = z.object({
    providerId: uuid,
    displayName: z.string().trim().min(1).max(120),
    supportEmail: z.union([z.literal(""), z.email()]),
    logoUrl: z.union([z.literal(""), z.url().refine((value) => value.startsWith("https://"))]),
    accentColor: z.union([z.literal(""), z.string().regex(/^#[0-9A-Fa-f]{6}$/)]),
    expectedVersion: version,
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) redirect(withMessage(path(form), "error", "invalid"));
  await run(form, "configure_fulfillment_provider_profile", {
    p_provider: parsed.data.providerId,
    p_display_name: parsed.data.displayName,
    p_support_email: parsed.data.supportEmail,
    p_logo_url: parsed.data.logoUrl,
    p_accent_color: parsed.data.accentColor,
    p_expected_version: parsed.data.expectedVersion ?? null,
    p_request: randomUUID(),
  }, "profile");
}

export async function openProviderSupportCaseAction(form: FormData) {
  const parsed = z.object({
    providerId: uuid,
    category: z.enum(["access", "inventory", "orders", "payments", "devices", "export", "other"]),
    subject: z.string().trim().min(1).max(160),
    description: z.string().trim().min(1).max(4000),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) redirect(withMessage(path(form), "error", "invalid"));
  await run(form, "open_fulfillment_provider_support_case", {
    p_provider: parsed.data.providerId,
    p_client: null,
    p_category: parsed.data.category,
    p_subject: parsed.data.subject,
    p_description: parsed.data.description,
    p_request: randomUUID(),
  }, "support");
}

export async function requestProviderExportAction(form: FormData) {
  const parsed = z.object({
    providerId: uuid,
    scope: z.enum(["provider_configuration", "clients", "operations", "complete_portable"]),
    format: z.enum(["jsonl", "csv_bundle"]),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) redirect(withMessage(path(form), "error", "invalid"));
  await run(form, "request_fulfillment_provider_export", {
    p_provider: parsed.data.providerId,
    p_scope: parsed.data.scope,
    p_format: parsed.data.format,
    p_request: randomUUID(),
  }, "export");
}

export async function reviewProviderReadinessAction(form: FormData) {
  const parsed = z.object({
    providerId: uuid,
    stage: z.enum(["profile", "identity_review", "operations_review", "pilot_ready", "offboarded"]),
    verification: z.enum(["not_started", "pending", "verified", "rejected"]),
    operations: z.enum(["not_started", "pending", "passed", "failed"]),
    profileApproved: z.string().optional(),
    expectedVersion: version,
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) redirect(withMessage(path(form), "error", "invalid"));
  await run(form, "review_fulfillment_provider_readiness", {
    p_provider: parsed.data.providerId,
    p_stage: parsed.data.stage,
    p_verification: parsed.data.verification,
    p_operations: parsed.data.operations,
    p_checklist: { reviewed_from: "fulfillment_provider_center" },
    p_profile_approved: parsed.data.profileApproved === "on",
    p_expected_version: parsed.data.expectedVersion ?? null,
    p_request: randomUUID(),
  }, "readiness");
}

export async function setProviderEntitlementAction(form: FormData) {
  const parsed = z.object({
    providerId: uuid,
    status: z.enum(["inactive", "active", "suspended", "ended"]),
    expectedVersion: version,
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) redirect(withMessage(path(form), "error", "invalid"));
  await run(form, "set_fulfillment_provider_software_entitlement", {
    p_provider: parsed.data.providerId,
    p_status: parsed.data.status,
    p_expected_version: parsed.data.expectedVersion ?? null,
    p_request: randomUUID(),
  }, "entitlement");
}
