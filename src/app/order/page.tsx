import Link from "next/link";
import { z } from "zod";
import { CustomerOrders } from "@/components/customer-portal/orders";
import { CustomerOrderComposer } from "@/components/customer-portal/order-composer";
import { ProductPurchaseNotice } from "@/components/customer-portal/order-purpose";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { readCustomerPortal } from "@/lib/customer-portal/data";
import { customerOrderBoundary } from "@/lib/customer-portal/order-review";
import {readCustomerCheckoutMode} from '@/lib/customer-portal/checkout-mode';
import {parseCustomerCheckoutQuery,customerCheckoutReturnPath} from '@/lib/customer-portal/checkout-mode-contracts';
import {sharedStockRpc} from '@/lib/customer-portal/shared-stock-checkout';
import {listBuyerKitRequests} from '@/lib/customer-portal/shared-stock-request-discovery';
import { requestCustomerAccessAction, signOutCustomerAction } from "./actions";

export const dynamic = "force-dynamic";
const notices: Record<string, string> = {
  requested: "Your access request was submitted. The business must approve your customer account before ordering.",
  "access-observed": "This sign-in already has business access. The portal below shows what is currently available.",
};
const errors: Record<string, string> = {
  "invalid-request": "Enter the business portal code and your name.",
  "portal-unavailable": "That customer portal is not available.",
  "request-failed": "Your access request could not be submitted. Confirm your email and try again.",
  "access-unverified": "The access request outcome could not be confirmed. Check the current portal below before sending another request. Do not create another login just to retry access.",
  "invalid-order": "Choose available products with the quantities shown, then try again.",
  "wrong-order-type": "This checkout accepts product purchases only. Requests to ship inventory you already own are not enabled here.",
  "order-changed": "Prices, quantities, or inventory changed. Review the refreshed catalog and submit again.",
  "order-failed": "Your order could not be submitted. Please try again or contact the business.",
};
const fieldClass = "min-h-11 rounded border border-slate-600 bg-slate-950 px-3";

