"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ClientBrandDetails, MAX_LOGO_BYTES } from "@/lib/fulfillment-access/branding-contracts";
import { normalizeClientLogo } from "@/lib/fulfillment-access/logo-image";
import { logoDigest, storePreparedClientLogo } from "@/lib/fulfillment-access/logo-storage";
export type BrandEditResult = { status: "idle" | "invalid" | "denied" | "changed" | "unavailable" };
const identity = z.object({ actor: z.uuid(), tenant: z.uuid(), request: z.uuid(), version: z.coerce.number().int().nonnegative() });
const identityFields = ["actor", "tenant", "request", "version"];
function parseIdentity(form: FormData) {
  if (identityFields.some(n => form.getAll(n).length !== 1)) return null;
  const parsed = identity.safeParse(Object.fromEntries(identityFields.map(n => [n, form.get(n)])));
  return parsed.success ? parsed.data : null;
}
function code(error: { code?: string } | null): BrandEditResult {
  return { status: error?.code === "40001" ? "changed" : error?.code === "42501" ? "denied" : "unavailable" };
}
export async function saveBrandDetails(_: BrandEditResult, form: FormData): Promise<BrandEditResult> {
  const scope = parseIdentity(form);
  const names = ["company_name", "contact_email", "phone", "accent_color", "line1", "line2", "city", "region", "postal_code", "country"];
  if (!scope || names.some(n => form.getAll(n).length !== 1)) return { status: "invalid" };
  const details = ClientBrandDetails.safeParse({ ...Object.fromEntries(names.slice(0,4).map(n => [n, form.get(n)])), address: Object.fromEntries(names.slice(4).map(n => [n, form.get(n)])) });
  if (!details.success) return { status: "invalid" };
  try {
    const client = await createSupabaseServerClient();
    const auth = await client.auth.getUser();
    if (auth.error || auth.data.user?.id !== scope.actor) return { status: "denied" };
    const result = await client.rpc("save_client_branding", { p_tenant: scope.tenant, p_expected_version: scope.version, p_details: details.data, p_request: scope.request });
    if (result.error) return code(result.error);
    if (result.data?.tenant_id !== scope.tenant || result.data.version !== scope.version + 1) return { status: "unavailable" };
  } catch { return { status: "unavailable" }; }
  const path = `/fulfillment/clients/${scope.tenant}/branding`;
  revalidatePath(path);redirect(`${path}?record=${scope.request}`);
}
export async function uploadClientLogo(_: BrandEditResult, form: FormData): Promise<BrandEditResult> {
  const scope = parseIdentity(form), file = form.get("logo");
  if (!scope || form.getAll("logo").length !== 1 || !(file instanceof File) || !file.size || file.size > MAX_LOGO_BYTES || form.getAll("publishLogo").length !== 1 || form.get("publishLogo") !== "on") return { status: "invalid" };
  try {
    const client = await createSupabaseServerClient();
    const auth = await client.auth.getUser();
    if (auth.error || auth.data.user?.id !== scope.actor) return { status: "denied" };
    let image: Uint8Array;
    try { image = await normalizeClientLogo(new Uint8Array(await file.arrayBuffer()), file.type); }
    catch { return { status: "invalid" }; }
    const hash = await logoDigest(image);
    const reserved = await client.rpc("prepare_client_logo", { p_tenant: scope.tenant, p_expected_version: scope.version, p_sha256: hash, p_byte_size: image.byteLength, p_publish: true, p_request: scope.request });
    if (reserved.error) return code(reserved.error);
    const expectedPath = `${scope.tenant}/${scope.request}.png`;
    if (reserved.data?.tenant_id !== scope.tenant || reserved.data.request_id !== scope.request || reserved.data.object_path !== expectedPath || reserved.data.sha256 !== hash || reserved.data.byte_size !== image.byteLength) return { status: "unavailable" };
    await storePreparedClientLogo(expectedPath, image, hash);
    const committed = await client.rpc("commit_client_logo", { p_tenant: scope.tenant, p_request: scope.request });
    if (committed.error) return code(committed.error);
    if (committed.data?.tenant_id !== scope.tenant || committed.data.logo_id !== scope.request || committed.data.version !== scope.version + 1) return { status: "unavailable" };
  } catch { return { status: "unavailable" }; }
  const path = `/fulfillment/clients/${scope.tenant}/branding`;
  revalidatePath(path);redirect(`${path}?record=${scope.request}`);
}
