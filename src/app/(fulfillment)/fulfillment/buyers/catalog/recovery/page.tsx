import Link from 'next/link';
import {z} from 'zod';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {getFulfillmentSession,listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {canSwitchFulfillmentWorkspaces} from '@/lib/fulfillment-access/client-capabilities';
import {listBuyerCatalogRequests,readBuyerCatalogRequest} from '@/lib/customer-portal/catalog-recovery';
import {parseCatalogRecoveryQuery,catalogRecoveryMissingMessage} from '@/lib/customer-portal/catalog-recovery-contracts';
import {catalogRecoveryUrl} from '@/lib/customer-portal/catalog-recovery-links';
import {packLabel} from '@/lib/fulfillment-inventory/packs';
export const dynamic='force-dynamic';
const root='/fulfillment/buyers/catalog/recovery',link='inline-block min-h-11 py-3 text-cyan-300 underline';
export default async function BuyerCatalogRecoveryPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
 const q=await searchParams,scope=parseCatalogRecoveryQuery(q);
 const [session,workspaces,contexts]=await Promise.all([getFulfillmentSession(),listFulfillmentWorkspaces(),listFulfillmentAccessContexts()]);
 const workspace=typeof q.client==='string'&&z.uuid().safeParse(q.client).success?workspaces.find(w=>w.id===q.client)??null:null;
 let index:Awaited<ReturnType<typeof listBuyerCatalogRequests>>|null=null,lookup:Awaited<ReturnType<typeof readBuyerCatalogRequest>>|null=null;
 if(workspace&&scope)try{
  if(scope.request!==undefined)lookup=await readBuyerCatalogRequest(workspace.id,scope.request);
  else index=await listBuyerCatalogRequests(workspace.id,scope.before);
 }catch{/* Unavailable is not an empty list or a negative request verdict. */}
 const event=lookup?.event;
 const refresh=scope&&workspace?(scope.request?catalogRecoveryUrl(workspace.id,scope.request):`${catalogRecoveryUrl(workspace.id)}${scope.before?`&${new URLSearchParams({beforeAt:scope.before.recorded_at,beforeId:scope.before.event_id})}`:''}`):null;
 return <OperationsShell email={session.user.email??''} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} workspace={workspace} workspaces={workspaces}>
  <div className="mx-auto min-w-0 max-w-3xl text-slate-100"><Link className={link} href={workspace?`/fulfillment/buyers?client=${workspace.id}`:'/fulfillment'}>Back to buyer accounts</Link>
   <h1 className="mt-3 text-3xl font-semibold">Recover a saved catalog result</h1>
   <p className="mt-3 text-sm text-slate-300">Read your own committed catalog saves and withdrawals in this business. Checking a request never resubmits it, grants access or changes inventory, orders or payments.</p>
   <p className="mt-3 rounded-xl border border-amber-500 p-4 text-sm text-amber-200">Keep any original uncertain tab and retry key unchanged. Missing history is not proof of failure. Do not create a replacement request from a missing result.</p>
   {workspace?<form method="get" action={root} aria-label="Find original catalog request" className="mt-5 grid min-w-0 gap-3 rounded-xl border border-slate-600 bg-slate-900 p-4">
    <input name="client" type="hidden" value={workspace.id}/><label htmlFor="catalog-recovery-request" className="text-sm">Original request ID</label>
    <input id="catalog-recovery-request" name="request" required minLength={36} maxLength={36} autoComplete="off" autoCapitalize="none" spellCheck={false} defaultValue={scope?.request??''} className="min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100" aria-describedby="catalog-recovery-help"/>
    <p id="catalog-recovery-help" className="text-sm text-slate-300">Use the original UUID if you have it, or open Newest saved activity to find the reference, buyer, SKU and lot. Do not use a new request ID.</p>
    <button type="submit" className="min-h-11 justify-self-start rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-[#00222a]">Check saved request</button>
   </form>:null}
   {!workspace||!scope||(!index&&!lookup)?<p role="alert" className="mt-5 rounded-xl border border-amber-500 p-4 text-amber-200">{!workspace?'Choose an explicitly authorized business to read saved catalog results. No access has been granted.':!scope?'The request or paging fields are invalid. Use one original request ID or a complete history cursor, not both. No lookup or new request was submitted.':'Saved catalog request recovery is unavailable under current authority or required setup is missing. This does not establish whether the original request saved. Keep it locked; do not start a replacement.'}</p>:null}
   {lookup?<section aria-label="Catalog request lookup result" className="mt-5 min-w-0 rounded-xl border border-slate-600 bg-slate-900 p-4">
    {event?<><h2 className="text-xl font-semibold text-emerald-300">Saved catalog result verified</h2>
     <p className="mt-3 break-words text-sm">{event.result.operation==='withdrawn'?'Withdrawal recorded':event.result.operation==='created'?'Offering created':'Offering updated'} · catalog version {event.catalog_version}<br/>Reference: {event.review.reference}<br/>Buyer: {event.snapshot.account.name}<br/>{event.snapshot.product.name} · {packLabel(event.snapshot.pack.units_per_pack)}<br/>SKU {event.snapshot.pack.sku} · lot {event.snapshot.lot.lot_number}</p>
     <p className="mt-3 break-all text-sm">Request {event.request_id}<br/>Actor {event.actor_user_id}<br/>Recorded <time dateTime={event.created_at}>{event.created_at}</time></p>
     <p className="mt-3 text-sm text-amber-200">This is the original historical result, not current stock, sale eligibility or permission to ship. A later catalog version may exist. Your original tab stays unchanged; this read does not retry the operation.</p>
     <Link className={link} href={`/fulfillment/buyers/catalog${event.result.operation==='withdrawn'?'/withdrawal':''}?client=${event.owner_tenant_id}&event=${event.id}`}>{event.result.operation==='withdrawn'?'Open saved withdrawal history':'Open saved catalog history'}</Link>
    </>:<><h2 className="text-xl font-semibold">No committed result visible yet</h2><p className="mt-3 text-sm text-amber-200">{catalogRecoveryMissingMessage}</p></>}
   </section>:null}
   {index&&workspace?<section aria-label="Your saved catalog activity" className="mt-5 grid min-w-0 gap-4"><h2 className="text-xl font-semibold">Your saved catalog activity</h2>
    <p className="text-sm text-slate-300">Only this login’s committed requests appear here, newest recorded time first. Labels describe the original review. This is not a complete snapshot: late commits may appear behind pages already read. Refresh newest history and check the original key again when needed.</p>
    {index.items.map(item=><article key={item.event_id} className="min-w-0 break-words rounded-xl border border-slate-600 bg-slate-900 p-4"><h3 className="font-semibold">{item.product_name} · {packLabel(item.units_per_pack)}</h3>
     <p className="mt-2 text-sm">Reference: {item.reference}<br/>Buyer: {item.account_name}<br/>SKU {item.sku} · lot {item.lot_number}<br/>{item.operation==='withdrawn'?'Withdrawal':item.operation==='created'?'Creation':'Update'} · catalog version {item.catalog_version}</p>
     <p className="mt-2 break-all text-sm"><time dateTime={item.recorded_at}>{item.recorded_at}</time><br/>Request {item.request_id}</p>
     <Link className={link} href={catalogRecoveryUrl(workspace.id,item.request_id)}>Check this saved result</Link></article>)}
    {!index.items.length?<p className="rounded-xl border border-amber-500 p-4 text-sm text-amber-200">No saved catalog results are visible on this page. {catalogRecoveryMissingMessage}</p>:null}
    <nav aria-label="Saved catalog activity pages" className="flex flex-wrap gap-4">{index.next_cursor?<Link className={link} href={`${catalogRecoveryUrl(workspace.id)}&${new URLSearchParams({beforeAt:index.next_cursor.recorded_at,beforeId:index.next_cursor.event_id})}`}>Older saved results</Link>:null}</nav>
   </section>:null}
   <nav aria-label="Recovery reads" className="mt-4 flex flex-wrap gap-4">{workspace?<a className={link} href={catalogRecoveryUrl(workspace.id)}>Newest saved activity</a>:null}{refresh?<a className={link} href={refresh}>Refresh this read only</a>:null}</nav>
  </div>
 </OperationsShell>;
}
