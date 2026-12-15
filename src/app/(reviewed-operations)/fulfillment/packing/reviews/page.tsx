import Link from 'next/link';
import {redirect} from 'next/navigation';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {FulfillmentIdentityProvider} from '@/components/fulfillment-operations/identity';
import {listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {canSwitchFulfillmentWorkspaces} from '@/lib/fulfillment-access/client-capabilities';
import {getPackingEvidenceSession} from '@/lib/fulfillment-inventory/packing-evidence';
import {readPackingReviewRecovery} from '@/lib/fulfillment-inventory/packing-review-recovery';
import {parsePackingReviewRecoveryQuery,packingReviewRecoveryUrl,packingReviewRecoveryWarning} from '@/lib/fulfillment-inventory/packing-review-recovery-contracts';
import {packingRecoveryUrl} from '@/lib/fulfillment-inventory/packing-recovery-contracts';
import {packingEvidenceUrl} from '@/lib/fulfillment-inventory/packing-evidence-contracts';
import {packLabel} from '@/lib/fulfillment-inventory/packs';
import {PackingAbandonForm} from '@/components/fulfillment-operations/packing-abandon-form';
import {registeredPackingUrl} from '@/lib/fulfillment-inventory/packing-registered-confirmation-contracts';
import {packingKeyClosureUrl} from '@/lib/fulfillment-inventory/packing-key-closure-contracts';
export const dynamic='force-dynamic';
const link='inline-block min-h-11 py-3 text-cyan-300 underline';
const card='min-w-0 break-words rounded-xl border border-slate-600 bg-slate-900 p-5';
export default async function PackingReviewsPage({searchParams}:{searchParams:Promise<Record<string,unknown>>}){
 const q=parsePackingReviewRecoveryQuery(await searchParams),path=q?packingReviewRecoveryUrl(q):'/fulfillment';
 let session:Awaited<ReturnType<typeof getPackingEvidenceSession>>|null=null;
 try{session=await getPackingEvidenceSession();}catch{/* Redirect outside catch; never replay a POST. */}
 if(!session)redirect('/login?next='+encodeURIComponent(path));
 let code:string|null=null;try{const r=await session.client.rpc('read_my_fulfillment_user_code');if(!r.error&&typeof r.data==='string')code=r.data;}catch{/* Display only. */}
 const [workspaces,contexts]=await Promise.all([listFulfillmentWorkspaces().catch(()=>[]),listFulfillmentAccessContexts().catch(()=>({platform_admin:false,providers:[]}))]);
 const workspace=workspaces.find(w=>w.id===q?.client)??null,result=q?await readPackingReviewRecovery(q):null;
 // A session changing between the page and reader cannot rebind this screen.
 const recovered=result&&'view' in result?result.view:null;
 const view=recovered?.reviewer===session.user.id?recovered:null;
 const intent=view?.mode==='detail'?view.intent:null,line=intent?.snapshot.lines.find(l=>l.reservation_id===intent.input.reservation_id);
 const terminal=intent?.terminal;
 const first=q?packingReviewRecoveryUrl({client:q.client,order:q.order,reviewer:q.reviewer??session.user.id}):null;
 return <FulfillmentIdentityProvider code={code}><OperationsShell email={session.user.email??''} workspace={workspace} workspaces={workspaces} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)}>
  <div className="mx-auto min-w-0 max-w-4xl text-slate-100"><h1 className="text-3xl font-semibold">Recover saved scan reviews</h1>
   <p className="mt-3 text-sm text-slate-300">Read this login’s original registered reviews after a reload or closed tab. Unsent typing is not stored. A prepared review can open a separate deliberate confirmation screen; this read never submits packing.</p>
   <nav aria-label="Packing recovery navigation" className="mt-3 flex flex-wrap gap-5"><Link className={link} href={q?`/fulfillment/${q.client}/orders`:'/fulfillment'}>Back to orders</Link>{q?<Link className={link} href={packingRecoveryUrl({client:q.client,order:q.order})}>Saved packing confirmations</Link>:null}</nav>
   <p className="mt-3 rounded-xl border border-amber-500 p-4 text-sm text-amber-200">{packingReviewRecoveryWarning}</p>
   {!q?<p role="alert" className="mt-5 text-amber-200">Invalid or duplicate review recovery fields. Detail links need the original business, order, request and reviewer; no scan was sent.</p>:!view?<p role="alert" className="mt-5 text-amber-200">Review history is unavailable for the original login under current warehouse/source authority, or setup is missing. This does not prove that a request failed. No scan was sent.</p>:view.mode==='index'?<section aria-label="Your registered scan reviews" className="mt-5 grid min-w-0 gap-4"><h2 className="text-xl font-semibold">Your registered scan reviews</h2>
    <p className="text-sm text-slate-300">Up to 50 reviews in stable ID order, not newest first. Late registrations or terminal changes may not appear on a page already read. Recheck the first page and original detail; never infer failure from absence.</p>
    {view.index.items.map(item=><article className={card} key={item.id}><h3 className="text-lg font-semibold">{item.sku}</h3><p className="mt-2">{item.status==='prepared'?'Review saved — packing outcome unverified':item.status==='saved'?'Original packing recorded':'Review abandoned — original key closed to confirmation'}</p>
     <p className="mt-3 break-all text-sm text-slate-300"><time dateTime={item.created_at}>{item.created_at}</time><br/>Original request {item.request_id}</p>
     <Link className={link} href={packingReviewRecoveryUrl({client:q.client,order:q.order,reviewer:view.reviewer,request:item.request_id})}>Read original scan review</Link></article>)}
    {!view.index.items.length?<p className={card}>No registered review visible on this page. This is not proof that a request failed, and does not authorize another scan.</p>:null}
    {view.index.next_cursor?<Link className={link} href={packingReviewRecoveryUrl({client:q.client,order:q.order,reviewer:view.reviewer,after:view.index.next_cursor})}>More registered reviews</Link>:null}
   </section>:!intent||!line?<p role="alert" className="mt-5 text-amber-200">No registered review visible for this original request. It may still be in flight; no replacement scan or closure is authorized by this read.</p>:<section aria-label="Original registered scan review" className={'mt-5 '+card}>
    <p className="text-sm text-slate-300">Status at last page read</p><h2 className="text-xl font-semibold">{!terminal?'Review saved — packing outcome unverified':terminal.status==='saved'?'Original packing recorded':'Review abandoned — original key closed to confirmation'}</h2>
    <p className="mt-3">1 × {packLabel(line.units_per_pack)} · {line.sku}<br/>Lot {line.lot_number}<br/>Supplier lot {line.supplier_lot_number??'Not recorded'}<br/>Expiry {line.expires_at??'Not recorded'}</p>
    <p className="mt-3 text-sm text-slate-300">Historical reviewed counters: {line.packed_packages} packed / {line.allocated_packages} allocated. These are not current inventory, current lot safety, physical verification or dispatch permission.</p>
    <p className="mt-3 break-all text-sm text-slate-300">Original request {intent.request_id}<br/>Review {intent.id}<br/>Reviewer {intent.actor_user_id}<br/>Review audit {intent.audit_id}<br/><time dateTime={intent.created_at}>{intent.created_at}</time></p>
    {terminal?.status==='saved'?<div className="mt-4"><p>Recorded packed count: {terminal.result.packed_packages_after} of {terminal.result.allocated_packages}. No additional inventory deduction was recorded.</p><Link className={link} href={packingEvidenceUrl({client:q.client,order:q.order,event:terminal.packing_event_id,request:intent.request_id})}>Read original packing confirmation</Link></div>:terminal?.status==='abandoned'?<div className="mt-4"><p>Recorded reason: {terminal.reason}</p><p className="mt-2 break-all text-sm text-slate-300">Abandonment audit {terminal.audit_id}</p><p className="mt-2 text-sm">This closed the original review, not the customer order. It does not release reservations or prove the physical package’s disposition.</p></div>:<p className="mt-4 text-amber-200">Prepared is not packed. A confirmation may still be in flight. Keep this original request unchanged; this screen cannot retry or replace it.</p>}
    {terminal?<p className="mt-3 text-sm text-slate-300">Terminal recorded <time dateTime={terminal.created_at}>{terminal.created_at}</time></p>:null}
    {!terminal?<Link className={link} href={registeredPackingUrl({client:q.client,order:q.order,request:intent.request_id,reviewer:intent.actor_user_id})}>Continue original packing review</Link>:null}
    <PackingAbandonForm key={intent.id} original={intent}/>
   </section>}
   {q&&'request' in q&&view?.mode==='detail'&&!intent?<Link className={link} href={packingKeyClosureUrl(q)}>Review closing original request key</Link>:null}
   {q?<nav aria-label="Review history reads" className="mt-4 flex flex-wrap gap-5"><a className={link} href={first!}>First page of saved reviews</a><a className={link} href={view?.mode==='index'&&!q.reviewer?packingReviewRecoveryUrl({...q,reviewer:view.reviewer}):path}>Refresh this read only</a></nav>:null}
  </div>
 </OperationsShell></FulfillmentIdentityProvider>;
}
