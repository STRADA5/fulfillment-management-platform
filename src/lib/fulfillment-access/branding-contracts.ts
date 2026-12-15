import { z } from "zod";
export const CLIENT_LOGO_BUCKET = "solseal-client-logos";
export const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const text = (max: number) => z.string().trim().max(max).regex(/^[^\u0000-\u001f\u007f]*$/);
export const BrandAddress = z.object({ line1: text(200).default(""), line2: text(200).default(""), city: text(200).default(""), region: text(200).default(""), postal_code: text(200).default(""), country: text(200).default("") }).strict();
export const ClientBrandDetails = z.object({ company_name: text(160).min(2), contact_email: z.email().max(254), phone: text(40), address: BrandAddress, accent_color: z.string().regex(/^#[a-f0-9]{6}$/i) }).strict();
export const ClientBrandProfile = z.object({ tenant_id: z.uuid(), version: z.number().int().nonnegative(), logo_id: z.uuid().nullable(), last_request_id: z.uuid().nullable(), details: ClientBrandDetails }).strict();
export function publicClientLogoPath(tenant: string, logo: string) {
  return `/brand/client/${z.uuid().parse(tenant)}/${z.uuid().parse(logo)}`;
}
