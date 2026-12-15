import Link from 'next/link';
import {redirect} from 'next/navigation';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {FulfillmentIdentityProvider} from '@/components/fulfillment-operations/identity';
import {PackingSavedView} from '@/components/fulfillment-operations/packing-saved-view';
import {listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {canSwitchFulfillmentWorkspaces} from '@/lib/fulfillment-access/client-capabilities';
import {getPackingEvidenceSession,readSavedPackingEvidence} from '@/lib/fulfillment-inventory/packing-evidence';
import {parsePackingEvidenceQuery,packingEvidenceUrl} from '@/lib/fulfillment-inventory/packing-evidence-contracts';
export const dynamic='force-dynamic';
export default async function PackingConfirmationPage({searchParams}:{searchParams:Promise<Record<string,unknown>>}){
 const q=parsePackingEvidenceQuery(await searchParams),path=q?packingEvidenceUrl(q):'/fulfillment';
 let session:Awaited<ReturnType<typeof getPackingEvidenceSession>>|null=null;
 try{session=await getPackingEvidenceSession();}catch{/* Redirect outside the transport catch. */}
 if(!session)redirect('/login?next='+encodeURIComponent(path));
 let code:string|null=null;try{const r=await session.client.rpc('read_my_fulfillment_user_code');if(!r.error&&typeof r.data==='string')code=r.data;}catch{/* Display only. */}
 const [workspaces,contexts]=await Promise.all([listFulfillmentWorkspaces().catch(()=>[]),listFulfillmentAccessContexts().catch(()=>({platform_admin:false,providers:[]}))]);
 const workspace=workspaces.find(w=>w.id===q?.client)??null,proof=q?await readSavedPackingEvidence(q):null;
 return <FulfillmentIdentityProvider code={code}><OperationsShell email={session.user.email??''} workspace={workspace} workspaces={workspaces} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)}>
  <div className="mx-auto max-w-4xl text-slate-100"><h1 className="text-3xl font-semibold">Saved packing confirmation</h1>
   <p className="mt-3 text-sm text-slate-300">Read-only historical evidence for one original package confirmation. Reopening this page never confirms a scan, changes stock, collects payment or authorizes dispatch.</p>
   <Link className="mt-3 inline-block min-h-11 py-3 text-cyan-300 underline" href={q?`/fulfillment/${q.client}/orders`:'/fulfillment'}>Back to orders</Link>
   {!q?<p role="alert" className="mt-5 rounded-xl border border-amber-500 p-5 text-amber-200">Invalid or duplicate packing evidence fields. Use the original saved confirmation link; no scan was sent.</p>:proof?.event?<div className="mt-5"><PackingSavedView saved={proof.event.result} requestId={q.request}/></div>:<section className="mt-5 rounded-xl border border-amber-500 p-5 text-amber-200"><p role="alert">Saved packing evidence is unavailable or busy under your current warehouse/source authority. This does not prove that a scan failed. Keep the original confirmation unchanged; this page cannot confirm, retry or deduct stock.</p>
    <a className="mt-3 inline-block min-h-11 py-3 text-cyan-300 underline" href={path}>Recheck this original packing confirmation</a></section>}
  </div>
 </OperationsShell></FulfillmentIdentityProvider>;
}
