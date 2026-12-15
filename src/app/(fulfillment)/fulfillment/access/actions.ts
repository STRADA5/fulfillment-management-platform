"use server";

const randomUUID = () => crypto.randomUUID();
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { safeFulfillmentReturn } from "@/lib/auth/redirect";
import { getFulfillmentAccessSession } from "@/lib/fulfillment-access/data";
import { deliverStaffInvitation } from "@/lib/fulfillment-access/staff-mail";

const uuid = z.uuid();
const version = z.coerce.number().int().positive();

function safeReturnTo(value: FormDataEntryValue | null) {
  return safeFulfillmentReturn(value, ["/fulfillment/access", "/fulfillment/invitations"], "/fulfillment/access");
}

function withMessage(path: string, kind: "error" | "updated", value: string) {
  const url = new URL(safeReturnTo(path), "https://fulfillment.invalid");
  url.searchParams.set(kind, value);
  return `${url.pathname}${url.search}`;
}

async function call(name: string, args: Record<string, unknown>) {
  const { client } = await getFulfillmentAccessSession();
  const { error } = await client.rpc(name, args);
  return error;
}

export async function registerFulfillmentProviderAction(formData: FormData) {
  const parsed = z.object({
    tenantId: uuid,
    accountKind: z.enum(["internal", "external"]),
    services: z.array(z.enum(["fulfillment", "wholesale"])).min(1),
  }).safeParse({
    tenantId: formData.get("tenantId"),
    accountKind: formData.get("accountKind"),
    services: formData.getAll("services"),
  });
  if (!parsed.success) redirect("/fulfillment/access?error=fulfillment-provider-invalid");
  const error = await call("register_fulfillment_provider", {
    p_operator_tenant: parsed.data.tenantId,
    p_account_kind: parsed.data.accountKind,
    p_service_keys: parsed.data.services,
    p_request: randomUUID(),
  });
  if (error) redirect("/fulfillment/access?error=fulfillment-provider-save-failed");
  revalidatePath("/fulfillment/access");
  revalidatePath("/fulfillment", "layout");
  redirect("/fulfillment/access?updated=fulfillment-provider-created");
}

export async function setFulfillmentProviderStatusAction(formData: FormData) {
  const parsed = z.object({ providerId: uuid, status: z.enum(["active", "suspended"]), expectedVersion: version }).safeParse({
    providerId: formData.get("providerId"), status: formData.get("status"), expectedVersion: formData.get("expectedVersion"),
  });
  if (!parsed.success) redirect("/fulfillment/access?error=fulfillment-provider-invalid");
  const error = await call("set_fulfillment_provider_status", {
    p_provider: parsed.data.providerId,
    p_status: parsed.data.status,
    p_expected_version: parsed.data.expectedVersion,
    p_request: randomUUID(),
  });
  if (error) redirect(`/fulfillment/access?error=${error.code === "40001" ? "fulfillment-provider-changed" : "fulfillment-provider-save-failed"}`);
  revalidatePath("/fulfillment/access");
  revalidatePath("/fulfillment", "layout");
  redirect("/fulfillment/access?updated=fulfillment-provider-status-updated");
}

export async function requestFulfillmentRelationshipAction(formData: FormData) {
  const returnTo = safeReturnTo(formData.get("returnTo"));
  const parsed = z.object({
    providerId: uuid,
    clientTenantId: uuid,
    services: z.array(z.enum(["fulfillment", "wholesale"])).min(1),
  }).safeParse({
    providerId: formData.get("providerId"), clientTenantId: formData.get("clientTenantId"), services: formData.getAll("services"),
  });
  if (!parsed.success) redirect(withMessage(returnTo, "error", "relationship-invalid"));
  const error = await call("request_fulfillment_client_relationship", {
    p_provider: parsed.data.providerId,
    p_client_tenant: parsed.data.clientTenantId,
    p_service_keys: parsed.data.services,
    p_request: randomUUID(),
  });
  if (error) redirect(withMessage(returnTo, "error", error.code === "23505" ? "relationship-exists" : "relationship-save-failed"));
  revalidatePath("/fulfillment", "layout");
  redirect(withMessage(returnTo, "updated", "relationship-requested"));
}

