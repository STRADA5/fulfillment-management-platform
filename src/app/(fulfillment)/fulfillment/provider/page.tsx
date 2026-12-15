import Link from "next/link";
import type { ReactNode, InputHTMLAttributes } from "react";
import { z } from "zod";
import { OperationsShell } from "@/components/fulfillment-operations/shell";
import { listFulfillmentWorkspaces } from "@/lib/fulfillment-operations/data";
import { listFulfillmentAccessContexts, getFulfillmentAccessSession } from "@/lib/fulfillment-access/data";
import { canSwitchFulfillmentWorkspaces } from "@/lib/fulfillment-access/client-capabilities";
import { configureProviderProfileAction, openProviderSupportCaseAction, requestProviderExportAction, reviewProviderReadinessAction, setProviderEntitlementAction } from "./actions";

function Input({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return <label className="grid gap-2 text-sm font-medium">{label}<input {...props} className="min-h-11 w-full min-w-0 rounded-md border px-3 font-normal" /></label>;
}

function Button({ children }: { children: ReactNode }) {
  return <button type="submit" className="min-h-11 justify-self-start rounded-md bg-slate-950 px-5 text-sm font-semibold text-white">{children}</button>;
}

function SettingSection({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <details className="group rounded-xl border border-slate-200 bg-white">
      <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 rounded-xl p-5 [&::-webkit-details-marker]:hidden">
        <span><span className="block font-semibold">{title}</span><span className="mt-1 block text-sm font-normal text-slate-600">{description}</span></span>
        <span aria-hidden="true" className="shrink-0 text-xl text-slate-500 transition-transform group-open:rotate-45">+</span>
      </summary>
      <div className="border-t border-slate-200 p-5">{children}</div>
    </details>
  );
}

type ProviderData = {
  profile?: { display_name?: string; support_email?: string; logo_url?: string; accent_color?: string; version?: number };
  onboarding?: { stage?: string; verification_status?: string; operation_status?: string; version?: number };
  software_entitlement?: { status?: string; version?: number };
};

const notices: Record<string, string> = {
  profile: "Business profile draft saved.",
  support: "Support case opened.",
  export: "Export request queued. This is not a completed download.",
  readiness: "Readiness review recorded.",
  entitlement: "Software access updated.",
};
const errors: Record<string, string> = {
  invalid: "Check the form fields and try again.",
  changed: "This record changed since you opened it. Review the refreshed values and try again.",
  rejected: "This change could not be saved. Check your access and the current account status.",
};

export default async function ProviderCenter({ searchParams }: {
  searchParams: Promise<{ provider?: string; client?: string; updated?: string; error?: string }>;
}) {
  const q = await searchParams;
  const [contexts, { client, user }, workspaces] = await Promise.all([
    listFulfillmentAccessContexts(), getFulfillmentAccessSession(), listFulfillmentWorkspaces(),
  ]);
  const id = z.uuid().safeParse(q.provider).success ? q.provider : contexts.providers[0]?.id;
  const provider = contexts.providers.find((item) => item.id === id);
  const workspace = workspaces.find((item) => item.id === q.client) ?? null;
  let data: ProviderData | null = null;
  let readFailed = false;
  if (provider) {
    const result = await client.rpc("read_fulfillment_provider_readiness", { p_provider: provider.id });
    readFailed = Boolean(result.error || !result.data);
    if (!readFailed) data = result.data as ProviderData;
  }
  const hidden = provider ? <><input type="hidden" name="providerId" value={provider.id} />{workspace ? <input type="hidden" name="clientId" value={workspace.id} /> : null}</> : null;

  return (
    <OperationsShell canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} email={user.email ?? ""} platformAdmin={contexts.platform_admin} workspace={workspace} workspaces={workspaces}>
      <div className="mx-auto max-w-3xl">{provider?.role==='provider_manager'?<Link className="inline-flex min-h-11 items-center rounded-lg border border-slate-600 px-4 text-cyan-200" href={`/fulfillment/access/history?client=${provider.tenant_id}`}>Staff sign-in history</Link>:null}
        <Link href={workspace ? `/fulfillment/${workspace.id}/settings` : "/fulfillment"} className="text-sm text-slate-600">{workspace ? `← ${workspace.name} settings` : "← Back to dashboard"}</Link>
        <h1 className="mt-4 text-3xl font-semibold">Fulfillment company settings</h1>
        <p className="mt-2 text-sm text-slate-600">{provider?.name ?? "Choose a fulfillment company"} · Company profile, support, and account administration.</p>

        {q.updated && notices[q.updated] ? <p role="status" className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm">{notices[q.updated]}</p> : null}
        {q.error ? <p role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm">{errors[q.error] ?? errors.rejected}</p> : null}

        {contexts.providers.length > 1 ? (
          <nav aria-label="Business settings account" className="mt-6 flex flex-wrap gap-2">
            {contexts.providers.map((item) => <Link key={item.id} href={`/fulfillment/provider?provider=${item.id}${workspace ? `&client=${workspace.id}` : ""}`} aria-current={item.id === provider?.id ? "page" : undefined} className={`rounded-lg border px-4 py-3 text-sm ${item.id === provider?.id ? "bg-white font-semibold" : ""}`}>{item.name}</Link>)}
          </nav>
        ) : null}

        {!provider ? (
          <div className="mt-6 rounded-xl border bg-white p-6"><h2 className="font-semibold">Business settings are not available for this account</h2><p className="mt-2 text-sm text-slate-600">Ask a provider owner to review your fulfillment access.</p><Link href="/fulfillment/access" className="mt-4 inline-block text-sm text-blue-600">Review team & clients</Link></div>
        ) : readFailed ? (
          <div role="alert" className="mt-6 rounded-xl border bg-white p-6"><h2 className="font-semibold">Settings could not be loaded</h2><p className="mt-2 text-sm text-slate-600">Refresh this page before making changes. Your saved settings have not been changed.</p></div>
        ) : (
          <div className="mt-6 space-y-4">
            <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6" aria-labelledby="business-details-heading">
              <h2 id="business-details-heading" className="text-lg font-semibold">Business details</h2>
              <p className="mt-1 text-sm text-slate-600">Update the name and support contact shown for your business.</p>
              <form action={configureProviderProfileAction} className="mt-5 grid gap-5">
                {hidden}
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input name="displayName" label="Business name" required maxLength={120} defaultValue={data?.profile?.display_name ?? provider.name} />
                  <Input name="supportEmail" label="Support email (optional)" type="email" placeholder="support@yourbusiness.com" defaultValue={data?.profile?.support_email ?? ""} />
                </div>
                <details>
                  <summary className="cursor-pointer rounded-md py-2 text-sm text-slate-600">Logo and brand color (optional)</summary>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2">
                    <Input name="logoUrl" label="Logo URL" type="url" placeholder="https://" defaultValue={data?.profile?.logo_url ?? ""} />
                    <Input name="accentColor" label="Brand color" placeholder="#112233" pattern="#[0-9A-Fa-f]{6}" defaultValue={data?.profile?.accent_color ?? ""} />
                  </div>
                </details>
                {data?.profile?.version ? <input type="hidden" name="expectedVersion" value={data.profile.version} /> : null}
                <Button>Save business details</Button>
                <p className="text-xs text-slate-600">Saves a draft for review; does not approve the profile.</p>
              </form>
            </section>

            <Link href={`/fulfillment/access?provider=${provider.id}`} className="flex min-h-16 items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
              <span><span className="block font-semibold">Team & clients</span><span className="mt-1 block text-sm text-slate-600">Manage staff access and client connections.</span></span><span aria-hidden="true">→</span>
            </Link>

            <SettingSection title="Get help" description="Record a support request for your administrator. Automated email delivery is not configured.">
              <form action={openProviderSupportCaseAction} className="grid gap-4">
                {hidden}
                <label className="grid gap-2 text-sm font-medium">Topic<select name="category" className="min-h-11 rounded-md border px-3"><option value="access">Account access</option><option value="inventory">Inventory</option><option value="orders">Orders</option><option value="payments">Payments</option><option value="devices">Devices</option><option value="export">Data export</option><option value="other">Other</option></select></label>
                <Input name="subject" label="Subject" required maxLength={160} />
                <label className="grid gap-2 text-sm font-medium">How can we help?<textarea name="description" required maxLength={4000} className="min-h-28 rounded-md border p-3" /></label>
                <Button>Send support request</Button>
              </form>
            </SettingSection>

            <SettingSection title="Export data" description="Request a copy of this business’s records.">
              <p className="mb-4 text-sm text-slate-600">Requests are recorded for an authorized administrator. Automatic export processing and download delivery require separate setup; this form does not export data.</p>
              <form action={requestProviderExportAction} className="grid gap-4">
                {hidden}
                <label className="grid gap-2 text-sm font-medium">Records to include<select name="scope" className="min-h-11 rounded-md border px-3"><option value="complete_portable">All records</option><option value="provider_configuration">Business settings</option><option value="clients">Clients</option><option value="operations">Operations</option></select></label>
                <label className="grid gap-2 text-sm font-medium">File format<select name="format" className="min-h-11 rounded-md border px-3"><option value="jsonl">JSON Lines</option><option value="csv_bundle">CSV files</option></select></label>
                <Button>Request export</Button>
              </form>
            </SettingSection>

            {contexts.platform_admin ? (
              <SettingSection title="Platform administration" description="Readiness review and software access. Not needed for daily order work.">
                <h3 className="font-semibold">Readiness review</h3>
                <form action={reviewProviderReadinessAction} className="mt-4 grid gap-4">
                  {hidden}
                  <label className="grid gap-2 text-sm font-medium">Setup stage<select name="stage" className="min-h-11 rounded-md border px-3" defaultValue={data?.onboarding?.stage ?? "profile"}><option value="profile">Business profile</option><option value="identity_review">Identity review</option><option value="operations_review">Operations review</option><option value="pilot_ready">Pilot ready</option><option value="offboarded">Offboarded</option></select></label>
                  <label className="grid gap-2 text-sm font-medium">Identity check<select name="verification" className="min-h-11 rounded-md border px-3" defaultValue={data?.onboarding?.verification_status ?? "not_started"}><option value="not_started">Not started</option><option value="pending">Pending</option><option value="verified">Verified</option><option value="rejected">Rejected</option></select></label>
                  <label className="grid gap-2 text-sm font-medium">Operations check<select name="operations" className="min-h-11 rounded-md border px-3" defaultValue={data?.onboarding?.operation_status ?? "not_started"}><option value="not_started">Not started</option><option value="pending">Pending</option><option value="passed">Passed</option><option value="failed">Failed</option></select></label>
                  <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="profileApproved" /> Approve current business profile</label>
                  {data?.onboarding?.version ? <input type="hidden" name="expectedVersion" value={data.onboarding.version} /> : null}
                  <Button>Save review</Button>
                </form>
                <form action={setProviderEntitlementAction} className="mt-6 grid gap-4 border-t border-slate-200 pt-6">
                  {hidden}
                  <label className="grid gap-2 text-sm font-medium">Software access<select name="status" className="min-h-11 rounded-md border px-3" defaultValue={data?.software_entitlement?.status ?? "inactive"}><option value="inactive">Inactive</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="ended">Ended</option></select></label>
                  {data?.software_entitlement?.version ? <input type="hidden" name="expectedVersion" value={data.software_entitlement.version} /> : null}
                  <Button>Update software access</Button>
                  <p className="text-xs text-slate-600">Manual pilot access only. Automatic billing is disabled.</p>
                </form>
              </SettingSection>
            ) : null}
          </div>
        )}
      </div>
    </OperationsShell>
  );
}