export default async function CustomerOrderPage({ searchParams }: {
  searchParams: Promise<Record<string,string|string[]|undefined>>
}) {
  const query = await searchParams;
  const checkedQuery=parseCustomerCheckoutQuery(query),returnPath=customerCheckoutReturnPath(query);
  const client = await createSupabaseServerClient();
  const { data: session,error:sessionError } = await client.auth.getUser();
  if (sessionError||!session.user) {
    return <main className="min-h-screen bg-[#031221] px-6 py-16 text-slate-100"><div className="mx-auto max-w-3xl">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">Strada customer ordering</p>
      <h1 className="mt-3 text-4xl font-semibold tracking-tight">Order through your approved business portal.</h1>
      <p className="mt-4 max-w-2xl text-slate-300">Create a customer account, request business access, and order from your approved catalog.</p>
      <ProductPurchaseNotice />
      <div className="mt-8 flex flex-wrap gap-3">
        <Link href={`/login?next=${encodeURIComponent(returnPath)}`} className="inline-flex min-h-11 items-center rounded-lg bg-cyan-300 px-5 font-semibold text-slate-950">Sign in</Link>
        <Link href={`/order/signup${checkedQuery?.portal ? `?portal=${encodeURIComponent(checkedQuery.portal)}` : ""}`} className="inline-flex min-h-11 items-center rounded-lg border border-slate-600 px-5 font-semibold">Create customer account</Link>
      </div>
      <Link href="/install" className="mt-6 inline-flex min-h-11 items-center text-sm text-cyan-200">Install on a phone or tablet</Link>
    </div></main>;
  }
  let portal: Awaited<ReturnType<typeof readCustomerPortal>> | null = null;
  try {
    if (checkedQuery) portal = await readCustomerPortal(checkedQuery.portal, checkedQuery.account);
  } catch { /* Surface unavailable data as unavailable; never manufacture a catalog or successful order. */ }
  if(portal&&checkedQuery&&((checkedQuery.account&&portal.account&&portal.account.id.toLowerCase()!==checkedQuery.account.toLowerCase())||
    (checkedQuery.portal&&portal.portal&&portal.portal.slug!==checkedQuery.portal)))portal=null;
  const requestPortal = portal?.portal?.slug ?? checkedQuery?.portal ?? "";
  const readyPortal=portal?.status==='ready'&&portal.account?{...portal,status:'ready' as const,account:portal.account}:null;
  const readyAccount = readyPortal?.account;
  const checkoutMode=readyPortal?await readCustomerCheckoutMode(readyPortal,session.user.id):'unavailable';
  const [hasAssembly, kitRequests] = readyPortal ? await Promise.all([
    sharedStockRpc(readyPortal.account.id,null,'list',null,session.user.id).then(result=>Boolean(result.offers?.length),()=>false),
    listBuyerKitRequests(session.user.id,readyPortal.account.id).catch(()=>null),
  ]) : [false, null] as const;
  // URL messages are not request or membership evidence. Only the current
  // authenticated portal state may corroborate either informational notice.
  const notice=typeof query.notice==='string'&&((query.notice==='requested'&&portal?.status==='pending')||(query.notice==='access-observed'&&portal?.status==='ready'))?notices[query.notice]:undefined;
  const error=typeof query.error==='string'&&Object.hasOwn(errors,query.error)?errors[query.error]:undefined;
  return <main className="min-h-screen bg-[#031221] px-4 py-8 text-slate-100 sm:px-6 lg:px-10"><div className="mx-auto max-w-7xl">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">Strada customer ordering</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">{portal?.portal?.name ?? "Customer portal"}</h1><p className="mt-2 break-all text-sm text-slate-300">Signed in as {session.user.email}</p></div>
      <div className="flex flex-wrap items-center gap-3"><Link href="/install" className="inline-flex min-h-11 items-center px-2 text-sm text-cyan-200">Install app</Link><form action={signOutCustomerAction}><button type="submit" className="min-h-11 rounded-lg border border-slate-600 px-4 py-2 text-sm font-semibold">Sign out</button></form></div>
    </header>
    <ProductPurchaseNotice />
    {portal?.account?<Link href={`/order/requests?account=${portal.account.id}`} className="mt-4 inline-block min-h-12 py-3 text-cyan-200 underline">Your saved checkout requests</Link>:typeof query.account==='string'&&z.uuid().safeParse(query.account).success?<Link href={`/order/requests?account=${query.account}`} className="mt-4 inline-block min-h-12 py-3 text-cyan-200 underline">Read original checkout requests for this account</Link>:null}
    {notice ? <p role="status" className="mt-6 rounded-lg border border-emerald-400/60 bg-emerald-950/40 p-4 text-sm text-emerald-100">{notice}</p> : null}
    {error ? <p role="alert" className="mt-6 rounded-lg border border-red-400/60 bg-red-950/40 p-4 text-sm text-red-100">{error}</p> : null}
    {!portal ? <p role="alert" className="mt-8 rounded-xl border border-amber-400/60 bg-amber-950/30 p-5 text-amber-100">Customer ordering is temporarily unavailable. Keep any original order review below; do not start a replacement order. Contact the business if this continues.</p> : null}
    {portal && portal.accounts.length > 1 ? <form method="get" className="mt-6 flex flex-wrap items-end gap-3">
      <label className="grid gap-1 text-sm">Customer account<select name="account" defaultValue={portal.account?.id} className={fieldClass}>{portal.accounts.map(account => <option key={account.id} value={account.id}>{account.name} · {account.portal_slug}</option>)}</select></label>
      <button className="min-h-11 rounded border border-cyan-300 px-4 text-sm font-semibold text-cyan-200">Open account</button>
    </form> : null}
    {portal?.status === "needs_request" || portal?.status === "pending" || portal?.status === "unavailable" ? <section className="mt-10 max-w-xl rounded-xl border border-slate-700 bg-slate-900 p-6">
      <h2 className="text-xl font-semibold">{portal.status === "pending" ? "Access request pending" : "Request business access"}</h2>
      <p className="mt-2 text-sm leading-relaxed text-slate-300">{portal.status === "pending" ? "The business has your request. Return here after they approve your customer account." : "Use the business portal code supplied by the business, then send your access request."}</p>
      {portal.status !== "pending" ? <form action={requestCustomerAccessAction} className="mt-6 grid gap-4">
        <label className="grid gap-1 text-sm">Business portal code<input name="portal" required minLength={3} maxLength={63} pattern="[a-z0-9][a-z0-9-]*" defaultValue={requestPortal} className={fieldClass} /></label>
        <label className="grid gap-1 text-sm">Your name<input name="name" required minLength={2} maxLength={120} autoComplete="name" className={fieldClass} /></label>
        <button type="submit" className="min-h-11 rounded bg-cyan-300 px-4 text-sm font-bold text-slate-950">Request access</button>
      </form> : null}
    </section> : null}
    {readyAccount ? <>
      <section className="mt-8 rounded-xl border border-emerald-400/50 bg-emerald-950/20 p-5"><h2 className="font-semibold">Approved account: {readyAccount.name}</h2><p className="mt-1 text-sm text-emerald-100">Review the total before submitting. Payment must be verified before fulfillment.</p></section>
      <Link href={`/order/backorders?account=${readyAccount.id}`} className="mt-4 mr-5 inline-block min-h-11 py-3 text-cyan-200 underline">Shop backordered items</Link>
      {hasAssembly?<Link href={`/order/assembly?account=${readyAccount.id}`} className="mt-4 inline-block min-h-11 py-3 text-cyan-200 underline">Shop kits assembled to order</Link>:null}
      {hasAssembly || kitRequests?.length ? <section className="mt-6 rounded-xl border border-slate-700 bg-slate-900 p-5">
        <h2 className="font-semibold">Your assembly requests</h2>
        {kitRequests === null ? <p className="mt-2 text-sm text-amber-100">Saved assembly requests are temporarily unavailable.</p> : kitRequests.length === 0 ? <p className="mt-2 text-sm text-slate-300">No saved assembly requests.</p> : <ul className="mt-2 divide-y divide-slate-700">
          {kitRequests.map(request => <li key={request.request_id} className="flex flex-wrap items-center justify-between gap-x-4 py-2">
            <span>{request.order_number ?? 'Held kit request'} · {new Date(request.created_at).toLocaleDateString('en-US',{timeZone:'UTC'})} · {(request.total_cents/100).toLocaleString('en-US',{style:'currency',currency:'USD'})}{request.closed?' · Cancelled':''}</span>
            <Link prefetch={false} href={`/order/assembly?account=${readyAccount.id}&request=${request.request_id}`} className="inline-flex min-h-11 items-center text-cyan-200 underline">{request.order_number ? 'Open order' : 'Resume request'}</Link>
          </li>)}
        </ul>}
      </section> : null}
    </> : null}
    <CustomerOrderComposer key={`checkout:${customerOrderBoundary(session.user.id,query.portal,query.account)}`} actorId={session.user.id} portal={readyPortal} freshCheckout={checkoutMode}/>
    <CustomerOrders key={`cancellation:${customerOrderBoundary(session.user.id,query.portal,query.account)}`} actorId={session.user.id} portal={portal}/>
  </div></main>;
}
