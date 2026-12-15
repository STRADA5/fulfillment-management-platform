import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { readAuthSession } from "@/lib/auth/session";
import { readClientInvitationView } from "@/lib/fulfillment-access/client-invitation-view";
import { clientOwnerAcceptancePath } from "@/lib/fulfillment-access/client-onboarding";
import { InvitationConfirmationForm } from "@/components/fulfillment-access/invitation-confirmation-form";
export const dynamic = "force-dynamic";
export default async function ConfirmInvitationEmail({ searchParams }: { searchParams: Promise<{ invitation?: string; kind?: string }> }) {
  const input = z.object({ invitation: z.uuid(), kind: z.enum(["client", "staff"]) }).safeParse(await searchParams);
  if (!input.success) return <main className="mx-auto max-w-lg px-6 py-12"><h1 className="text-3xl font-semibold">Confirm your email</h1><p role="alert" className="mt-5">Open the complete original invitation link.</p></main>;
  const { invitation, kind } = input.data;
  if (kind === "client") {
    const view = await readClientInvitationView(invitation);
    if (view.state !== "signed-out" && view.state !== "confirmation-required") redirect(`/join/client?${new URLSearchParams({ invitation })}`);
  } else {
    const { user } = await readAuthSession();
    if (user?.email_confirmed_at) redirect("/fulfillment/invitations");
  }
  const next = kind === "client" ? clientOwnerAcceptancePath(invitation) : "/fulfillment/invitations";
  return <main className="min-h-screen bg-[#031221] px-6 py-12 text-slate-100"><div className="mx-auto max-w-lg"><h1 className="text-3xl font-semibold">Confirm your email</h1>
    <p className="mt-5">Open the confirmation message in the inbox you used to register, then tap its verification link. Check spam if needed. This page cannot confirm your email without that link.</p>
    <p className="mt-4 text-slate-300">Use the newest link in the same browser where you created your account. After confirmation, continue to your workspace invitation.</p>
    <InvitationConfirmationForm invitation={invitation} kind={kind} />
    <Link prefetch={false} className="mt-6 inline-flex min-h-12 items-center text-cyan-200 underline" href={`/login?next=${encodeURIComponent(next)}`}>Continue after confirming my email</Link>
  </div></main>;
}
