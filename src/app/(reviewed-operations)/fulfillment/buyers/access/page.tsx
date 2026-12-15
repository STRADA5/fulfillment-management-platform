import Link from 'next/link';
import {redirect} from 'next/navigation';
import {randomUUID} from 'node:crypto';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {FulfillmentIdentityProvider} from '@/components/fulfillment-operations/identity';
import {CustomerAccessApprovalForm,CustomerAccessSavedView} from '@/components/fulfillment-operations/customer-access-approval-form';
import {listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {canSwitchFulfillmentWorkspaces} from '@/lib/fulfillment-access/client-capabilities';
import {getCustomerApprovalSession,readCustomerAccessReview,readCustomerAccessApproval} from '@/lib/customer-portal/access-approval';
import {parseAccessApprovalQuery,accessApprovalUrl,type CustomerAccessReview} from '@/lib/customer-portal/access-approval-contracts';
import {readCustomerPortalManagement} from '@/lib/customer-portal/management';
export const dynamic='force-dynamic';
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-100';
export default async function CustomerAccessPage({searchParams}:{searchParams:Promise<Record<string,unknown>>}){
 const q=parseAccessApprovalQuery(await searchParams),path=q?accessApprovalUrl(q.client,q.access,q.request,q.account):'/fulfillment/buyers';
 let session:Awaited<ReturnType<typeof getCustomerApprovalSession>>|null=null;
 try{session=await getCustomerApprovalSession();}catch{/* Redirect outside transport catch. */}
 if(!session)redirect('/login?next='+encodeURIComponent(path));
 let userCode:string|null=null;try{const r=await session.client.rpc('read_my_fulfillment_user_code');if(!r.error&&typeof r.data==='string')userCode=r.data;}catch{/* Display only; all reads/writes still check current authority. */}
 const [workspaces,contexts]=await Promise.all([listFulfillmentWorkspaces().catch(()=>[]),listFulfillmentAccessContexts().catch(()=>({platform_admin:false,providers:[]}))]);
 const workspace=workspaces.find(w=>w.id===q?.client)??null;
 const ownerVisible=!!q&&(!!workspace||contexts.providers.some(p=>p.tenant_id===q.client&&p.status==='active'&&p.role==='provider_manager'));
 const editor=!!q?.access&&!!q.account&&!q.request;
 let snapshot:CustomerAccessReview|null=null,management:Awaited<ReturnType<typeof readCustomerPortalManagement>>|null=null;
 let proof:Awaited<ReturnType<typeof readCustomerAccessApproval>>|null=null;
 if(q?.request&&q.access)try{proof=await readCustomerAccessApproval(q.client,q.access,q.request);}catch{/* Unavailable is not missing. */}
 else if(editor&&ownerVisible&&q?.access&&q.account)try{snapshot=await readCustomerAccessReview(q.client,q.access,q.account);}catch{/* Keep the original client boundary mounted. */}
 else if(q&&ownerVisible)try{management=await readCustomerPortalManagement(q.client);}catch{/* No fabricated empty access list. */}
 const pending=management?.requests.filter(r=>r.status==='pending')??[],applicant=pending.find(r=>r.id===q?.access);
 return <FulfillmentIdentityProvider code={userCode}><OperationsShell email={session.user.email??''} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} workspace={workspace} workspaces={workspaces}>
  <div className="mx-auto max-w-3xl text-slate-100"><Link className="inline-block min-h-11 py-3 text-cyan-300 underline" href={q?`/fulfillment/buyers?client=${q.client}`:'/fulfillment'}>Back to customer portal management</Link>
   <h1 className="mt-3 text-3xl font-semibold">Customer account access review</h1><p className="mt-3 text-sm text-slate-300">Approve one verified login for one existing buyer account. Signup is not approval; this never grants staff, warehouse or payment authority.</p>
   {!q?<p role="alert" className="mt-5 rounded-xl border border-amber-500 p-4 text-amber-200">Invalid or duplicate approval fields. Choose an explicit business and pending request; no approval was sent.</p>:q.request?<section className="mt-5">{proof?.event?<CustomerAccessSavedView saved={proof.event.result}/>:<p role="alert" className="rounded-xl border border-amber-500 p-4 text-amber-200">{proof?'No matching saved approval is visible for this original request. This is not proof of failure.':'Saved approval evidence is unavailable or busy under your current identity and authority.'} Keep the original review and key locked; no replacement approval is offered here.</p>}<a className="mt-3 inline-block min-h-11 py-3 text-cyan-300 underline" href={path}>Recheck original saved evidence</a></section>:editor?<section className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5">
    <CustomerAccessApprovalForm key={JSON.stringify([session.user.id,q.client,q.access,q.account])} snapshot={snapshot} initialRequestId={randomUUID()} unavailable="The exact review is unavailable, busy or no longer pending, or required setup is not installed. Keep any earlier uncertain approval locked; no access is granted here."/>
   </section>:management&&q&&ownerVisible?<section className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5">
    {q.access&&!applicant?<p role="alert" className="text-amber-200">This pending request is not currently available. An approved or unavailable row is not evidence for an earlier operation.</p>:<form method="get" action="/fulfillment/buyers/access" aria-label="Choose customer approval" className="grid min-w-0 gap-4">
     <input type="hidden" name="client" value={q.client}/>
     <div className="grid min-w-0 gap-1 text-sm"><label htmlFor="approval-applicant">Pending customer request</label><select id="approval-applicant" name="access" defaultValue={q.access??''} required className={field}><option value="">Choose pending applicant</option>{pending.map(r=><option key={r.id} value={r.id}>{r.requested_name} · {r.email}</option>)}</select></div>
     <div className="grid min-w-0 gap-1 text-sm"><label htmlFor="approval-account">Existing buyer account</label><select id="approval-account" name="account" defaultValue="" required className={field}><option value="">Choose exact account</option>{management.accounts.filter(a=>a.active).map(a=><option key={a.id} value={a.id}>{a.name} · {a.customer_email??'No account email'}</option>)}</select></div>
     <p className="text-sm text-amber-200">Selecting an account does not grant access. The next read verifies the current applicant, account and reviewer. No account or price is created here.</p>
     <button disabled={!pending.length||!management.accounts.some(a=>a.active)} className="min-h-11 justify-self-start rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50">Open customer review</button>
    </form>}
   </section>:<p role="alert" className="mt-5 rounded-xl border border-amber-500 p-4 text-amber-200">Current business-management access is unavailable. Choose an authorized business; required reviewed-approval setup may need separate installation approval.</p>}
  </div>
 </OperationsShell></FulfillmentIdentityProvider>;
}
