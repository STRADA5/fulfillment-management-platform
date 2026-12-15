import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { toDisplayLabel } from "@/lib/utils";
import {
  listFulfillmentPendingInvitations,
  listFulfillmentPendingRelationships,
} from "@/lib/fulfillment-access/data";
import {
  acceptFulfillmentInvitationAction,
  acceptFulfillmentRelationshipAction,
} from "../access/actions";

const errors: Record<string, string> = {
  "staff-invitation-invalid": "That invitation is not valid.",
  "staff-invitation-changed": "That invitation changed or expired. Refresh to review the current state.",
  "staff-invitation-save-failed": "The invitation could not be accepted.",
  "relationship-changed": "That relationship request changed. Refresh to review the current state.",
  "relationship-save-failed": "The relationship request could not be accepted.",
};
const updates: Record<string, string> = {
  "relationship-accepted": "The provider relationship is active. Fulfillment access remains separate from Suite billing and seats.",
};

function label(value: string) {
  return toDisplayLabel(value);
}

export default async function FulfillmentInvitationsPage({ searchParams }: { searchParams: Promise<{ error?: string; updated?: string }> }) {
  const query = await searchParams;
  const [invitations, relationships] = await Promise.all([
    listFulfillmentPendingInvitations(),
    listFulfillmentPendingRelationships(),
  ]);
  return (
    <main className="mx-auto min-h-screen max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
      <Link href="/fulfillment" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-950"><ArrowLeft className="h-4 w-4" aria-hidden /> Fulfillment</Link>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">Invitations and relationship requests</h1>
      <p className="mt-2 text-sm text-slate-600">Only requests tied to your confirmed email or a business you directly own appear here.</p>
      {query.error && errors[query.error] ? <p role="alert" className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">{errors[query.error]}</p> : null}
      {query.updated && updates[query.updated] ? <p role="status" className="mt-6 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">{updates[query.updated]}</p> : null}
      <div className="mt-8 grid gap-6">
        <Card>
          <CardHeader><h2 className="text-lg font-semibold">Staff invitations</h2></CardHeader>
          <CardContent><div className="grid gap-3">
            {invitations.map((invitation) => <div key={invitation.id} className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-4">
              <div><p className="font-medium">{invitation.workspace_name}</p><p className="mt-1 text-sm text-muted-foreground">{label(invitation.role)} · Expires {new Date(invitation.expires_at).toLocaleDateString("en-US")}</p></div>
              <form action={acceptFulfillmentInvitationAction}><input type="hidden" name="invitationId" value={invitation.id} /><input type="hidden" name="expectedVersion" value={invitation.version} /><button type="submit" className="min-h-11 rounded-md bg-slate-950 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800">Accept access</button></form>
            </div>)}
            {!invitations.length ? <p className="text-sm text-muted-foreground">No pending staff invitations.</p> : null}
          </div></CardContent>
        </Card>
        <Card>
          <CardHeader><h2 className="text-lg font-semibold">Provider relationships</h2></CardHeader>
          <CardContent><div className="grid gap-3">
            {relationships.map((relationship) => <div key={relationship.id} className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-4">
              <div><p className="font-medium">{relationship.provider_name} → {relationship.client_name}</p><p className="mt-1 text-sm text-muted-foreground">{relationship.services.map(label).join(" and ")}</p></div>
              <form action={acceptFulfillmentRelationshipAction}><input type="hidden" name="returnTo" value="/fulfillment/invitations" /><input type="hidden" name="relationshipId" value={relationship.id} /><input type="hidden" name="expectedVersion" value={relationship.version} /><button type="submit" className="min-h-11 rounded-md bg-slate-950 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800">Accept relationship</button></form>
            </div>)}
            {!relationships.length ? <p className="text-sm text-muted-foreground">No pending provider relationships.</p> : null}
          </div></CardContent>
        </Card>
      </div>
    </main>
  );
}
