import { FulfillmentAccessPricing } from "@/components/fulfillment-operations/access-pricing";
import { canSwitchFulfillmentWorkspaces, isClientWorkspaceView } from "@/lib/fulfillment-access/client-capabilities";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { OperationsShell } from "./shell";
import { getFulfillmentSession, listFulfillmentWorkspaces } from "@/lib/fulfillment-operations/data";
import { listFulfillmentAccessContexts } from "@/lib/fulfillment-access/data";
import { updateFulfillmentWorkspaceProfile } from "@/app/(fulfillment)/fulfillment/settings-actions";

const profileSchema = z.object({
  name: z.string(),
  support_email: z.string().nullable(),
  updated_at: z.string(),
  can_manage: z.boolean(),
});

const errors: Record<string, string> = {
  invalid: "Enter a business name and a valid support email.",
  changed: "These settings changed since you opened them. Review the refreshed details and try again.",
  denied: "Your account can view this workspace. A workspace manager can update its business details.",
  unavailable: "The settings could not be saved. Refresh the page and try again.",
};

export async function WorkspaceSettings({ tenantId, query }: {
  tenantId: string;
  query: { updated?: string; error?: string };
}) {
  const [{ client, user }, workspaces, contexts] = await Promise.all([
    getFulfillmentSession(), listFulfillmentWorkspaces(), listFulfillmentAccessContexts(),
  ]);
  const workspace = workspaces.find((item) => item.id === tenantId);
  if (!workspace) notFound();
  const { data, error } = await client.rpc("read_fulfillment_workspace_profile", { p_tenant: workspace.id });
  const parsed = profileSchema.safeParse(data);
  const profile = !error && parsed.success ? parsed.data : null;

  const clientView=isClientWorkspaceView(contexts,tenantId);
  return <OperationsShell clientView={clientView} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} email={user.email ?? ""} platformAdmin={contexts.platform_admin} workspace={workspace} workspaces={workspaces}>
    <div className="mx-auto max-w-3xl">
      <Link href={`/fulfillment/${workspace.id}`} className="text-sm text-slate-600">← Back to dashboard</Link>
      <h1 className="mt-4 text-3xl font-semibold">{clientView?"Company settings":"Settings"}</h1>
      <p className="mt-2 text-sm text-slate-600">Business details for {workspace.name}.</p>
      {query.updated === "profile" ? <p role="status" className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm">Business details saved for {workspace.name}.</p> : null}
      {query.error ? <p role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 p-4 text-sm">{errors[query.error] ?? errors.unavailable}</p> : null}
      {!profile ? <p role="alert" className="mt-6 rounded-xl border bg-white p-6">Settings could not be loaded. Refresh this page before making changes.</p> : <section aria-labelledby="business-details-heading" className="mt-6 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <h2 id="business-details-heading" className="text-lg font-semibold">Business details</h2>
        <p className="mt-1 text-sm text-slate-600">The business name and support email used for this workspace.</p>
        {profile.can_manage ? <form key={`${workspace.id}:${profile.updated_at}`} action={updateFulfillmentWorkspaceProfile} className="mt-5 grid gap-5">
          <input type="hidden" name="tenantId" value={workspace.id} />
          <input type="hidden" name="expectedUpdatedAt" value={profile.updated_at} />
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-2 text-sm font-medium">Business name<input name="name" required minLength={2} maxLength={120} defaultValue={profile.name} className="min-h-11 w-full min-w-0 rounded-md border px-3 font-normal" /></label>
            <label className="grid gap-2 text-sm font-medium">Support email<input name="supportEmail" type="email" required maxLength={200} defaultValue={profile.support_email ?? ""} className="min-h-11 w-full min-w-0 rounded-md border px-3 font-normal" /></label>
          </div>
          <button type="submit" className="min-h-11 justify-self-start rounded-md bg-slate-950 px-5 text-sm font-semibold text-white">Save business details</button>
        </form> : <><dl className="mt-5 grid gap-4 sm:grid-cols-2"><div><dt className="text-sm text-slate-600">Business name</dt><dd className="mt-1 font-medium">{profile.name}</dd></div><div><dt className="text-sm text-slate-600">Support email</dt><dd className="mt-1 break-words">{profile.support_email ?? "Not set"}</dd></div></dl><p className="mt-5 text-sm text-slate-600">A workspace manager can update these details.</p></>}
      </section>}
      {clientView?<details className="mt-6 rounded-xl border border-slate-700 p-4"><summary className="cursor-pointer font-medium">Account access and plan</summary><FulfillmentAccessPricing/></details>:<FulfillmentAccessPricing/>}
      {profile?.can_manage ? <div className="mt-6 flex flex-wrap gap-3"><Link href={`/fulfillment/access/history?client=${workspace.id}`} className="inline-flex min-h-11 items-center rounded-md border px-5 text-sm font-semibold">Staff sign-in history</Link><Link href={`/fulfillment/clients/${workspace.id}/branding`} className="inline-flex min-h-11 items-center rounded-md border px-5 text-sm font-semibold">Company logo & branding</Link><Link href={`/fulfillment/tax?client=${workspace.id}`} className="inline-flex min-h-11 items-center rounded-md border px-5 text-sm font-semibold">Tax settings</Link></div> : null}
      <Link href={`/fulfillment/billing?client=${workspace.id}`} className="mt-4 inline-flex min-h-11 items-center rounded-md border px-5 text-sm font-semibold">Subscription and billing</Link>
    </div>
  </OperationsShell>;
}
