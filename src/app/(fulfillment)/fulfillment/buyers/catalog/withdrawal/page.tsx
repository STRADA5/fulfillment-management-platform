import Link from 'next/link';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {BuyerCatalogWithdrawalForm,BuyerCatalogWithdrawalSavedView} from '@/components/fulfillment-operations/buyer-catalog-withdrawal-form';
import {getFulfillmentSession,listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {canSwitchFulfillmentWorkspaces} from '@/lib/fulfillment-access/client-capabilities';
import {listBuyerCatalogOfferings,readBuyerCatalogWithdrawalReview,readBuyerCatalogWithdrawalEvent} from '@/lib/customer-portal/catalog-withdrawal';
import {packLabel} from '@/lib/fulfillment-inventory/packs';
export const dynamic='force-dynamic';
const root='/fulfillment/buyers/catalog/withdrawal',link='inline-block min-h-11 py-3 text-cyan-300 underline';
export default async function BuyerCatalogWithdrawalPage({searchParams}:{searchParams:Promise<{client?:string;account?:string;item?:string;event?:string;after?:string}>}) {
 const q=await searchParams,[session,workspaces,contexts]=await Promise.all([getFulfillmentSession(),listFulfillmentWorkspaces(),listFulfillmentAccessContexts()]);
 const workspace=workspaces.find(w=>w.id===q.client)??null,tuple=typeof q.item==='string'?q.item.split(':'):[];
 const scope=z.tuple([z.uuid(),z.uuid(),z.uuid(),z.uuid()]).safeParse([q.client,q.account,...tuple]);
 const historyMode=q.event!==undefined,editorMode=!historyMode&&(q.account!==undefined||q.item!==undefined);
 let snapshot:Awaited<ReturnType<typeof readBuyerCatalogWithdrawalReview>>|null=null,history:Awaited<ReturnType<typeof readBuyerCatalogWithdrawalEvent>>|null=null,index:Awaited<ReturnType<typeof listBuyerCatalogOfferings>>|null=null;
 const unavailable='Withdrawal details are unavailable under your current authority or required setup is missing. Keep any earlier uncertain request locked; no access or saved result is created here.';
 if(workspace)try{
  if(historyMode){if(z.uuid().safeParse(q.event).success)history=await readBuyerCatalogWithdrawalEvent(workspace.id,q.event!);}
  else if(editorMode){if(scope.success)snapshot=await readBuyerCatalogWithdrawalReview(...scope.data);}
  else index=await listBuyerCatalogOfferings(workspace.id,q.after);
 }catch{/* Bounded unavailability, never a fabricated empty list or new access. */}
 return <OperationsShell email={session.user.email??''} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} workspace={workspace} workspaces={workspaces}>
  <div className="mx-auto max-w-3xl min-w-0 text-slate-100"><Link className={link} href={workspace?`/fulfillment/buyers?client=${workspace.id}`:'/fulfillment'}>Back to buyer accounts</Link>
   <h1 className="mt-3 text-3xl font-semibold">Withdraw buyer catalog offering</h1><p className="mt-3 text-sm text-slate-300">Stop new purchases of one buyer-specific SKU and lot. Stock, reservations, existing orders, quality holds and payments stay unchanged.</p>
   {workspace?<a className={link} href={`/fulfillment/buyers/catalog/recovery?client=${workspace.id}`} target="_blank" rel="noopener noreferrer">Recover saved activity in another tab</a>:null}
   {historyMode?<section className="mt-5">{history?<><BuyerCatalogWithdrawalSavedView saved={history.result} requestId={history.request_id}/><p className="mt-3 break-words text-sm">Saved reference: {history.review.reference}<br/>Saved reason: {history.review.notes}</p></>:<p role="alert" className="text-amber-200">{unavailable}</p>}</section>:editorMode?
    <section className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5"><BuyerCatalogWithdrawalForm key={JSON.stringify([session.user.id,q.client,q.account,q.item])} snapshot={snapshot} initialRequestId={randomUUID()} unavailable={unavailable}/>
     <a className={link} target="_blank" rel="noopener noreferrer" href={workspace?`${root}?client=${workspace.id}`:'/fulfillment'}>Choose another offering in another tab</a></section>:
    <section aria-label="Existing catalog offerings" className="mt-5 grid min-w-0 gap-4">{index&&workspace?<>
     <p className="text-sm text-amber-200">This list includes held, depleted and unavailable offerings and inactive buyer accounts. Active means the catalog flag only—not stock, price, quality or shipping approval. Opening a review changes nothing.</p>
     {index.items.map(item=><article key={item.catalog_id} className="min-w-0 break-words rounded-xl border border-slate-600 bg-slate-900 p-4"><h2 className="font-semibold">{item.product_name} · {packLabel(item.units_per_pack)}</h2><p className="mt-2 text-sm">Buyer: {item.account_name} · account {item.account_active?'active':'inactive'}<br/>SKU {item.sku} · lot {item.lot_number}<br/>Catalog version {item.version} · {item.active?'active flag':'inactive flag'}</p>
      <Link className={link} href={`${root}?client=${workspace.id}&account=${item.account_id}&item=${item.variant_id}:${item.batch_id}`}>{item.active?'Review withdrawal':'Read inactive offering'}</Link></article>)}
     {!index.items.length?<p className="text-sm text-slate-300">No registered offerings are present on this page. No inventory or access was changed.</p>:null}
     <nav aria-label="Catalog offering pages" className="flex flex-wrap gap-4">{q.after?<Link className={link} href={`${root}?client=${workspace.id}`}>First offering page</Link>:null}{index.next_cursor?<Link className={link} href={`${root}?client=${workspace.id}&after=${index.next_cursor}`}>Next offering page</Link>:null}</nav>
    </>:<p role="alert" className="rounded-xl border border-amber-500 p-4 text-amber-200">{unavailable}</p>}</section>}
  </div>
 </OperationsShell>;
}
