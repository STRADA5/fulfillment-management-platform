import { canSwitchFulfillmentWorkspaces } from "@/lib/fulfillment-access/client-capabilities";
import { panamaInspectionScope } from "@/lib/fulfillment-access/panama-inspection";
import { panamaReceivingScope } from "@/lib/fulfillment-access/panama-receiving";
import { OperationsShell } from "@/components/fulfillment-operations/shell";
import { getFulfillmentSession, listFulfillmentWorkspaces } from "@/lib/fulfillment-operations/data";
import Link from "next/link";
import { z } from "zod";
import { ArrowLeft, ShieldCheck, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { toDisplayLabel } from "@/lib/utils";
import {StaffInvitationEmailLink} from '@/components/fulfillment-access/staff-invitation-email-link';
import {StaffInvitationSend} from '@/components/fulfillment-access/staff-invitation-send';
import {ClientRelationshipControl} from '@/components/fulfillment-access/client-relationship-control';
import {canConnectStaffMail,canControlStradaRelationship,StaffMailSummary,type MailSummary} from '@/lib/fulfillment-access/staff-mail-contracts';
import {
  getFulfillmentAccessSession,
  listFulfillmentAccessContexts,
  readFulfillmentAccessManagement,
} from "@/lib/fulfillment-access/data";
import {
  inviteFulfillmentStaffAction,
  requestFulfillmentRelationshipAction,
  revokeFulfillmentInvitationAction,
  revokeFulfillmentRelationshipAction,
  setFulfillmentMemberStatusAction,
  transferFulfillmentOwnershipAction,
} from "./actions";

const messages: Record<string, string> = {
  "relationship-requested": "The relationship request is waiting for the client's direct owner.",
  "relationship-revoked": "The relationship was revoked and access changed immediately.",
  "staff-invitation-created": "Invitation saved. Share the staff sign-in link with the invitee.",
  "staff-invitation-queued": "Invitation saved. Share the staff sign-in link with the invitee.",
  "staff-invitation-manual": "Invitation saved. Automatic email is unavailable. Share the staff sign-in link with the invitee.",
  "staff-invitation-sent": "Invitation saved and emailed to the invitee.",
  "staff-invitation-failed": "Invitation saved. The email could not be sent. Share the staff sign-in link with the invitee.",
  "staff-invitation-unconfirmed": "Invitation saved. Email delivery could not be confirmed. Check with the invitee before sharing the link.",
  "staff-invitation-setup_required": "Invitation saved. Connect the invitation email sender before sending.",
  "staff-invitation-sending": "Invitation saved. Check its email status below; do not start another send while delivery is pending.",
  "staff-invitation-rate_limited": "Invitation saved. Please wait before trying to send again.",
  "staff-invitation-denied": "Invitation saved. Sending requires current staff-management access.",
  "staff-invitation-changed": "Invitation saved. Refresh to review its current status.",
  "staff-invitation-revoked": "The invitation was revoked.",
  "staff-invitation-accepted": "The invitation was accepted.",
  "staff-status-updated": "The staff member's fulfillment access was updated.",
  "ownership-transferred": "Fulfillment ownership was transferred atomically.",
};
const errors: Record<string, string> = {
  "relationship-invalid": "Enter an exact client workspace ID and choose at least one service.",
  "relationship-exists": "An open relationship with that client already exists.",
  "relationship-changed": "The relationship changed. Review the current state and retry.",
  "relationship-save-failed": "The relationship could not be changed.",
  "staff-invitation-invalid": "Enter a valid email and role.",
  "staff-invitation-exists": "That person already has a pending invitation for this workspace.",
  "staff-invitation-changed": "The invitation changed. Refresh and retry.",
  "staff-invitation-save-failed": "The invitation could not be changed.",
  "staff-status-invalid": "Choose a valid staff status.",
  "staff-status-changed": "The staff record changed. Refresh and retry.",
  "staff-status-save-failed": "The staff record could not be changed.",
  "ownership-transfer-invalid": "Choose an active non-owner staff member.",
  "ownership-transfer-failed": "Ownership could not be transferred.",
};

function formatRole(value: string) {
  return toDisplayLabel(value);
}

export default async function FulfillmentAccessPage({
  searchParams,
}: {
  searchParams: Promise<{ provider?: string; client?: string; updated?: string; error?: string }>;
}) {
  const query = await searchParams;
  const [shellSession, workspaces] = await Promise.all([getFulfillmentSession(), listFulfillmentWorkspaces()]);
  const workspace = workspaces.find((item) => item.id === query.client) ?? null;
  const [{ user,client:accessClient }, contexts] = await Promise.all([
    getFulfillmentAccessSession(),
    listFulfillmentAccessContexts(),
  ]);
  const providerId = z.uuid().safeParse(query.provider).success ? query.provider : undefined;
  const clientTenantId = z.uuid().safeParse(query.client).success ? query.client : undefined;
  const selected = providerId || clientTenantId
    ? await readFulfillmentAccessManagement({ providerId, clientTenantId })
    : null;
  const providers = contexts.providers.filter((item) =>
    contexts.platform_admin || item.capabilities.includes("provider.staff.manage"),
  );
  const clientMap = new Map(
    contexts.clients
      .filter((item) => contexts.platform_admin || item.capabilities.includes("client.staff.manage"))
      .map((item) => [item.client_tenant_id, item]),
  );
  const clients = [...clientMap.values()];
  const returnTo = providerId
    ? `/fulfillment/access?provider=${providerId}`
    : clientTenantId
      ? `/fulfillment/access?client=${clientTenantId}`
      : "/fulfillment/access";
  const ownMembership = selected?.scope_kind === "client"
    ? selected.members.find((member) => member.user_id === user.id && member.role === "client_owner" && member.status === "active")
    : null;
  const mailAdmin=canConnectStaffMail(contexts);
  const relationshipAdmin=canControlStradaRelationship(contexts,selected);
  const deliveryEntries=await Promise.all((selected?.invitations??[]).filter(i=>i.status==='pending').map(async (i):Promise<readonly[string,MailSummary]>=>{
    try{const r=await accessClient.rpc('read_staff_invitation_delivery',{p_invitation:i.id});const p=StaffMailSummary.safeParse(r.data);return[i.id,!r.error&&p.success?p.data:{state:'unconfirmed'}] as const;}catch{return[i.id,{state:'unconfirmed'}] as const;}
  }));
  const deliveries=new Map<string,MailSummary>(deliveryEntries);

  return (
    <OperationsShell canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} email={shellSession.user.email ?? ""} platformAdmin={contexts.platform_admin} workspace={workspace} workspaces={workspaces}><div className="mx-auto max-w-7xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link href={workspace ? `/fulfillment/${workspace.id}/settings` : "/fulfillment"} className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-950">
            <ArrowLeft className="h-4 w-4" aria-hidden /> Fulfillment
          </Link>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">Access and teams</h1>
          <p className="mt-2 text-sm text-slate-600">{workspace ? `Staff and access for ${workspace.name}.` : "Manage fulfillment teams and client connections."}</p>
        </div>
        <Link href="/fulfillment/invitations" className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50">
          My invitations
        </Link>
      </div>

      {query.updated && messages[query.updated] ? <p role="status" className="mt-6 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">{messages[query.updated]}</p> : null}
      {query.error && errors[query.error] ? <p role="alert" className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">{errors[query.error]}</p> : null}
      {panamaInspectionScope(user.id, contexts) ? <Link href="/fulfillment/access/panama-city-inspection" className="mt-6 inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 text-sm font-semibold">Review Panama City inspection grant</Link> : null}
      {!user.is_anonymous && panamaReceivingScope(user.id, contexts) ? <Link href="/fulfillment/access/panama-city-receiving" className="mt-6 inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 text-sm font-semibold">Review Panama City receiving access</Link> : null}

      <details className="mt-8"><summary className="cursor-pointer text-sm font-medium">Other teams and company accounts</summary><section aria-labelledby="workspace-heading" className="mt-4">
        <h2 id="workspace-heading" className="text-lg font-semibold text-slate-950">Authorized management scopes</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {contexts.platform_admin ? (
            <Link href="/fulfillment/platform" className="rounded-xl border border-slate-200 bg-white p-5 hover:border-slate-400">
              <ShieldCheck className="h-5 w-5" aria-hidden />
              <p className="mt-3 font-semibold">Provider accounts</p>
              <p className="mt-1 text-sm text-slate-600">Global provider and relationship administration</p>
            </Link>
          ) : null}
          {providers.map((provider) => (
            <Link key={provider.id} href={`/fulfillment/access?provider=${provider.id}`} className={`rounded-xl border bg-white p-5 hover:border-slate-400 ${provider.id === providerId ? "border-slate-950" : "border-slate-200"}`}>
              <Users className="h-5 w-5" aria-hidden />
              <p className="mt-3 font-semibold">{provider.name}</p>
              <p className="mt-1 text-sm text-slate-600">Provider team and client relationships</p>
            </Link>
          ))}
          {clients.map((client) => (
            <Link key={client.client_tenant_id} href={`/fulfillment/access?client=${client.client_tenant_id}`} className={`rounded-xl border bg-white p-5 hover:border-slate-400 ${client.client_tenant_id === clientTenantId ? "border-slate-950" : "border-slate-200"}`}>
              <Users className="h-5 w-5" aria-hidden />
              <p className="mt-3 font-semibold">{client.name}</p>
              <p className="mt-1 text-sm text-slate-600">Client staff and fulfillment entitlement</p>
            </Link>
          ))}
        </div>
        {!contexts.platform_admin && !providers.length && !clients.length ? (
          <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">You do not currently have a provider or client management role.</p>
        ) : null}
      </section></details>

      {providers.length > 0 ? <Link href="/fulfillment/clients" className="mt-6 inline-flex min-h-11 items-center rounded-lg bg-cyan-300 px-4 font-semibold text-slate-950">Add client workspace</Link> : null}

      {selected ? (
        <div className="mt-8 grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="grid min-w-0 gap-6">
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-semibold">{selected.scope_name}</h2>
                    <p className="mt-1 text-sm text-muted-foreground">{selected.scope_kind === "provider" ? "Provider staff" : "Client fulfillment staff"}</p>
                  </div>
                  {selected.entitlement ? <Badge variant={selected.entitlement.status === "active" ? "success" : "outline"}>{toDisplayLabel(selected.entitlement.plan_key)}: {selected.members.filter((member) => member.status === "active").length}/25 Active</Badge> : null}
                </div>
              </CardHeader>
              <CardContent>
                <div className="divide-y divide-border rounded-lg border border-border">
                  {selected.members.map((member) => (
                    <div key={member.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{member.email}</p>
                        {member.user_code ? <p className="mt-1 font-mono text-xs text-slate-500">{member.user_code}</p> : null}
                        <p className="mt-1 text-xs text-muted-foreground">{formatRole(member.role)} · {toDisplayLabel(member.status)}</p>
                      </div>
                      <form action={setFulfillmentMemberStatusAction}>
                        <input type="hidden" name="returnTo" value={returnTo} />
                        <input type="hidden" name="membershipId" value={member.id} />
                        <input type="hidden" name="scopeKind" value={selected.scope_kind} />
                        <input type="hidden" name="expectedVersion" value={member.version} />
                        <input type="hidden" name="status" value={member.status === "active" ? "disabled" : "active"} />
                        <button type="submit" className="min-h-11 rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-muted">{member.status === "active" ? "Disable" : "Reactivate"}</button>
                      </form>
                    </div>
                  ))}
                  {!selected.members.length ? <p className="p-4 text-sm text-muted-foreground">No staff have accepted access.</p> : null}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><h2 className="text-lg font-semibold">Relationships</h2></CardHeader>
              <CardContent>
                <div className="grid gap-3">
                  {selected.relationships.map((relationship) => (
                    <div key={relationship.id} className="rounded-lg border border-border p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="font-medium">{relationship.workspace_name}</p>
                          <p className="mt-1 text-xs text-muted-foreground">{relationship.services.map((item) => `${toDisplayLabel(item.service_key)}: ${toDisplayLabel(item.status)}`).join(" · ")} · Provider {toDisplayLabel(relationship.provider_status)}</p>
                        </div>
                        <Badge variant={relationship.status === "active" ? "success" : relationship.status === "revoked" ? "danger" : "warning"}>{formatRole(relationship.status)}</Badge>
                      </div>
                      {relationshipAdmin?<ClientRelationshipControl relationship={relationship.id}/>:null}
                      {relationship.status === "active"&&relationshipAdmin ? (
                        <form action={revokeFulfillmentRelationshipAction} className="mt-3">
                          <input type="hidden" name="returnTo" value={returnTo} />
                          <input type="hidden" name="relationshipId" value={relationship.id} />
                          <input type="hidden" name="expectedVersion" value={relationship.version} />
                          <button type="submit" className="min-h-11 rounded-md border border-red-200 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50">Revoke relationship</button>
                        </form>
                      ) : null}
                    </div>
                  ))}
                  {!selected.relationships.length ? <p className="text-sm text-muted-foreground">No relationships yet.</p> : null}
                </div>
              </CardContent>
            </Card>
          </div>

          <aside className="grid content-start gap-6">
            <Card>
              <CardHeader>
                <h2 className="text-lg font-semibold">Invite staff</h2>
                <p className="text-sm text-muted-foreground">Invitations expire after 30 days. The invitee can create their own sign-in account from the email link, confirm it, and then accept access.</p>
                {mailAdmin?<Link href="/fulfillment/access/email" className="text-sm font-medium underline">Invitation email settings</Link>:null}
              </CardHeader>
              <CardContent>
                <form action={inviteFulfillmentStaffAction} className="grid gap-4">
                  <input type="hidden" name="returnTo" value={returnTo} />
                  <input type="hidden" name="scopeKind" value={selected.scope_kind} />
                  <input type="hidden" name="scopeId" value={selected.scope_id} />
                  <label className="grid gap-1.5 text-sm font-medium">Email<input required name="email" type="email" className="min-h-11 rounded-md border border-input bg-background px-3" /></label>
                  <label className="grid gap-1.5 text-sm font-medium">Role<select required name="role" className="min-h-11 rounded-md border border-input bg-background px-3">
                    {(selected.scope_kind === "provider"
                      ? ["provider_manager", "warehouse_staff", "viewer"]
                      : ["client_owner", "client_manager", "salesperson", "pos_employee", "viewer"]
                    ).map((role) => <option key={role} value={role}>{formatRole(role)}</option>)}
                  </select></label>
                  <button type="submit" className="min-h-11 rounded-md bg-slate-950 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800">Send invitation</button>
                </form>
              </CardContent>
            </Card>

            {selected.scope_kind === "provider" ? (
              <Card>
                <CardHeader><h2 className="text-lg font-semibold">Request client relationship</h2><p className="text-sm text-muted-foreground">Use the exact existing workspace ID. No unrelated tenant directory is exposed.</p></CardHeader>
                <CardContent>
                  <form action={requestFulfillmentRelationshipAction} className="grid gap-4">
                    <input type="hidden" name="returnTo" value={returnTo} />
                    <input type="hidden" name="providerId" value={selected.scope_id} />
                    <label className="grid gap-1.5 text-sm font-medium">Client workspace ID<input required name="clientTenantId" className="min-h-11 rounded-md border border-input bg-background px-3 font-mono text-xs" /></label>
                    <fieldset className="grid gap-2"><legend className="text-sm font-medium">Services</legend>
                      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="services" value="fulfillment" defaultChecked /> Fulfillment</label>
                      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="services" value="wholesale" /> Wholesale purchasing</label>
                    </fieldset>
                    <button type="submit" className="min-h-11 rounded-md bg-slate-950 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800">Request owner acceptance</button>
                  </form>
                </CardContent>
              </Card>
            ) : null}

            {selected.scope_kind === "client" && ownMembership ? (
              <Card>
                <CardHeader><h2 className="text-lg font-semibold">Transfer ownership</h2><p className="text-sm text-muted-foreground">The selected active staff member becomes owner; you remain a manager.</p></CardHeader>
                <CardContent>
                  <form action={transferFulfillmentOwnershipAction} className="grid gap-4">
                    <input type="hidden" name="returnTo" value={returnTo} />
                    <input type="hidden" name="clientTenantId" value={selected.scope_id} />
                    <input type="hidden" name="ownerVersion" value={ownMembership.version} />
                    <label className="grid gap-1.5 text-sm font-medium">New owner<select required name="targetMembership" className="min-h-11 rounded-md border border-input bg-background px-3">
                      <option value="">Choose active staff</option>
                      {selected.members.filter((member) => member.status === "active" && member.role !== "client_owner" && member.id !== ownMembership.id).map((member) => (
                        <option key={member.id} value={`${member.id}:${member.version}`}>{member.email} · {formatRole(member.role)}</option>
                      ))}
                    </select></label>
                    <p className="text-xs text-muted-foreground">The transfer will recheck both membership versions before changing either role.</p>
                    <button type="submit" className="min-h-11 rounded-md border border-border px-4 py-2 text-sm font-semibold hover:bg-muted">Transfer ownership</button>
                  </form>
                </CardContent>
              </Card>
            ) : null}

            <Card>
              <CardHeader><h2 className="text-lg font-semibold">Invitation history</h2></CardHeader>
              <CardContent>
                <div className="grid gap-3">
                  {selected.invitations.map((invitation) => (
                    <div key={invitation.id} className="rounded-lg border border-border p-3 text-sm">
                      <p id={`staff-invitation-${invitation.id}-email`} className="truncate font-medium">{invitation.email}</p>
                      <p className="mt-1 text-muted-foreground">{formatRole(invitation.role)} · {toDisplayLabel(invitation.status)}{invitation.status!=='pending'&&invitation.delivery_status?` · Email ${toDisplayLabel(invitation.delivery_status)}`:''}</p>
                      {invitation.status==='pending'?<><StaffInvitationSend key={`${user.id}:${invitation.id}:${invitation.version}`} actor={user.id} invitation={invitation.id} version={invitation.version} initial={deliveries.get(invitation.id)??{state:'unconfirmed'}} canConnect={mailAdmin}/><details className="mt-3"><summary className="min-h-11 cursor-pointer py-3 text-xs text-cyan-200">Send manually through Gmail instead</summary><StaffInvitationEmailLink invitation={invitation.id} email={invitation.email} company={selected.scope_name} deliveryStatus={invitation.delivery_status}/></details></>:null}
                      {invitation.status === "pending" ? <form action={revokeFulfillmentInvitationAction} className="mt-2">
                        <input type="hidden" name="returnTo" value={returnTo} /><input type="hidden" name="invitationId" value={invitation.id} /><input type="hidden" name="expectedVersion" value={invitation.version} />
                        <button type="submit" className="min-h-11 text-sm font-medium text-red-700 hover:underline">Revoke invitation</button>
                      </form> : null}
                    </div>
                  ))}
                  {!selected.invitations.length ? <p className="text-sm text-muted-foreground">No invitations yet.</p> : null}
                </div>
              </CardContent>
            </Card>
          </aside>
        </div>
      ) : null}
    </div></OperationsShell>
  );
}
