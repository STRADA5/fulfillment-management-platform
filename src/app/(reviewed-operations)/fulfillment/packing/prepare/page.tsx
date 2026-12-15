import Link from 'next/link';
import {randomUUID} from 'node:crypto';
import {redirect} from 'next/navigation';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {PackingRegistrationForm} from '@/components/fulfillment-operations/packing-registration-form';
import {getPackingEvidenceSession} from '@/lib/fulfillment-inventory/packing-evidence';
import {listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {canSwitchFulfillmentWorkspaces} from '@/lib/fulfillment-access/client-capabilities';
import {readPackingVerification} from '@/lib/fulfillment-inventory/packing-verification';
import {readPackingReviewRecovery} from '@/lib/fulfillment-inventory/packing-review-recovery';
import {parsePackingRegistrationQuery,packingRegistrationUrl} from '@/lib/fulfillment-inventory/packing-registration-contracts';
export const dynamic='force-dynamic';
export default async function PackingPreparationPage({searchParams}:{searchParams:Promise<Record<string,unknown>>}){
 const q=parsePackingRegistrationQuery(await searchParams),path=q?packingRegistrationUrl(q):'/fulfillment';
 let session:Awaited<ReturnType<typeof getPackingEvidenceSession>>|null=null;try{session=await getPackingEvidenceSession();}catch{/* Safe GET return only. */}
 if(!session)redirect('/login?next='+encodeURIComponent(path));
 const [workspaces,contexts]=await Promise.all([listFulfillmentWorkspaces().catch(()=>[]),listFulfillmentAccessContexts().catch(()=>({platform_admin:false,providers:[]}))]);
 const workspace=workspaces.find(w=>w.id===q?.client)??null,start=q&&'start' in q;
 const verification=start&&workspace?await readPackingVerification(q.client,q.order):null,snapshot=verification?.snapshot??null;
 const result=q&&'reviewer' in q&&q.reviewer===session.user.id?await readPackingReviewRecovery(q):null,view=result&&'view' in result?result.view:null;
 const own=view?.mode==='detail'&&view.reviewer===session.user.id?view:null;
 const reviewer=q&&'reviewer' in q?q.reviewer:session.user.id,request=q&&'request' in q?q.request:snapshot?randomUUID():null;
 return <OperationsShell email={session.user.email??''} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} workspace={workspace} workspaces={workspaces}>
  <div className="mx-auto min-w-0 max-w-4xl text-slate-100"><h1 className="text-3xl font-semibold">Recoverable scan preparation</h1><p className="mt-3 text-sm text-slate-300">Save the original one-package review separately from packing. Unsent typing is not stored. A verified prepared review can continue on its separate original confirmation screen.</p>
   <Link className="my-3 inline-block min-h-11 py-3 text-cyan-300 underline" href={q?`/fulfillment/${q.client}/orders`:'/fulfillment'}>Back to orders</Link>
   {!q?<p role="alert" className="text-amber-200">Invalid or duplicate preparation fields. Use an explicit new review or the exact original business, order, request and reviewer.</p>:!request?<p role="alert" className="text-amber-200">Packing review is unavailable. Current warehouse/source authority, released reservations and lot/payment safety must pass. No registration was sent.</p>:<PackingRegistrationForm key={JSON.stringify([session.user.id,q.client,q.order,request])} snapshot={snapshot} client={q.client} order={q.order} reviewer={reviewer} request={request} recovered={own?.intent??null} unavailable={!start&&!own}/>}
  </div>
 </OperationsShell>;
}
