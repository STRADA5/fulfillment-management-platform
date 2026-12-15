import Link from "next/link";
import { z } from "zod";
import { OperationsShell } from "@/components/fulfillment-operations/shell";
import { getFulfillmentAccessSession, listFulfillmentAccessContexts } from "@/lib/fulfillment-access/data";
import { getFulfillmentSession, listFulfillmentWorkspaces } from "@/lib/fulfillment-operations/data";
import { ClientOnboardingRow, clientOwnerInvitationPath } from "@/lib/fulfillment-access/client-onboarding";
import { canSwitchFulfillmentWorkspaces } from "@/lib/fulfillment-access/client-capabilities";
import { CreateClientForm } from "./create-form";
import { cancelClientInvitation } from "./actions";
import {ClientOwnerInvitationSend} from '@/components/fulfillment-access/client-owner-invitation-send';
import {StaffMailSummary,canConnectStaffMail,type MailSummary} from '@/lib/fulfillment-access/staff-mail-contracts';
import {ClientPriceAssignment} from '@/lib/fulfillment-access/client-pricing';
import {ClientPriceForm} from './price-form';

export default async function ClientWorkspacesPage({ searchParams }: { searchParams: Promise<{ provider?: string }> }) {
  const query = await searchParams;
  const [contexts, workspaces, session, access] = await Promise.all([listFulfillmentAccessContexts(), listFulfillmentWorkspaces(), getFulfillmentSession(), getFulfillmentAccessSession()]);
  const providers = contexts.providers.filter(p => p.status === "active" && (contexts.platform_admin || p.role === "provider_manager"));
  const selected = query.provider ? providers.find(p => p.id === query.provider) : providers[0];
  let rows: z.infer<typeof ClientOnboardingRow>[] = [], unavailable = false;
  let assignments:z.infer<typeof ClientPriceAssignment>[]=[],pricingUnavailable=false;
  if (selected) {
    try {
      const result = await access.client.rpc("list_fulfillment_client_onboardings", { p_provider: selected.id });
      const parsed = ClientOnboardingRow.array().max(100).safeParse(result.data);
      if (result.error || !parsed.success) unavailable = true; else rows = parsed.data;
    } catch { unavailable = true; }
  }
  if(selected){try{
    const result=await access.client.rpc('read_client_selling_price_assignments',{p_provider:selected.id});
    const parsed=ClientPriceAssignment.array().safeParse(result.data);
    if(result.error||!parsed.success)pricingUnavailable=true;else assignments=parsed.data;
  }catch{pricingUnavailable=true;}}
  const topTierProviders:string[]=[],unavailablePricingProviders:string[]=[];
  await Promise.all(providers.map(async p=>{try{const r=await access.client.rpc('read_client_price_plan_options',{p_provider:p.id});const v=z.object({provider_id:z.uuid(),top_tier_available:z.boolean()}).safeParse(r.data);if(!r.error&&v.success&&v.data.provider_id===p.id){if(v.data.top_tier_available)topTierProviders.push(p.id);}else unavailablePricingProviders.push(p.id);}catch{unavailablePricingProviders.push(p.id);}}));
  const emailStates=new Map<string,MailSummary>();
  const pendingInvitations=rows.filter(row=>row.status==='pending');
  // Bound concurrent read-only status requests; no email is sent during rendering.
  for(let index=0;index<pendingInvitations.length;index+=8)await Promise.all(pendingInvitations.slice(index,index+8).map(async row=>{
    try{const r=await access.client.rpc('read_client_owner_invitation_delivery',{p_invitation:row.id});emailStates.set(row.id,!r.error?StaffMailSummary.safeParse(r.data).data??{state:'unconfirmed'}:{state:'unconfirmed'});}catch{emailStates.set(row.id,{state:'unconfirmed'});}
  }));
  return <OperationsShell providerWorkspace={selected} email={session.user.email ?? ""} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} workspace={null} workspaces={workspaces}>
    <div className="mx-auto max-w-5xl"><Link href="/fulfillment/access" className="text-sm text-cyan-200">← Team & clients</Link><h1 className="mt-6 text-3xl font-semibold">Client workspaces</h1><p className="mt-3 text-slate-300">Prepare a separate workspace for each business. Its verified owner accepts the invitation before client access becomes active.</p>
      {!selected ? <p role="alert" className="mt-8">An active fulfillment provider management role is required. Choose an authorized provider.</p> : unavailable ? <p role="alert" className="mt-8">Client setup could not be loaded. Existing workspaces remain available. Refresh before trying to add this company again.</p> : <>
        <section className="mt-8"><h2 className="text-xl font-semibold">Client purchasing prices</h2><p className="mt-2 text-sm text-slate-300">Set what each company pays {selected.name}. Each client sees only its assigned supplier pricing.</p>{pricingUnavailable?<p role="alert" className="mt-4">Price assignments could not be loaded. Refresh before changing a client.</p>:<div className="mt-4 grid gap-4 sm:grid-cols-2">{assignments.map(row=><article key={`${selected.id}:${row.client_tenant_id}`} className="rounded-xl border border-slate-600 bg-slate-900 p-5"><h3 className="font-semibold">{row.name}</h3><ClientPriceForm provider={selected.id} client={row.client_tenant_id} actor={session.user.id} request={crypto.randomUUID()} mode={row.price_mode} version={row.version} topTierAvailable={topTierProviders.includes(selected.id)} pricingUnavailable={unavailablePricingProviders.includes(selected.id)}/></article>)}</div>}</section>
        <section className="mt-8 rounded-xl border border-slate-600 bg-slate-900 p-6"><h2 className="mb-6 text-xl font-semibold">Add client</h2><CreateClientForm key={`${selected.id}:${session.user.id}`} actor={session.user.id} request={crypto.randomUUID()} providers={[selected,...providers.filter(p=>p.id!==selected.id)]} canConnect={canConnectStaffMail(contexts)} topTierProviders={topTierProviders} unavailablePricingProviders={unavailablePricingProviders} /></section>
        <section className="mt-10"><h2 className="text-xl font-semibold">Prepared clients · {selected.name}</h2><div className="my-4 flex flex-wrap gap-4">{providers.map(p => <Link key={p.id} className="text-cyan-200 underline" href={`/fulfillment/clients?provider=${p.id}`}>{p.name}</Link>)}</div>
          <div className="grid gap-4">{rows.map(row => <article key={row.id} className="rounded-lg border border-slate-600 bg-slate-900 p-5"><h3 className="font-semibold">{row.company_name}</h3><p className="mt-2 text-sm">{row.owner_email} · {row.status === "active" ? "Owner accepted" : row.status === "cancelled" ? "Invitation cancelled" : "Awaiting owner acceptance"}</p>
            {row.status === "pending" ? <Link href={`/fulfillment/clients/${row.client_tenant_id}/branding`} className="mt-3 mr-5 inline-flex min-h-11 items-center text-cyan-200 underline">Company logo & branding</Link> : null}
            {row.status === "active" ? <Link className="mt-3 inline-flex min-h-11 items-center text-cyan-200 underline" href={`/fulfillment/${row.client_tenant_id}`}>Open workspace</Link> : row.status === "pending" ? <><Link className="mt-3 inline-flex min-h-11 items-center text-cyan-200 underline" href={clientOwnerInvitationPath(row.id)}>Owner invitation</Link><p className="text-xs text-slate-400">Invitation expires {new Date(row.expires_at).toLocaleDateString()}.</p><ClientOwnerInvitationSend label={`${row.company_name} owner invitation email`} invitation={row.id} version={row.version} actor={session.user.id} initial={emailStates.get(row.id)??{state:"unconfirmed"}} canConnect={canConnectStaffMail(contexts)}/><details className="mt-4"><summary>Cancel pending invitation</summary><form action={cancelClientInvitation} className="mt-3 grid gap-3"><input type="hidden" name="invitation" value={row.id} /><input type="hidden" name="version" value={row.version} /><input type="hidden" name="request" value={crypto.randomUUID()} /><label className="text-sm"><input name="cancelConfirmed" type="checkbox" required /> Cancel this pending invitation. Saved company records remain.</label><button className="min-h-11 w-fit rounded border border-red-400 px-3">Confirm cancellation</button></form></details></> : null}
          </article>)}</div>{!rows.length ? <p className="mt-4 text-sm">No clients have been prepared through this setup yet.</p> : null}
        </section>
      </>}
    </div>
  </OperationsShell>;
}
