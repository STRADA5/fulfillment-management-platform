import {redirect} from 'next/navigation';
import {getCustomerApprovalSession} from '@/lib/customer-portal/access-approval';
import {readMixedKitStaffContext,listMixedKitStaffHistory,readMixedKitStaffRequest} from '@/lib/customer-portal/mixed-kit-staff';
import {mixedKitStaffUrl,parseMixedKitStaffQuery,type MixedKitStaffPolicyEvent} from '@/lib/customer-portal/mixed-kit-staff-contracts';
import {MixedKitPolicyEditor} from '@/components/customer-portal/mixed-kit-policy-editor';
export const dynamic='force-dynamic';
function Event({event}:{event:MixedKitStaffPolicyEvent}){
 return <article className="grid min-w-0 gap-2 rounded-lg border border-slate-600 bg-slate-900 p-4"><h3 className="text-lg font-semibold">Version {event.policy_version} · {event.decision==='reviewed'?'Reviewed quantity policy':'Policy withdrawn'}</h3>
  <p className="text-sm text-slate-300">{event.created_at} · Historical evidence, not current checkout eligibility.</p><p className="break-words">Reference: {event.review.reference}</p>
  <p className="break-all text-xs text-slate-300">Event {event.id}<br/>Source {event.source_location_id}<br/>Original actor {event.actor_user_id}<br/>Original request {event.request_id}<br/>Audit {event.audit_id}</p>
  <p className="text-sm">The event matches its immutable audit, exact original request payload and saved receipt. No stock, price terms or payment were changed by that quantity-policy event.</p>
 </article>;
}
export default async function MixedKitStaffPolicyPage({searchParams}:{searchParams:Promise<Record<string,unknown>>}){
 const q=parseMixedKitStaffQuery(await searchParams),path=q?mixedKitStaffUrl(q):'/fulfillment/buyers/policy';
 let session:Awaited<ReturnType<typeof getCustomerApprovalSession>>|null=null;try{session=await getCustomerApprovalSession();}catch{/* Only a safe GET return is retained. */}
 if(!session)redirect('/login?next='+encodeURIComponent(path));
 const scope=q?{owner_tenant_id:q.client,account_id:q.account,actor_user_id:session.user.id}:null;
 let context:Awaited<ReturnType<typeof readMixedKitStaffContext>>|null=null,history:Awaited<ReturnType<typeof listMixedKitStaffHistory>>|null=null,original:Awaited<ReturnType<typeof readMixedKitStaffRequest>>|null=null;
 if(q&&scope){if('request' in q)original=await readMixedKitStaffRequest({...scope,request_id:q.request}).catch(()=>null);
  else{
   // These independent RPCs take conflicting account locks (UPDATE vs SHARE,
   // both NOWAIT). Finish each transaction before starting the next. Current
   // context/head coherence is still checked by the editor; errors stay closed.
   context=await readMixedKitStaffContext(scope).catch(()=>null);
   history=await listMixedKitStaffHistory({...scope,before:q.before??null}).catch(()=>null);
  }}
 return <main className="min-h-screen bg-[#031221] px-4 py-8 text-slate-100 sm:px-6"><div className="mx-auto grid max-w-4xl gap-5">
  <a href={q?`/fulfillment/buyers?client=${q.client}`:'/fulfillment'} className="min-h-11 py-3 text-cyan-300 underline">Back to customer portal management</a>
  <header><p className="text-xs uppercase tracking-[0.18em] text-cyan-300">Strada staff review</p><h1 className="mt-2 text-3xl font-semibold">Mixed-kit policy evidence</h1></header>
  <p className="text-sm text-slate-300">Current review context and historical account policy evidence. Viewing this page cannot approve, activate, revoke, import, reprice, reserve, grant access or collect payment. Policy changes require separate explicit review, locking and saving below.</p>
  {!q||!scope?<p role="alert" className="rounded-xl border border-amber-500 p-5 text-amber-100">Exact business and account are required. Invalid, duplicate or mixed fields do not select a default workspace or policy.</p>:<>
   <p className="break-all text-xs text-slate-300">Business {q.client}<br/>Account {q.account}<br/>Current staff actor {scope.actor_user_id}</p>
   {'request' in q?<section aria-label="Original policy request" className="grid gap-4">
    <h2 className="text-xl font-semibold">Own original policy request</h2><p className="break-all text-xs">Original request {q.request}</p>
    {original?.event?<Event event={original.event}/>:<p role="alert" className="text-amber-100">{original?'No matching saved policy event is visible for this own original key. Absence is not proof that an operation failed or permission to replace it.':'Original policy evidence is unavailable, busy, denied or not installed. Keep the original key; no replacement or successful result is inferred.'}</p>}
   </section>:<>
    <section aria-label="Current policy review context" className="grid gap-3 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Current review context — read only</h2>
     {context?<><p className="break-words">Source: {context.context.binding.dependencies.source_context.name}</p><p className="break-all text-xs text-slate-300">Source {context.context.binding.context.source_location_id}<br/>Account generation {context.context.binding.context.account_version}<br/>Source generation {context.context.binding.context.source_version}<br/>Latest event at context read: {context.context.previous_policy_id??'None'} · version {context.context.previous_policy_version}</p>
      <p>Quantity rule to review: one physical kit per order across approved products, strengths and sizes6/10/12; additional kits one at a time. Per-line price approval, maximum, availability, quality and authority remain separate.</p><p className="text-sm text-amber-100">Context availability does not activate a policy or prove current buyer checkout eligibility. Explicit policy controls never substitute for independent price, stock or access approval.</p></>:
      <p role="alert" className="text-amber-100">Current policy review context is unavailable, held, busy, denied or not installed. Any history below is historical only, not a fallback to an older policy.</p>}
    </section>
    {q.before===undefined?<MixedKitPolicyEditor key={`${scope.owner_tenant_id}/${scope.account_id}/${scope.actor_user_id}`} scope={scope} context={context} history={history}/>:null}
    <section aria-label="Historical policy evidence" className="grid gap-4"><h2 className="text-xl font-semibold">Historical policy evidence</h2>
     {history?<><p className="text-sm text-slate-300">Latest recorded decision: {history.latest?`${history.latest.decision} · version ${history.latest.policy_version}`:'No policy history visible for this account'}. A recorded review can be stale; withdrawn policy never becomes a default checkout.</p>
      {history.items.map(event=><div key={event.id} className="grid gap-2"><Event event={event}/>{event.actor_user_id===scope.actor_user_id?<a className="min-h-11 py-3 text-cyan-300 underline" href={mixedKitStaffUrl({client:q.client,account:q.account,request:event.request_id})}>Read my original policy request</a>:null}</div>)}
      {!history.items.length?<p>No events on this page. This does not prove an unknown request failed or authorize policy activation.</p>:null}
      {history.next_cursor?<a href={mixedKitStaffUrl({client:q.client,account:q.account,before:history.next_cursor})} className="min-h-11 py-3 text-cyan-300 underline">Older policy evidence</a>:null}
     </>:<p role="alert" className="text-amber-100">Policy history is unavailable, busy, denied or not installed. No empty successful history or earlier-policy fallback is fabricated.</p>}
    </section>
   </>}
   <a className="min-h-11 py-3 text-cyan-300 underline" href={path}>Recheck the same policy evidence</a>
  </>}
 </div></main>;
}
