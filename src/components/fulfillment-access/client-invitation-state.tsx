import Link from "next/link";
import type { ClientInvitationView } from "@/lib/fulfillment-access/client-invitation-view";
import { AcceptClientForm } from "@/app/(fulfillment)/fulfillment/clients/accept/accept-form";
import { InvitationSwitchAccount } from "./invitation-switch-account";
import { ConfirmationRequired } from "./confirmation-required";

export function ClientInvitationState({ view, invitationId }: { view: ClientInvitationView; invitationId: string }) {
  if (view.state === "auth-unavailable") return <><p role="alert" className="mt-5">We could not check your sign-in right now. Try loading this invitation again; do not create another account.</p><Link prefetch={false} href={`/join/client?${new URLSearchParams({ invitation: invitationId })}`} className="mt-5 inline-flex min-h-12 items-center text-cyan-200 underline">Try again</Link></>;
  if (view.state === "invalid" || view.state === "signed-out") return <p role="alert" className="mt-6">Open your original invitation and sign in with the invited email.</p>;
  if (view.state === "confirmation-required") return <><p className="mt-4">Signed in as {view.email}. Email confirmation is still required.</p><ConfirmationRequired invitation={invitationId} kind="client" /></>;
  const identity = <p className="mt-4 text-sm text-slate-300">Signed in as <strong>{view.email}</strong>. Your email is confirmed.</p>;
  if (view.state === "different-account") return <>{identity}<p role="alert" className="mt-5">This invitation cannot be opened with this sign-in. Use the email that received the invitation, or ask the provider to check its status.</p><InvitationSwitchAccount invitation={invitationId} /></>;
  if (view.state === "load-failed") return <>{identity}<p role="alert" className="mt-5">Your sign-in is active, but the invitation could not be loaded. This does not mean your account is missing.</p><Link prefetch={false} href={`/join/client?${new URLSearchParams({ invitation: invitationId })}`} className="mt-5 inline-flex min-h-12 items-center text-cyan-200 underline">Try loading the invitation again</Link></>;
  if (!("invitation" in view)) return null;
  const invitation = view.invitation;
  return <>{identity}<h2 className="mt-6 text-xl font-semibold">{invitation.company_name}</h2><p className="mt-3">Fulfillment provider: {invitation.provider_name}</p>
    {view.state === "active" ? <section role="status" className="mt-5"><p>Your workspace access is active.</p><Link prefetch={false} href={`/fulfillment/${invitation.client_tenant_id}`} className="mt-5 inline-flex min-h-12 items-center rounded bg-cyan-300 px-5 font-semibold text-slate-950">Go to workspace</Link></section> : view.state === "pending" ? <><p className="mt-4">Your account is ready. Accept this invitation to finish joining this workspace.</p><AcceptClientForm invitation={invitation.id} version={invitation.version} request={crypto.randomUUID()} /></> : <p role="alert" className="mt-5">This invitation {view.state === "cancelled" ? "was cancelled" : "has expired"}. Your account is still signed in. Ask the provider for help.</p>}
  </>;
}
