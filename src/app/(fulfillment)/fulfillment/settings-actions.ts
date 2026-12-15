"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getFulfillmentSession } from "@/lib/fulfillment-operations/data";

export async function updateFulfillmentWorkspaceProfile(form: FormData) {
  const tenantId = z.uuid().safeParse(form.get("tenantId"));
  if (!tenantId.success) redirect("/fulfillment");
  const target = `/fulfillment/${tenantId.data}/settings`;
  const parsed = z.object({
    name: z.string().trim().min(2).max(120),
    supportEmail: z.email().max(200),
    expectedUpdatedAt: z.iso.datetime({ offset: true }),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) redirect(`${target}?error=invalid`);
  const { client } = await getFulfillmentSession();
  const { error } = await client.rpc("update_fulfillment_workspace_profile", {
    p_tenant: tenantId.data,
    p_name: parsed.data.name,
    p_support_email: parsed.data.supportEmail,
    p_expected_updated_at: parsed.data.expectedUpdatedAt,
  });
  if (error) {
    const reason = error.code === "40001" ? "changed" : error.code === "42501" ? "denied" : "unavailable";
    redirect(`${target}?error=${reason}`);
  }
  revalidatePath("/fulfillment", "layout");
  revalidatePath("/dashboard", "layout");
  redirect(`${target}?updated=profile`);
}
