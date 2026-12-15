import Link from 'next/link';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {BuyerCatalogConfirmationForm,BuyerCatalogSavedView} from '@/components/fulfillment-operations/buyer-catalog-confirmation-form';
import {getFulfillmentSession,listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {canSwitchFulfillmentWorkspaces} from '@/lib/fulfillment-access/client-capabilities';
import {readCustomerPortalManagement} from '@/lib/customer-portal/management';
import {readBuyerCatalogReview,BuyerCatalogReviewUnavailable} from '@/lib/customer-portal/catalog-review';
import {readBuyerCatalogConfirmationEvent} from '@/lib/customer-portal/catalog-confirmation';
export const dynamic='force-dynamic';
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-100';
export default async function BuyerCatalogPage({searchParams}:{searchParams:Promise<{client?:string;account?:string;item?:string;event?:string}>}) {
 const q=await searchParams,[session,workspaces,contexts]=await Promise.all([getFulfillmentSession(),listFulfillmentWorkspaces(),listFulfillmentAccessContexts()]);
 const workspace=workspaces.find(w=>w.id===q.client)??null;
 const ownerId=z.uuid().safeParse(q.client).success&&(workspace||contexts.providers.some(p=>p.tenant_id===q.client&&p.status==='active'&&p.role==='provider_manager'))?q.client!:null;
 const tuple=typeof q.item==='string'?q.item.split(':'):[],scope=z.tuple([z.uuid(),z.uuid(),z.uuid(),z.uuid()]).safeParse([q.client,q.account,...tuple]);
 let snapshot:Awaited<ReturnType<typeof readBuyerCatalogReview>>|null=null,history:Awaited<ReturnType<typeof readBuyerCatalogConfirmationEvent>>|null=null;
 let management:Awaited<ReturnType<typeof readCustomerPortalManagement>>|null=null;
 let unavailable='Choose an authorized business, buyer account and product lot. Nothing has been saved.';
 const historyMode=q.event!==undefined,editorMode=!historyMode&&q.account!==undefined&&q.item!==undefined;
 if(historyMode){
  unavailable='Saved catalog evidence could not be verified under your current authority. No stock or current sale permission is inferred.';
  if(ownerId&&z.uuid().safeParse(q.event).success)try{history=await readBuyerCatalogConfirmationEvent(ownerId,q.event!);}catch{/* Safe missing/denied history; no fabricated empty success. */}
 }else if(scope.success&&ownerId)try{snapshot=await readBuyerCatalogReview(...scope.data);}catch(error){
  if(!(error instanceof BuyerCatalogReviewUnavailable))throw error;
  unavailable=error.reason==='missing'?'Reviewed catalog setup is not installed. Hosted installation requires separate approval.':error.reason==='pricing'?
   'This account needs its exact approved pack/tier price and business pricing basis. Missing tiers are unavailable; no reference-price fallback is used.':error.reason==='denied'?
   'Current business-admin, catalog and pricing authority are required. No access has been granted.':error.reason==='ineligible'?
   'This account, source, SKU or lot is not currently eligible. Check sale policy, quality, expiry, stock, ownership and custody.':
   'The current catalog review is unavailable or busy. Keep any earlier uncertain save locked; do not start another request.';
 }
 if(ownerId&&!editorMode&&!historyMode)try{management=await readCustomerPortalManagement(ownerId);}catch{/* Canonical current authority still controls this read. */}
 return <OperationsShell email={session.user.email??''} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} workspace={workspace} workspaces={workspaces}>
  <div className="mx-auto max-w-3xl text-slate-100"><Link className="inline-block min-h-11 py-3 text-cyan-300 underline" href={ownerId?`/fulfillment/buyers?client=${ownerId}`:'/fulfillment'}>Back to buyer accounts</Link>
   <h1 className="mt-3 text-3xl font-semibold">Buyer catalog review</h1><p className="mt-3 text-sm text-slate-300">Review the exact buyer, approved source, registered package SKU, released lot and price before saving. This does not receive, reserve or ship goods.</p>
   {ownerId?<a className="inline-block min-h-11 py-3 text-cyan-300 underline" href={`/fulfillment/buyers/catalog/recovery?client=${ownerId}`} target="_blank" rel="noopener noreferrer">Recover saved activity in another tab</a>:null}
   {historyMode?<section className="mt-5">{history?<><BuyerCatalogSavedView saved={history.result} requestId={history.request_id}/><p className="mt-3 break-words text-sm text-slate-300">Saved reference: {history.review.reference}<br/>Saved notes: {history.review.notes}</p></>:<p role="alert" className="rounded-xl border border-amber-500 p-4 text-amber-200">{unavailable}</p>}</section>:<>
    {!editorMode?<section className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5">{ownerId&&management?<form method="get" action="/fulfillment/buyers/catalog" aria-label="Choose buyer catalog offering" className="grid min-w-0 gap-4">
     <input type="hidden" name="client" value={ownerId}/>
     <div className="grid min-w-0 gap-1 text-sm"><label htmlFor="review-account">Buyer account</label><select id="review-account" name="account" required defaultValue="" className={field}><option value="">Choose account</option>{management.accounts.filter(a=>a.active).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
     <div className="grid min-w-0 gap-1 text-sm"><label htmlFor="review-item">Product and lot candidate</label><select id="review-item" name="item" required defaultValue="" className={field}><option value="">Choose product and lot</option>{management.products.filter(p=>p.registered_pack===true).map(p=><option key={`${p.variant_id}:${p.batch_id}`} value={`${p.variant_id}:${p.batch_id}`}>{p.name}{p.sku?` · ${p.sku}`:''}</option>)}</select></div>
     <p className="text-sm text-amber-200">Candidates are not eligibility or price approvals. The next read checks current source, registered sale-pack identity, released lot and exact account pricing. Unregistered legacy products cannot use this review.</p>
     {management.products.some(p=>p.registered_pack===undefined)?<p role="alert" className="text-sm text-amber-200">Pack-registration metadata is missing. Required database setup needs separate installation approval; unknown products cannot be published through a legacy fallback.</p>:null}
     <button className="min-h-11 justify-self-start rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950" disabled={!management.accounts.some(a=>a.active)||!management.products.some(p=>p.registered_pack===true)}>Open catalog review</button>
    </form>:<p role="alert" className="text-amber-200">Choose a business with current buyer-management access. Required catalog setup may be missing; no access is created here.</p>}</section>:null}
    {/* Keep this boundary mounted when an action's fresh read becomes unavailable.
        Only an actor/business/account/pack/lot change intentionally resets it. */}
    {editorMode?<section className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5"><BuyerCatalogConfirmationForm key={JSON.stringify([session.user.id,q.client,q.account,q.item])} snapshot={snapshot} initialRequestId={randomUUID()} unavailable={unavailable}/>
     <a className="mt-3 inline-block min-h-11 py-3 text-cyan-300 underline" target="_blank" rel="noopener noreferrer" href={ownerId?`/fulfillment/buyers/catalog?client=${ownerId}`:'/fulfillment'}>Choose another offering in another tab</a></section>:null}
   </>}
  </div>
 </OperationsShell>;
}
