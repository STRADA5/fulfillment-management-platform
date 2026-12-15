import {randomUUID} from 'node:crypto';
import {redirect} from 'next/navigation';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {PackingLocalDraftForm} from '@/components/fulfillment-operations/packing-local-draft-form';
import {getPackingEvidenceSession} from '@/lib/fulfillment-inventory/packing-evidence';
import {readPackingLocalRestoreContext} from '@/lib/fulfillment-inventory/packing-local-restore';
import {readPackingVerification} from '@/lib/fulfillment-inventory/packing-verification';
import {parsePackingRegistrationQuery} from '@/lib/fulfillment-inventory/packing-registration-contracts';
import {packingLocalDraftUrl} from '@/lib/fulfillment-inventory/packing-local-draft-client';
import {listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {canSwitchFulfillmentWorkspaces} from '@/lib/fulfillment-access/client-capabilities';
export const dynamic='force-dynamic';
export default async function PackingLocalDraftPage({searchParams}:{searchParams:Promise<Record<string,unknown>>}){
 const q=parsePackingRegistrationQuery(await searchParams),path=q?packingLocalDraftUrl(q):'/fulfillment';
 let session:Awaited<ReturnType<typeof getPackingEvidenceSession>>|null=null;try{session=await getPackingEvidenceSession();}catch{}
 if(!session)redirect('/login?next='+encodeURIComponent(path));
 const [workspaces,contexts]=await Promise.all([listFulfillmentWorkspaces().catch(()=>[]),listFulfillmentAccessContexts().catch(()=>({platform_admin:false,providers:[]}))]);
 const workspace=workspaces.find(w=>w.id===q?.client)??null;
 const verification=q&&'start'in q&&workspace?await readPackingVerification(q.client,q.order):null;
 const scope=q&&workspace?('start'in q?(verification?.snapshot?{client:q.client,order:q.order,reviewer:session.user.id,request:randomUUID()}:null):q):null;
 const read=scope&&scope.reviewer===session.user.id?await readPackingLocalRestoreContext(scope):null,context=read&&'context'in read?read.context:null;
 return <OperationsShell email={session.user.email??''} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} workspace={workspace} workspaces={workspaces}>
  <div className="mx-auto min-w-0 max-w-4xl text-slate-100"><h1 className="text-3xl font-semibold">Local unsent scan text</h1><p className="my-3 text-sm text-slate-300">Explicit device-only text saving. Registration requires separate fresh physical checks and review. This screen never confirms packing or deducts stock.</p>
   <a className="mb-3 inline-block min-h-11 py-3 text-cyan-300 underline" href={q?'/fulfillment/packing?'+new URLSearchParams({client:q.client,order:q.order}):'/fulfillment'}>Back to packing</a>
   {!context||!scope?<p role="alert" className="rounded-xl border border-amber-600 p-5 text-amber-200">Local draft context is unavailable. Use the exact original login, business and order; current source, reservation and lot/payment safety must pass. No local text was read or written.</p>:<PackingLocalDraftForm key={JSON.stringify([session.user.id,scope.client,scope.order,scope.request])} scope={scope} context={context} fresh={!!q&&'start'in q}/>}
  </div>
 </OperationsShell>;
}