export async function acceptFulfillmentRelationshipAction(formData: FormData) {
  const returnTo = safeReturnTo(formData.get("returnTo"));
  const parsed = z.object({ relationshipId: uuid, expectedVersion: version }).safeParse({
    relationshipId: formData.get("relationshipId"), expectedVersion: formData.get("expectedVersion"),
  });
  if (!parsed.success) redirect(withMessage(returnTo, "error", "relationship-invalid"));
  const error = await call("accept_fulfillment_client_relationship", {
    p_relationship: parsed.data.relationshipId,
    p_expected_version: parsed.data.expectedVersion,
    p_request: randomUUID(),
  });
  if (error) redirect(withMessage(returnTo, "error", error.code === "40001" ? "relationship-changed" : "relationship-save-failed"));
  revalidatePath("/fulfillment", "layout");
  redirect(withMessage(returnTo, "updated", "relationship-accepted"));
}

export async function revokeFulfillmentRelationshipAction(formData: FormData) {
  const returnTo = safeReturnTo(formData.get("returnTo"));
  const parsed = z.object({ relationshipId: uuid, expectedVersion: version }).safeParse({
    relationshipId: formData.get("relationshipId"), expectedVersion: formData.get("expectedVersion"),
  });
  if (!parsed.success) redirect(withMessage(returnTo, "error", "relationship-invalid"));
  const error = await call("revoke_fulfillment_client_relationship", {
    p_relationship: parsed.data.relationshipId,
    p_expected_version: parsed.data.expectedVersion,
    p_request: randomUUID(),
  });
  if (error) redirect(withMessage(returnTo, "error", error.code === "40001" ? "relationship-changed" : "relationship-save-failed"));
  revalidatePath("/fulfillment/access");
  revalidatePath("/fulfillment", "layout");
  redirect(withMessage(returnTo, "updated", "relationship-revoked"));
}

export async function inviteFulfillmentStaffAction(formData: FormData) {
  const returnTo = safeReturnTo(formData.get("returnTo"));
  const parsed = z.object({
    scopeKind: z.enum(["provider", "client"]),
    scopeId: uuid,
    email: z.string().trim().email().max(254),
    role: z.enum(["provider_manager", "warehouse_staff", "client_owner", "client_manager", "salesperson", "pos_employee", "viewer"]),
  }).safeParse({
    scopeKind: formData.get("scopeKind"), scopeId: formData.get("scopeId"), email: formData.get("email"), role: formData.get("role"),
  });
  if (!parsed.success) redirect(withMessage(returnTo, "error", "staff-invitation-invalid"));
  const { client } = await getFulfillmentAccessSession();
  const { data, error } = await client.rpc("invite_fulfillment_staff_v2", {
    p_scope_kind: parsed.data.scopeKind,
    p_provider: parsed.data.scopeKind === "provider" ? parsed.data.scopeId : null,
    p_client_tenant: parsed.data.scopeKind === "client" ? parsed.data.scopeId : null,
    p_email: parsed.data.email,
    p_role: parsed.data.role,
    p_request: randomUUID(),
  });
  if (error) redirect(withMessage(returnTo, "error", error.code === "23505" ? "staff-invitation-exists" : "staff-invitation-save-failed"));
  const invitation = z.object({ invitation_id: uuid,version:z.number().int().positive(), status: z.literal("pending") }).safeParse(data);
  const delivery = invitation.success ? (await deliverStaffInvitation({invitation:invitation.data.invitation_id,version:invitation.data.version,request:randomUUID(),resend:false,unconfirmedAck:false})).state : "unconfirmed";
  revalidatePath("/fulfillment", "layout");
  redirect(withMessage(returnTo, "updated", `staff-invitation-${delivery}`));
}

