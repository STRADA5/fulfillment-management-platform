"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const messageSchema = z.object({
  actor: z.uuid(),
  tenant: z.uuid(),
  relationship: z.union([z.literal(""), z.uuid()]),
  request: z.uuid(),
  body: z.string().trim().min(1).max(2000),
});

export type MessagePostResult = { status: "idle" | "invalid" | "unavailable" } | { status: "sent"; nextRequest: string };

export async function postMessage(_: MessagePostResult, form: FormData): Promise<MessagePostResult> {
  const fields = ["actor", "tenant", "relationship", "request", "body"] as const;
  if (fields.some((field) => form.getAll(field).length !== 1)) return { status: "invalid" };
  const parsed = messageSchema.safeParse(Object.fromEntries(fields.map((field) => [field, form.get(field)])));
  if (!parsed.success) return { status: "invalid" };

  const { actor, tenant, relationship, request, body } = parsed.data;
  try {
    const client = await createSupabaseServerClient();
    const { data: user, error: authError } = await client.auth.getUser();
    if (authError || user.user?.id !== actor) return { status: "unavailable" };
    const { data, error } = await client.rpc("post_fulfillment_message", {
      p_tenant: tenant, p_relationship: relationship || null, p_request: request, p_body: body,
    });
    if (error || data !== request) return { status: "unavailable" };
  } catch {
    return { status: "unavailable" };
  }
  revalidatePath("/fulfillment/messages");
  return { status: "sent", nextRequest: crypto.randomUUID() };
}
