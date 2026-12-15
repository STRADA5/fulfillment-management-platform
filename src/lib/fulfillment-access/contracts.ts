import { z } from "zod";

const uuid = z.uuid();
const capabilities = z.array(z.string().min(1));
const service = z.object({
  service_key: z.enum(["fulfillment", "wholesale"]),
  status: z.enum(["requested", "enabled", "disabled"]),
});

export const FulfillmentAccessContextsSchema = z.object({
  platform_admin: z.boolean(),
  platform_capabilities: capabilities,
  providers: z.array(z.object({
    id: uuid,
    tenant_id: uuid,
    name: z.string(),
    account_kind: z.enum(["internal", "external"]),
    status: z.enum(["onboarding", "active", "suspended", "archived"]),
    role: z.enum(["provider_manager", "warehouse_staff", "viewer"]).nullable(),
    membership_version: z.number().int().positive().nullable(),
    capabilities,
  })),
  clients: z.array(z.object({
    relationship_id: uuid,
    provider_id: uuid,
    client_tenant_id: uuid,
    name: z.string(),
    status: z.enum(["active"]),
    role: z.enum(["client_owner", "client_manager", "salesperson", "pos_employee", "viewer"]).nullable(),
    membership_version: z.number().int().positive().nullable(),
    capabilities,
  })),
});

export const FulfillmentPendingInvitationSchema = z.object({
  id: uuid,
  scope_kind: z.enum(["provider", "client"]),
  role: z.string(),
  status: z.literal("pending"),
  version: z.number().int().positive(),
  expires_at: z.string().datetime({ offset: true }),
  workspace_name: z.string(),
});

export const FulfillmentPendingRelationshipSchema = z.object({
  id: uuid,
  provider_id: uuid,
  client_tenant_id: uuid,
  provider_name: z.string(),
  client_name: z.string(),
  status: z.literal("pending_client_acceptance"),
  version: z.number().int().positive(),
  services: z.array(z.enum(["fulfillment", "wholesale"])),
});

export const FulfillmentAdminOverviewSchema = z.object({
  providers: z.array(z.object({
    id: uuid,
    operator_tenant_id: uuid,
    name: z.string(),
    account_kind: z.enum(["internal", "external"]),
    status: z.enum(["onboarding", "active", "suspended", "archived"]),
    version: z.number().int().positive(),
    services: z.array(service),
    active_staff: z.number().int().nonnegative(),
    active_clients: z.number().int().nonnegative(),
  })),
  relationships: z.array(z.object({
    id: uuid,
    provider_id: uuid,
    client_tenant_id: uuid,
    provider_name: z.string(),
    client_name: z.string(),
    status: z.enum(["pending_client_acceptance", "active", "revoked"]),
    version: z.number().int().positive(),
    services: z.array(service),
  })),
});

export const FulfillmentAccessManagementSchema = z.object({
  scope_kind: z.enum(["provider", "client"]),
  scope_id: uuid,
  scope_name: z.string(),
  members: z.array(z.object({
    id: uuid,
    user_id: uuid,
    user_code: z.string().nullable().optional(),
    email: z.string().email(),
    role: z.string(),
    status: z.enum(["active", "disabled"]),
    version: z.number().int().positive(),
  })),
  invitations: z.array(z.object({
    id: uuid,
    email: z.string().email(),
    role: z.string(),
    status: z.enum(["pending", "accepted", "revoked", "expired"]),
    version: z.number().int().positive(),
    expires_at: z.string().datetime({ offset: true }),
    delivery_status: z.enum(["queued", "sent", "delivered", "opened", "clicked", "bounced", "failed", "skipped"]).nullable(),
  })),
  relationships: z.array(z.object({
    id: uuid,
    scope_tenant_id: uuid,
    workspace_name: z.string(),
    status: z.enum(["pending_client_acceptance", "active", "revoked"]),
    version: z.number().int().positive(),
    provider_status: z.enum(["onboarding", "active", "suspended", "archived"]),
    services: z.array(service),
  })),
  entitlement: z.object({
    client_tenant_id: uuid,
    plan_key: z.literal("pilot_25"),
    status: z.enum(["active", "suspended", "disabled"]),
    included_active_staff: z.literal(25),
    version: z.number().int().positive(),
  }).passthrough().nullable(),
});

export type FulfillmentAdminOverview = z.infer<typeof FulfillmentAdminOverviewSchema>;
