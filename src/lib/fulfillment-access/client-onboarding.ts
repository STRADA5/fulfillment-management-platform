import { z } from "zod";

const clean = (max: number) => z.string().trim().max(max).regex(/^[^\u0000-\u001f\u007f]*$/);
export const NewClientDetails = z.object({
  company_name: clean(160).min(2),
  slug: z.string().min(3).max(63).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  owner_email: z.string().trim().max(254).pipe(z.email()).transform(s => s.toLowerCase()),
  contact_email: z.string().trim().max(254).pipe(z.email()).transform(s => s.toLowerCase()),
  timezone: z.string().trim().min(1).max(100).refine(value => { try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; } }).transform(value=>new Intl.DateTimeFormat("en",{timeZone:value}).resolvedOptions().timeZone),
  parent_company: clean(160), phone: clean(40),
  address: z.object({ line1: clean(200), line2: clean(200), city: clean(200), region: clean(200), postal_code: clean(200), country: z.string().regex(/^[A-Z]{2}$/) }).strict(),
}).strict();
export const NewClientReceipt = z.object({ invitation_id: z.uuid(), client_tenant_id: z.uuid(), status: z.literal("pending"), version: z.literal(1), company_name: z.string(), owner_email: z.email() }).strict();
export const ClientOnboardingRow = z.object({ id: z.uuid(), client_tenant_id: z.uuid(), owner_email: z.email(), status: z.enum(["pending", "active", "cancelled"]), version: z.number().int().positive(), company_name: z.string(), expires_at: z.string(), created_at: z.string() }).strict();
export const ClientOwnerInvitation = z.object({ id: z.uuid(), client_tenant_id: z.uuid(), company_name: z.string(), provider_name: z.string(), status: z.enum(["pending", "active", "cancelled"]), version: z.number().int().positive(), expires_at: z.string() }).strict();
export function clientOwnerInvitationPath(invitation: string) {
  return `/join/client?invitation=${z.uuid().parse(invitation)}`;
}
export function clientOwnerAcceptancePath(invitation: string) {
  return `/fulfillment/clients/accept?invitation=${z.uuid().parse(invitation)}`;
}
