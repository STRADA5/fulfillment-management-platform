import Link from 'next/link';
import {redirect} from 'next/navigation';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {RegisteredPackingForm} from '@/components/fulfillment-operations/packing-registered-confirmation-form';
import {getPackingEvidenceSession} from '@/lib/fulfillment-inventory/packing-evidence';
import {readPackingReviewRecovery} from '@/lib/fulfillment-inventory/packing-review-recovery';
import {parseRegisteredPackingQuery,registeredPackingUrl} from '@/lib/fulfillment-inventory/packing-registered-confirmation-contracts';
import {listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {canSwitchFulfillmentWorkspaces} from '@/lib/fulfillment-access/client-capabilities';
export const dynamic='force-dynamic';
export default async function RegisteredPackingPage({searchParams}:{searchParams:Promise<Record<string,unknown>>}){
 const q=parseRegisteredPackingQuery(await searchParams),path=q?registeredPackingUrl(q):'/fulfillment';
 let session:Awaited<ReturnType<typeof getPackingEvidenceSession>>|null=null;try{session=await getPackingEvidenceSession();}catch{/* Safe original GET only; never replay a POST. */}
 if(!session)redirect('/login?next='+encodeURIComponent(path));
 const [workspaces,contexts]=await Promise.all([listFulfillmentWorkspaces().catch(()=>[]),listFulfillmentAccessContexts().catch(()=>({platform_admin:false,providers:[]}))]);
 const workspace=workspaces.find(w=>w.id===q?.client)??null;
 const result=q&&q.reviewer===session.user.id&&workspace?await readPackingReviewRecovery(q):null,view=result&&'view' in result?result.view:null;
 const own=view?.mode==='detail'&&view.reviewer===session.user.id?view:null;
 return <OperationsShell email={session.user.email??''} workspace={workspace} workspaces={workspaces} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)}>
  <div className="mx-auto min-w-0 max-w-4xl text-slate-100"><h1 className="text-3xl font-semibold">Original packing confirmation</h1>
   <p className="mt-3 text-sm text-slate-300">Resume only the original registered review. Rescan and physically check it before deliberate confirmation. Unsent typing is not stored; reloading never submits packing.</p>
   <Link className="my-3 inline-block min-h-11 py-3 text-cyan-300 underline" href={q?`/fulfillment/${q.client}/orders`:'/fulfillment'}>Back to orders</Link>
   {!q?<p role="alert" className="text-amber-200">Invalid or duplicate original packing fields. No scan or confirmation was sent.</p>:<RegisteredPackingForm key={JSON.stringify([session.user.id,q.client,q.order,q.reviewer,q.request])} scope={q} original={own?.intent??null} unavailable={!own}/>}
  </div>
 </OperationsShell>;
}