export async function revokeFulfillmentInvitationAction(formData: FormData) {
  const returnTo = safeReturnTo(formData.get("returnTo"));
  const parsed = z.object({ invitationId: uuid, expectedVersion: version }).safeParse({
    invitationId: formData.get("invitationId"), expectedVersion: formData.get("expectedVersion"),
  });
  if (!parsed.success) redirect(withMessage(returnTo, "error", "staff-invitation-invalid"));
  const error = await call("revoke_fulfillment_staff_invitation", {
    p_invitation: parsed.data.invitationId,
    p_expected_version: parsed.data.expectedVersion,
    p_request: randomUUID(),
  });
  if (error) redirect(withMessage(returnTo, "error", error.code === "40001" ? "staff-invitation-changed" : "staff-invitation-save-failed"));
  revalidatePath("/fulfillment", "layout");
  redirect(withMessage(returnTo, "updated", "staff-invitation-revoked"));
}

export async function acceptFulfillmentInvitationAction(formData: FormData) {
  const parsed = z.object({ invitationId: uuid, expectedVersion: version }).safeParse({
    invitationId: formData.get("invitationId"), expectedVersion: formData.get("expectedVersion"),
  });
  if (!parsed.success) redirect("/fulfillment/invitations?error=staff-invitation-invalid");
  const error = await call("accept_fulfillment_staff_invitation", {
    p_invitation: parsed.data.invitationId,
    p_expected_version: parsed.data.expectedVersion,
    p_request: randomUUID(),
  });
  if (error) redirect(`/fulfillment/invitations?error=${error.code === "40001" ? "staff-invitation-changed" : "staff-invitation-save-failed"}`);
  revalidatePath("/fulfillment", "layout");
  redirect("/fulfillment/access?updated=staff-invitation-accepted");
}

export async function setFulfillmentMemberStatusAction(formData: FormData) {
  const returnTo = safeReturnTo(formData.get("returnTo"));
  const parsed = z.object({ membershipId: uuid, scopeKind: z.enum(["provider", "client"]), status: z.enum(["active", "disabled"]), expectedVersion: version }).safeParse({
    membershipId: formData.get("membershipId"), scopeKind: formData.get("scopeKind"), status: formData.get("status"), expectedVersion: formData.get("expectedVersion"),
  });
  if (!parsed.success) redirect(withMessage(returnTo, "error", "staff-status-invalid"));
  const error = await call("set_fulfillment_staff_status", {
    p_membership: parsed.data.membershipId,
    p_scope_kind: parsed.data.scopeKind,
    p_status: parsed.data.status,
    p_expected_version: parsed.data.expectedVersion,
    p_request: randomUUID(),
  });
  if (error) redirect(withMessage(returnTo, "error", error.code === "40001" ? "staff-status-changed" : "staff-status-save-failed"));
  revalidatePath("/fulfillment", "layout");
  redirect(withMessage(returnTo, "updated", "staff-status-updated"));
}

export async function transferFulfillmentOwnershipAction(formData: FormData) {
  const returnTo = safeReturnTo(formData.get("returnTo"));
  const target = String(formData.get("targetMembership") ?? "").split(":");
  const parsed = z.object({ clientTenantId: uuid, targetMembershipId: uuid, ownerVersion: version, targetVersion: version }).safeParse({
    clientTenantId: formData.get("clientTenantId"), targetMembershipId: target[0], ownerVersion: formData.get("ownerVersion"), targetVersion: target[1],
  });
  if (!parsed.success) redirect(withMessage(returnTo, "error", "ownership-transfer-invalid"));
  const error = await call("transfer_fulfillment_client_ownership", {
    p_client_tenant: parsed.data.clientTenantId,
    p_target_membership: parsed.data.targetMembershipId,
    p_expected_owner_version: parsed.data.ownerVersion,
    p_expected_target_version: parsed.data.targetVersion,
    p_request: randomUUID(),
  });
  if (error) redirect(withMessage(returnTo, "error", error.code === "40001" ? "staff-status-changed" : "ownership-transfer-failed"));
  revalidatePath("/fulfillment", "layout");
  redirect(withMessage(returnTo, "updated", "ownership-transferred"));
}
