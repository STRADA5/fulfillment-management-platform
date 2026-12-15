import {AcceptedQuotes} from '@/components/fulfillment-quotes/accepted-quotes';
import Link from "next/link";
import { redirect } from "next/navigation";
import { PackageOpen, ArrowRight } from "lucide-react";
import { getFulfillmentSession, listFulfillmentWorkspaces } from "@/lib/fulfillment-operations/data";
import { OperationsShell } from "@/components/fulfillment-operations/shell";
import { listFulfillmentAccessContexts, listFulfillmentPendingInvitations, listFulfillmentPendingRelationships } from "@/lib/fulfillment-access/data";
import { canSwitchFulfillmentWorkspaces } from "@/lib/fulfillment-access/client-capabilities";
import { PLATFORM_NAME } from "@/lib/platform-brand";
import {WorkspaceText} from '@/components/localization/workspace-language';
import {readMyPausedWorkspaces} from '@/lib/fulfillment-access/paused-workspaces';

export default async function FulfillmentEntry() {
  const [workspaces, contexts, invitations, relationships, paused] = await Promise.all([
    listFulfillmentWorkspaces(),
    listFulfillmentAccessContexts(),
    listFulfillmentPendingInvitations(),
    listFulfillmentPendingRelationships(),
    readMyPausedWorkspaces(),
  ]);
  const hasOperationalProductAccess = contexts.providers.length > 0 || contexts.clients.length > 0;
  const hasProductAccess = contexts.platform_admin || hasOperationalProductAccess;
  const hasPending = invitations.length > 0 || relationships.length > 0;
  const canSwitchWorkspaces = canSwitchFulfillmentWorkspaces(contexts);
  if (workspaces.length === 1 && !canSwitchWorkspaces && !hasPending && paused.workspaces.length === 0) redirect(`/fulfillment/${workspaces[0].id}`);
  const { user } = await getFulfillmentSession();

  return (
    <OperationsShell canSwitchWorkspaces={canSwitchWorkspaces} email={user.email ?? ""} platformAdmin={contexts.platform_admin} workspace={null} workspaces={workspaces}>
      <div className="mx-auto max-w-5xl">
        <h1 className="text-3xl font-semibold tracking-tight">{PLATFORM_NAME}</h1>
        <p className="mt-2 text-sm text-slate-600">Orders, inventory, and shipments. Business setup stays in Settings.</p>
        {contexts.providers.filter(p=>p.status==='active'&&p.role==='provider_manager').map(provider=><section key={provider.id} className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-5 text-slate-100"><h2 className="font-semibold">{provider.name} · <WorkspaceText text="Administration"/></h2><div className="mt-4 flex flex-wrap gap-4 text-cyan-200"><Link href={`/fulfillment/clients?provider=${provider.id}`} className="min-h-11 py-3 underline"><WorkspaceText text="Clients & pricing"/></Link><Link href={`/fulfillment/prices?client=${provider.tenant_id}`} className="min-h-11 py-3 underline"><WorkspaceText text="Approved selling prices"/></Link><Link href={`/fulfillment/pricing?owner=${provider.tenant_id}`} className="min-h-11 py-3 underline"><WorkspaceText text="Cost worksheet"/></Link></div></section>)}

        {contexts.providers.filter(p=>p.status==='active'&&p.role==='provider_manager').map(p=><AcceptedQuotes key={p.id} tenant={p.tenant_id}/>)}
        {paused.workspaces.map(company=><section key={company.id} role="status" className="mt-6 rounded-xl border border-amber-600 bg-slate-900 p-5 text-slate-100"><h2 className="font-semibold">{company.name}: workspace access paused</h2><p className="mt-2 text-sm">Contact Strada Fulfillment about your membership. Your company ownership, orders and history are retained. Other workspaces on your sign-in are unaffected.</p></section>)}

        {hasPending ? (
          <Link href="/fulfillment/invitations" className="mt-6 flex items-center justify-between gap-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm">
            <span>{invitations.length + relationships.length} pending access request{invitations.length + relationships.length === 1 ? "" : "s"} to review</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>
        ) : null}

        <section id="workspaces" className="mt-8 scroll-mt-24" aria-labelledby="workspaces-heading">
          <h2 id="workspaces-heading" className="text-lg font-semibold">Order workspaces</h2>
          {workspaces.length ? (
            <>
              <p className="mt-1 text-sm text-slate-600">Choose a workspace to see its dashboard and work on orders.</p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {workspaces.map((workspace) => (
                  <Link key={workspace.id} href={`/fulfillment/${workspace.id}`} className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6">
                    <div><h3 className="font-semibold">{workspace.name}</h3><p className="mt-2 text-sm text-slate-600">Open dashboard</p></div>
                    <ArrowRight className="h-5 w-5 shrink-0 text-blue-600" aria-hidden="true" />
                  </Link>
                ))}
              </div>
            </>
          ) : (
            <div className="mt-4 rounded-xl border border-slate-200 bg-white px-6 py-10">
              <PackageOpen className="h-8 w-8 text-blue-600" aria-hidden="true" />
              <h3 className="mt-4 text-xl font-semibold">No order workspace assigned</h3>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-600">
                {hasProductAccess
                  ? "Your account can access fulfillment tools, but no order workspace is available yet. Review your team and client connections to get started."
                  : "Ask your business owner to assign fulfillment access. Your orders and shipments will appear in that workspace."}
              </p>
              {hasProductAccess ? <Link href="/fulfillment/access" className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-cyan-400 px-4 text-sm font-semibold text-slate-950">Review team & clients <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" /></Link> : null}
            </div>
          )}
        </section>

        <Link href="/fulfillment/billing" className="mt-6 inline-flex min-h-11 items-center text-sm font-semibold text-blue-600">Subscription and billing</Link>

        {hasOperationalProductAccess ? (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
            <div><h2 className="font-semibold">Warehouse inventory</h2><p className="mt-1 text-sm text-slate-600">Open your provider or client stock workspace.</p></div>
            <Link href="/fulfillment/inventory" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-blue-600">Open inventory <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
          </div>
        ) : null}
      </div>
    </OperationsShell>
  );
}
