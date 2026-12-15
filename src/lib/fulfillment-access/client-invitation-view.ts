import "server-only";
import { z } from "zod";
import { readAuthSession } from "@/lib/auth/session";
import { ClientOwnerInvitation } from "./client-onboarding";

type Invitation = z.infer<typeof ClientOwnerInvitation>;
export type ClientInvitationView =
  | { state: "invalid" }
  | { state: "signed-out" }
  | { state: "auth-unavailable" }
  | { state: "confirmation-required" | "different-account" | "load-failed"; email: string }
  | { state: "pending" | "active" | "expired" | "cancelled"; email: string; invitation: Invitation };
export async function readClientInvitationView(value: unknown): Promise<ClientInvitationView> {
  const id = z.uuid().safeParse(value);
  if (!id.success) return { state: "invalid" };
  const { client, user, error } = await readAuthSession();
  if (!user) return { state: error?.name === "AuthRetryableFetchError" || (error?.status ?? 0) >= 500 ? "auth-unavailable" : "signed-out" };
  const email = user.email ?? "your current account";
  if (!user.email_confirmed_at) return { state: "confirmation-required", email };
  try {
    const result = await client.rpc("read_client_workspace_invitation", { p_invitation: id.data });
    if (result.error) return { state: result.error.code === "42501" ? "different-account" : "load-failed", email };
    const parsed = ClientOwnerInvitation.safeParse(result.data);
    if (!parsed.success || parsed.data.id !== id.data) return { state: "load-failed", email };
    const invitation = parsed.data;
    if (!Number.isFinite(Date.parse(invitation.expires_at))) return { state: "load-failed", email };
    const state = invitation.status === "pending" && Date.parse(invitation.expires_at) <= Date.now() ? "expired" : invitation.status;
    return { state, email, invitation };
  } catch { return { state: "load-failed", email }; }
}
