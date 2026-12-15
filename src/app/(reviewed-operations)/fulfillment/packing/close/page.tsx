import Link from 'next/link';
import {redirect} from 'next/navigation';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {PackingKeyClosureForm} from '@/components/fulfillment-operations/packing-key-closure-form';
import {getPackingEvidenceSession} from '@/lib/fulfillment-inventory/packing-evidence';
import {readPackingKeyClosure} from '@/lib/fulfillment-inventory/packing-key-closures';
import {readPackingReviewRecovery} from '@/lib/fulfillment-inventory/packing-review-recovery';
import {parsePackingKeyClosureQuery,packingKeyClosureUrl,packingKeyClosureWarning} from '@/lib/fulfillment-inventory/packing-key-closure-contracts';
import {listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {canSwitchFulfillmentWorkspaces} from '@/lib/fulfillment-access/client-capabilities';
export const dynamic='force-dynamic';
export default async function PackingKeyClosurePage({searchParams}:{searchParams:Promise<Record<string,unknown>>}){
 const q=parsePackingKeyClosureQuery(await searchParams),path=q?packingKeyClosureUrl(q):'/fulfillment';
 let session:Awaited<ReturnType<typeof getPackingEvidenceSession>>|null=null;try{session=await getPackingEvidenceSession();}catch{/* Safe GET return; never replay a close POST. */}
 if(!session)redirect('/login?next='+encodeURIComponent(path));
 const [workspaces,contexts]=await Promise.all([listFulfillmentWorkspaces().catch(()=>[]),listFulfillmentAccessContexts().catch(()=>({platform_admin:false,providers:[]}))]);
 const workspace=workspaces.find(w=>w.id===q?.client)??null,own=q&&q.reviewer===session.user.id&&workspace;
 const [closed,review]=own?await Promise.all([readPackingKeyClosure(q),readPackingReviewRecovery(q)]):[null,null];
 const view=review&&'view' in review&&review.view?.mode==='detail'&&review.view.reviewer===session.user.id?review.view:null;
 const knownClosure=!!closed&&'closure' in closed,closure=knownClosure?closed.closure??null:null;
 const unavailable=!knownClosure||!view,registered=!!view?.intent,canClose=knownClosure&&closed.closure===null&&!!view&&view.intent===null;
 return <OperationsShell email={session.user.email??''} workspace={workspace} workspaces={workspaces} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)}>
  <div className="mx-auto min-w-0 max-w-4xl text-slate-100"><h1 className="text-3xl font-semibold">Close an unused packing request</h1>
   <p className="mt-3 text-sm text-slate-300">Deliberate closure of one known original request only. These reads never close it automatically, reconstruct an unsent scan or create a new key.</p>
   <p className="mt-3 rounded-xl border border-amber-500 p-4 text-sm text-amber-200">{packingKeyClosureWarning}</p>
   <Link className="my-3 inline-block min-h-11 py-3 text-cyan-300 underline" href={q?`/fulfillment/${q.client}/orders`:'/fulfillment'}>Back to orders</Link>
   {!q?<p role="alert" className="text-amber-200">Invalid or duplicate closure fields. The exact original business, order, request and reviewer are required.</p>:<PackingKeyClosureForm key={JSON.stringify([session.user.id,q.client,q.order,q.reviewer,q.request])} scope={q} closure={closure} canClose={canClose} registered={registered} unavailable={unavailable}/>}
  </div>
 </OperationsShell>;
}
