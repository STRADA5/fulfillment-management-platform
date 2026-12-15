import { z } from "zod";
import { clientOwnerAcceptancePath } from "@/lib/fulfillment-access/client-onboarding";
import { readClientInvitationView } from "@/lib/fulfillment-access/client-invitation-view";
import { ClientInvitationState } from "@/components/fulfillment-access/client-invitation-state";
import { PLATFORM_NAME } from "@/lib/platform-brand";
import { RegisterInvitedClient } from "./register-form";
export const dynamic = "force-dynamic";
export default async function JoinClientPage({ searchParams }: { searchParams: Promise<{ invitation?: string }> }) {
  const parsed = z.uuid().safeParse((await searchParams).invitation);
  const view = parsed.success ? await readClientInvitationView(parsed.data) : { state: "invalid" as const };
  const signIn = `/login?next=${encodeURIComponent(parsed.success ? clientOwnerAcceptancePath(parsed.data) : "/fulfillment")}`;
  return <main className="min-h-screen bg-[#031221] px-6 py-12 text-slate-100"><div className="mx-auto max-w-lg"><h1 className="text-3xl font-semibold">Join your {PLATFORM_NAME} workspace</h1>
    {!parsed.success ? <p role="alert" className="mt-6">Use the complete client invitation link supplied by your fulfillment provider.</p> : view.state === "signed-out" ? <><p className="mt-4 text-slate-300">Use the owner email that received this invitation. Email confirmation comes before joining the workspace.</p><RegisterInvitedClient invitation={parsed.data} signIn={signIn} /></> : <ClientInvitationState view={view} invitationId={parsed.data} />}
  </div></main>;
}
