import { redirect } from "next/navigation";
import { z } from "zod";
import { clientOwnerAcceptancePath } from "@/lib/fulfillment-access/client-onboarding";
import { readClientInvitationView } from "@/lib/fulfillment-access/client-invitation-view";
import { ClientInvitationState } from "@/components/fulfillment-access/client-invitation-state";
export default async function AcceptClientWorkspacePage({ searchParams }: { searchParams: Promise<{ invitation?: string }> }) {
  const id = z.uuid().safeParse((await searchParams).invitation);
  const view = await readClientInvitationView(id.success ? id.data : undefined);
  if (view.state === "signed-out") redirect(`/login?next=${encodeURIComponent(id.success ? clientOwnerAcceptancePath(id.data) : "/fulfillment")}`);
  return <main className="mx-auto max-w-xl px-6 py-12"><h1 className="text-3xl font-semibold">Client workspace invitation</h1><ClientInvitationState view={view} invitationId={id.success ? id.data : ""} /></main>;
}
