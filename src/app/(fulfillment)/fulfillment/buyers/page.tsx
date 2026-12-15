import Link from "next/link";
import { z } from "zod";
import { OperationsShell } from "@/components/fulfillment-operations/shell";
import { getFulfillmentSession, listFulfillmentWorkspaces } from "@/lib/fulfillment-operations/data";
import { canSwitchFulfillmentWorkspaces } from "@/lib/fulfillment-access/client-capabilities";
import { listFulfillmentAccessContexts } from "@/lib/fulfillment-access/data";
import { readCustomerPortalManagement } from "@/lib/customer-portal/management";
import { configureBuyerCatalogAction } from "./actions";

export const dynamic = "force-dynamic";
const field = "min-h-11 w-full rounded border border-slate-300 px-3 disabled:opacity-60";
const button = "min-h-11 rounded bg-cyan-300 px-4 text-sm font-bold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50";

export default async function BuyerPortalManagementPage({ searchParams }: { searchParams: Promise<{ client?: string; notice?: string; error?: string; request?:string }> }) {
  const query = await searchParams;
  const setupUnverified=query.error==='setup-unverified';
  const [session, workspaces, contexts] = await Promise.all([getFulfillmentSession(), listFulfillmentWorkspaces(), listFulfillmentAccessContexts()]);
  const providerWorkspaces = contexts.providers
    .filter(provider => provider.status === "active" && provider.role === "provider_manager")
    .map(provider => ({ id: provider.tenant_id, tenant_id: provider.tenant_id, name: provider.name }));
  const choices = [...new Map([...providerWorkspaces, ...workspaces.map(item => ({ id: item.id, name: item.name }))].map(item => [item.id, item])).values()];
  const clientId = z.uuid().safeParse(query.client).success && choices.some(item => item.id === query.client)
    ? query.client!
    : choices.length === 1 ? choices[0].id : null;
  const workspace = workspaces.find(item => item.id === clientId) ?? null;
  const providerWorkspace = providerWorkspaces.find(item => item.id === clientId) ?? null;
  let management: Awaited<ReturnType<typeof readCustomerPortalManagement>> | null = null;
  if (workspace || providerWorkspace) {
    try { management = await readCustomerPortalManagement(clientId!); } catch { /* Authorization and missing setup remain unavailable. */ }
  }
  return <OperationsShell canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} email={session.user.email ?? ""} platformAdmin={contexts.platform_admin} providerWorkspace={providerWorkspace ?? undefined} workspace={workspace} workspaces={workspaces}>
    <div className="mx-auto max-w-5xl">
      <Link href={workspace ? `/fulfillment/${workspace.id}/settings` : "/fulfillment"} className="text-sm text-slate-500">← Back to fulfillment</Link>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight">Customer ordering portal</h1>
      <Link href={clientId?`/fulfillment/assembly?owner=${clientId}`:'/fulfillment/assembly'} className="mt-3 inline-block text-sm text-cyan-700 underline">Open assembly and quality review</Link>
      <p className="mt-2 text-sm text-slate-600">Set up customer accounts and their catalogs, then review access requests.</p>
      {clientId&&!setupUnverified?<Link href={`/fulfillment/buyers/setup?client=${clientId}`} className="mt-4 inline-block min-h-11 py-3 font-semibold text-cyan-300 underline">Reviewed account setup and original-draft recovery</Link>:null}
      {clientId&&!setupUnverified?<Link href={`/fulfillment/buyers/portal?client=${clientId}`} className="mt-2 block min-h-11 py-3 font-semibold text-cyan-300 underline">Reviewed portal settings and original-draft recovery</Link>:null}
      {clientId&&!setupUnverified?<Link href={`/fulfillment/buyers/source?client=${clientId}`} className="mt-2 block min-h-11 py-3 font-semibold text-cyan-300 underline">Reviewed account stock source and original-draft recovery</Link>:null}
      {query.notice==='setup-observed'||query.notice==='saved' ? <p role="status" className="mt-6 rounded-lg border border-slate-600 bg-slate-900 p-4 text-sm text-slate-100">Review the current setup below. This page is not an immutable saved-transaction receipt; a URL message does not verify a save.</p> : null}
      {query.error ? <p role="alert" className={setupUnverified?'mt-6 rounded-lg border border-amber-500 bg-slate-900 p-4 text-sm text-amber-200':'mt-6 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900'}>{setupUnverified?'The setup outcome is unverified and may already be recorded. Do not resubmit or create a replacement account. Keep the original request and inspect current setup; these forms are disabled.':query.error==='approval-review-required'?'Use the separate reviewed approval screen. No access was granted by this screen.':'The supplied setup could not be verified. Check required fields, current permissions and the approved business pricing basis before continuing.'}{setupUnverified&&typeof query.request==='string'&&z.uuid().safeParse(query.request).success?<> Original request: {query.request}.</>:null}</p> : null}
      {!clientId ? <section className="mt-8"><h2 className="text-lg font-semibold">Choose a business</h2><div className="mt-4 flex flex-wrap gap-3">{choices.map(item => <Link key={item.id} href={`/fulfillment/buyers?client=${item.id}`} className="rounded border border-slate-300 px-4 py-3">{item.name}</Link>)}</div></section> : !management ? <p className="mt-8 rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">Customer portal management is unavailable. The business owner must have access and the customer-ordering database setup must be installed.</p> : <fieldset disabled={setupUnverified} className="min-w-0">
        <section className="mt-8 rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-xl font-semibold">Portal settings</h2>
          <p className="mt-4 break-words text-sm text-slate-300">{management.portal?<>Current portal: {management.portal.name}<br/>Code: <span className="break-all">{management.portal.slug}</span><br/>{management.portal.enabled?'Enabled':'Disabled'}</>:'No portal is currently configured.'}</p>
          <p className="mt-3 text-sm text-slate-300">This is a current read-only observation, not a saved transaction receipt. Portal changes use the separate reviewed settings and original-draft recovery flow above. The old one-step portal form is retired.</p>
          {management.portal?.enabled ? <p className="mt-4 text-sm text-slate-600">Share this <Link href={`/order?portal=${management.portal.slug}`} className="font-semibold text-cyan-300">customer ordering link</Link> with approved clients.</p> : null}
        </section>
        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-xl font-semibold">Buyer accounts and stock sources</h2>
          <p className="mt-2 text-sm text-slate-600">Approve each account's shipping address, commercial terms and stock source before connecting a customer login.</p>
          <div className="mt-5 grid gap-3">{management.accounts.map(account => <article key={account.id} className="rounded-lg border border-slate-200 p-4">
            <p className="font-semibold">{account.name}{!account.active ? " · inactive" : ""}</p><p className="mt-1 text-sm text-slate-600">{account.customer_email}</p>
            <p className="mt-3 break-all text-sm text-slate-300">Current source: {management!.locations.find(l=>l.id===account.fulfillment_location_id)?.name??account.fulfillment_location_id??'Unassigned'} · commercial version {account.commercial_version}. This is a current observation, not saved-change proof.</p>
            {!setupUnverified?<Link className="mt-2 inline-block min-h-11 py-3 text-cyan-300 underline" href={`/fulfillment/buyers/source?client=${clientId}&account=${account.id}`}>Review source or recover this account's original draft</Link>:null}
            {!setupUnverified?<Link className="mt-2 block min-h-12 py-3 text-cyan-300 underline" href={`/fulfillment/buyers/policy?client=${clientId}&account=${account.id}`}>Review this account's mixed-kit policy and original evidence</Link>:null}
            {!setupUnverified&&account.active?<Link className="mt-2 block min-h-11 py-3 text-cyan-300 underline" href={`/fulfillment/shared-stock-sources?account=${account.id}`}>Review source packages for shared POS sales</Link>:null}
          </article>)}</div>
          {!management.locations.length ? <p className="mt-4 text-sm text-amber-200">Set up an approved stock location in Inventory before creating an ordering account.</p> : null}
          <p className="mt-5 rounded border border-slate-600 p-4 text-sm">{setupUnverified?'No replacement account form or new request key is offered while the earlier outcome is unverified.':'New account creation uses the separate reviewed setup and durable original-draft recovery flow above. The old one-step form is retired.'}</p>
        </section>
        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-xl font-semibold">Customer catalog</h2><p className="mt-2 text-sm text-slate-600">Publish a product and lot for a specific buyer account. Organization pricing uses its approved tier instead of standard unit prices.</p>
          <Link href={`/fulfillment/buyers/catalog?client=${clientId}`} className="mt-3 inline-block min-h-11 py-3 font-semibold text-cyan-300 underline">Review registered-pack catalog offering</Link>
          <Link href={`/fulfillment/buyers/catalog/withdrawal?client=${clientId}`} className="mt-3 block min-h-11 py-3 font-semibold text-cyan-300 underline">Withdraw an existing catalog offering</Link>
          <Link href={`/fulfillment/buyers/catalog/recovery?client=${clientId}`} className="mt-3 block min-h-11 py-3 font-semibold text-cyan-300 underline">Recover a saved catalog result</Link>
          <p className="mt-2 text-sm text-slate-600">Registered package SKUs require the reviewed confirmation flow above. The legacy form below is only for explicitly identified unregistered products; missing registration metadata is not permission to use it.</p>
          {management.products.some(product=>product.registered_pack===undefined)?<p role="alert" className="mt-3 text-sm text-amber-200">Pack-registration metadata is missing. Database setup needs separate installation approval before these products can be published.</p>:null}
          <div className="mt-4 grid gap-2">{management.catalog.filter(item => item.active).map(item => <p key={item.id} className="rounded border border-slate-200 p-3 text-sm">{management!.accounts.find(account => account.id === item.account_id)?.name} · {management!.products.find(product => product.variant_id === item.variant_id && product.batch_id === item.batch_id)?.name ?? "Product currently unavailable"} · minimum {item.minimum_quantity}, maximum {item.maximum_quantity}</p>)}</div>
          <form action={configureBuyerCatalogAction} className="mt-5 grid gap-4 sm:grid-cols-2">
            <input type="hidden" name="tenantId" value={clientId} />
            <div className="grid gap-1 text-sm"><label htmlFor="legacy-catalog-account">Buyer account</label><select id="legacy-catalog-account" name="accountId" required className={field}><option value="">Choose account</option>{management.accounts.filter(account => account.active).map(account => <option key={account.id} value={account.id}>{account.name}</option>)}</select></div>
            <div className="grid gap-1 text-sm"><label htmlFor="legacy-catalog-product">Legacy product and lot</label><select id="legacy-catalog-product" name="product" required className={field}><option value="">Choose unregistered product</option>{management.products.filter(product=>product.registered_pack===false).map(product => <option key={product.batch_id} value={`${product.variant_id}:${product.batch_id}`}>{product.name}</option>)}</select></div>
            <label className="grid gap-1 text-sm">Standard unit price ($)<input name="price" required type="number" min="0.01" max="1000000" step="0.01" className={field} /></label>
            <label className="grid gap-1 text-sm">Minimum quantity<input name="minimum" required type="number" min="1" max="100000" step="1" defaultValue="1" className={field} /></label>
            <label className="grid gap-1 text-sm">Quantity increment<input name="increment" required type="number" min="1" max="100000" step="1" defaultValue="1" className={field} /></label>
            <label className="grid gap-1 text-sm">Maximum quantity<input name="maximum" required type="number" min="1" max="100000" step="1" defaultValue="100" className={field} /></label>
            <label className="grid gap-1 text-sm">Volume discount from quantity (0 for none)<input name="tierMinimum" required type="number" min="0" max="100000" step="1" defaultValue="0" className={field} /></label>
            <label className="grid gap-1 text-sm">Discount unit price ($; 0 for none)<input name="tierPrice" required type="number" min="0" max="1000000" step="0.01" defaultValue="0.00" className={field} /></label>
            <button className={button + " sm:col-span-2 sm:justify-self-start"} disabled={!management.accounts.some(account=>account.active) || !management.products.some(product=>product.registered_pack===false)}>Publish or update product</button>
          </form>
        </section>
        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-xl font-semibold">Access requests</h2><p className="mt-1 text-sm text-slate-600">Use the separate reviewed confirmation for a pending applicant and exact buyer account. This list is read-only and does not grant access.</p>
          <Link className="mt-2 inline-block min-h-11 py-3 text-cyan-300 underline" href={`/fulfillment/buyers/access?client=${clientId}`}>Review customer access separately</Link>
          <div className="mt-5 grid gap-3">{management.requests.filter(request => request.status === "pending").map(request => <article key={request.id} className="rounded-lg border border-slate-200 p-4">
            <div><h3 className="font-semibold">{request.requested_name}</h3><p className="mt-1 break-all text-sm text-slate-600">{request.email}</p></div>
            <Link className="inline-block min-h-11 py-3 text-cyan-300 underline" href={`/fulfillment/buyers/access?client=${clientId}&access=${request.id}`}>Choose buyer account for review</Link>
          </article>)}
          {!management.requests.some(request => request.status === "pending") ? <p className="text-sm text-slate-600">No pending customer access requests.</p> : null}</div>
        </section>
      </fieldset>}
    </div>
  </OperationsShell>;
}
