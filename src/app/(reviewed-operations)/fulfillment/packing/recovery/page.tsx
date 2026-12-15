import Link from 'next/link';
import {redirect} from 'next/navigation';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {FulfillmentIdentityProvider} from '@/components/fulfillment-operations/identity';
import {listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {canSwitchFulfillmentWorkspaces} from '@/lib/fulfillment-access/client-capabilities';
import {getPackingEvidenceSession} from '@/lib/fulfillment-inventory/packing-evidence';
import {readPackingRecovery} from '@/lib/fulfillment-inventory/packing-recovery';
import {parsePackingRecoveryQuery,packingRecoveryUrl,packingRecoveryMissing} from '@/lib/fulfillment-inventory/packing-recovery-contracts';
import {packingEvidenceUrl} from '@/lib/fulfillment-inventory/packing-evidence-contracts';
import {packLabel} from '@/lib/fulfillment-inventory/packs';
import {packingReviewRecoveryUrl} from '@/lib/fulfillment-inventory/packing-review-recovery-contracts';
export const dynamic='force-dynamic';
const link='inline-block min-h-11 py-3 text-cyan-300 underline';
export default async function PackingRecoveryPage({searchParams}:{searchParams:Promise<Record<string,unknown>>}){
 const q=parsePackingRecoveryQuery(await searchParams),path=q?packingRecoveryUrl(q):'/fulfillment';
 let session:Awaited<ReturnType<typeof getPackingEvidenceSession>>|null=null;
 try{session=await getPackingEvidenceSession();}catch{/* Redirect outside the transport catch. */}
 if(!session)redirect('/login?next='+encodeURIComponent(path));
 let code:string|null=null;try{const r=await session.client.rpc('read_my_fulfillment_user_code');if(!r.error&&typeof r.data==='string')code=r.data;}catch{/* Display only. */}
 const [workspaces,contexts]=await Promise.all([listFulfillmentWorkspaces().catch(()=>[]),listFulfillmentAccessContexts().catch(()=>({platform_admin:false,providers:[]}))]);
 const workspace=workspaces.find(w=>w.id===q?.client)??null,result=q?await readPackingRecovery(q):null,index=result?.index;
 return <FulfillmentIdentityProvider code={code}><OperationsShell email={session.user.email??''} workspace={workspace} workspaces={workspaces} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)}>
  <div className="mx-auto min-w-0 max-w-4xl text-slate-100"><h1 className="text-3xl font-semibold">Recover saved packing</h1>
   <p className="mt-3 text-sm text-slate-300">Find this login’s committed package confirmations for this order, even after closing the original tab. These reads do not confirm another scan, change stock, collect payment or authorize shipping.</p>
   <Link className={link} href={q?`/fulfillment/${q.client}/orders`:'/fulfillment'}>Back to orders</Link>
   {q?<Link className={'ml-5 '+link} href={packingReviewRecoveryUrl({client:q.client,order:q.order,reviewer:session.user.id})}>Recover saved scan reviews</Link>:null}
   <p className="mt-3 rounded-xl border border-amber-500 p-4 text-sm text-amber-200">{packingRecoveryMissing}</p>
   {!q?<p role="alert" className="mt-5 text-amber-200">Invalid packing history fields. Use one business/order and a complete original paging cursor; no scan was sent.</p>:!index?<p role="alert" className="mt-5 text-amber-200">Packing history is unavailable under current warehouse/source authority or required setup is missing. No scan was sent. Unavailable history is not a failed confirmation.</p>:<section aria-label="Your saved packing activity" className="mt-5 grid min-w-0 gap-4"><h2 className="text-xl font-semibold">Your saved packing activity</h2>
    <p className="text-sm text-slate-300">Newest recorded activity first; only this login’s committed confirmations. Late commits can appear behind a page already read. Refresh newest activity when checking an uncertain result. Historical counters are not current stock or permission to pack again.</p>
    {index.items.map(item=><article key={item.event_id} className="min-w-0 break-words rounded-xl border border-slate-600 bg-slate-900 p-5"><h3 className="text-lg font-semibold">{item.sku} · {packLabel(item.units_per_pack)}</h3>
     <p className="mt-3 text-sm">Lot {item.lot_number}<br/>Historical packed count: {item.packed_packages_after} of {item.allocated_packages}; {item.remaining_packages_after} remaining at confirmation.</p>
     <p className="mt-3 break-all text-sm text-slate-300"><time dateTime={item.recorded_at}>{item.recorded_at}</time><br/>Original operation {item.request_id}<br/>Evidence {item.event_id}</p>
     <Link className={link} href={packingEvidenceUrl({client:q.client,order:q.order,event:item.event_id,request:item.request_id})}>Open original packing confirmation</Link>
    </article>)}
    {!index.items.length?<p className="rounded-xl border border-amber-500 p-4 text-amber-200">No committed confirmation visible on this page. {packingRecoveryMissing}</p>:null}
    {index.next_cursor?<Link className={link} href={packingRecoveryUrl({client:q.client,order:q.order,beforeAt:index.next_cursor.recorded_at,beforeId:index.next_cursor.event_id})}>Older packing activity</Link>:null}
   </section>}
   {q?<nav aria-label="Packing history reads" className="mt-4 flex flex-wrap gap-5"><a className={link} href={packingRecoveryUrl({client:q.client,order:q.order})}>Newest packing activity</a><a className={link} href={path}>Refresh this read only</a></nav>:null}
  </div>
 </OperationsShell></FulfillmentIdentityProvider>;
}
