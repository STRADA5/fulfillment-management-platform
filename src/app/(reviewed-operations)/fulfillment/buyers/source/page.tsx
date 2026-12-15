import Link from 'next/link';
import {redirect} from 'next/navigation';
import {randomUUID} from 'node:crypto';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {FulfillmentIdentityProvider} from '@/components/fulfillment-operations/identity';
import {BuyerAccountSourceForm,BuyerSourceSavedView} from '@/components/fulfillment-operations/buyer-account-source-form';
import {getCustomerApprovalSession} from '@/lib/customer-portal/access-approval';
import {readBuyerSourceContext,readBuyerSourceChange} from '@/lib/customer-portal/account-source';
import {readBuyerSourceIntent,listBuyerSourceIntents} from '@/lib/customer-portal/source-intents';
import {parseSourceIntentQuery,sourceIntentUrl} from '@/lib/customer-portal/source-intent-contracts';
import {readCustomerPortalManagement} from '@/lib/customer-portal/management';
import {listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {canSwitchFulfillmentWorkspaces} from '@/lib/fulfillment-access/client-capabilities';
export const dynamic='force-dynamic';
export default async function BuyerAccountSourcePage({searchParams}:{searchParams:Promise<Record<string,unknown>>}){
 const raw=await searchParams,q=parseSourceIntentQuery(raw),path=q?sourceIntentUrl(q.client,q.account,q):'/fulfillment/buyers/source';
 let session:Awaited<ReturnType<typeof getCustomerApprovalSession>>|null=null;try{session=await getCustomerApprovalSession();}catch{/* Safe GET return only. */}
 if(!session)redirect('/login?next='+encodeURIComponent(path));
 let userCode:string|null=null;try{const r=await session.client.rpc('read_my_fulfillment_user_code');if(!r.error&&typeof r.data==='string')userCode=r.data;}catch{/* Optional display is not authority. */}
 const[workspaces,contexts]=await Promise.all([listFulfillmentWorkspaces().catch(()=>[]),listFulfillmentAccessContexts().catch(()=>({platform_admin:false,providers:[]}))]);
 const workspace=workspaces.find(w=>w.id===q?.client)??null;
 let management:Awaited<ReturnType<typeof readCustomerPortalManagement>>|null=null;
 if(q&&workspace&&!q.request)management=await readCustomerPortalManagement(q.client).catch(()=>null);
 const account=management?.accounts.find(a=>a.id===q?.account)??null;
 let context:Awaited<ReturnType<typeof readBuyerSourceContext>>|null=null,lookup:Awaited<ReturnType<typeof readBuyerSourceIntent>>|null=null;
 let listing:Awaited<ReturnType<typeof listBuyerSourceIntents>>|null=null,legacy:Awaited<ReturnType<typeof readBuyerSourceChange>>|null=null;
 const entryRequest=q?.location&&workspace&&account?randomUUID():'';
 if(q?.account&&q.request){
  lookup=await readBuyerSourceIntent(q.client,q.account,q.request).catch(()=>null);
  if(!lookup?.intent)legacy=await readBuyerSourceChange(q.client,q.account,q.request).catch(()=>null);
 }else if(q?.account&&q.location&&workspace&&account){
  const[c,probe]=await Promise.all([readBuyerSourceContext(q.client,q.account,q.location).catch(()=>null),readBuyerSourceIntent(q.client,q.account,entryRequest).catch(()=>null)]);
  if(c&&probe&&!probe.intent&&c.reviewing_actor_id===session.user.id&&probe.actor_user_id===session.user.id&&c.account.fulfillment_location_id!==c.target_source.id&&c.account.commercial_version<2147483647)context=c;
 }else if(q?.account&&workspace)listing=await listBuyerSourceIntents(q.client,q.account,q.after).catch(()=>null);
 const activeRequest=q?.request??entryRequest;
 return <FulfillmentIdentityProvider code={userCode}><OperationsShell email={session.user.email??''} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} workspace={workspace} workspaces={workspaces}>
  <div className="mx-auto max-w-3xl text-slate-100"><Link href={q?`/fulfillment/buyers?client=${q.client}`:'/fulfillment'} className="inline-block min-h-11 py-3 text-cyan-300 underline">Back to customer portal management</Link>
   <h1 className="mt-3 text-3xl font-semibold">Reviewed account stock source</h1><p className="mt-3 text-sm text-slate-300">Choose the exact account and a different future-order source. Review, save the original draft, then confirm separately. Existing stock, orders and reservations never move here.</p>
   {!q?<section className="mt-5 grid gap-3">{Object.keys(raw).length?<p role="alert" className="text-amber-200">Invalid, duplicate or mixed source fields. No source action was sent.</p>:null}<h2 className="text-lg font-semibold">Choose an authorized business explicitly</h2>{workspaces.map(w=><Link key={w.id} href={sourceIntentUrl(w.id)} className="min-h-11 py-3 text-cyan-300 underline">{w.name}</Link>)}</section>:
    q.account&&(q.request||q.location&&workspace&&account)?<section key="source-editor" className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5">
     {q.request?<><p className="mb-4 text-sm text-amber-200">Original source-request recovery. No replacement key or new source editor is generated here.</p><p className="mb-4 break-all text-sm">Original operation: {q.request}</p></>:null}
     {legacy?.event?<BuyerSourceSavedView saved={legacy.event.result}/>:<BuyerAccountSourceForm key={JSON.stringify([session.user.id,q.client,q.account,activeRequest])}
      context={lookup?.intent?.context??context} initialRequestId={activeRequest} initialIntent={lookup?.intent??null}
       unavailable={q.request?(lookup?'No matching original source draft or saved evidence is visible. Missing evidence is not proof of failure; do not create a replacement.':'Original source evidence is unavailable or busy under your current identity. Keep the original request locked.'):'Reviewed source setup is unavailable, unchanged, busy or not installed. Separate database installation approval may be required; no source editor is offered.'}/>}
     {q.request?<a href={path} className="mt-3 inline-block min-h-11 py-3 text-cyan-300 underline">Recheck original source evidence</a>:null}
    </section>:workspace?<>
     {!q.account?<section className="mt-5 grid gap-3"><h2 className="text-xl font-semibold">Choose the buyer account explicitly</h2><p className="text-sm text-amber-200">Inactive accounts can be reviewed for source-only repair. This does not reactivate them.</p>{management?management.accounts.map(a=><Link key={a.id} href={sourceIntentUrl(q.client,a.id)} className="min-h-11 py-3 text-cyan-300 underline">{a.name}{a.active?'':' · inactive'}</Link>):<p role="alert">Account selection is unavailable, not an empty successful list.</p>}</section>:<>
      <section className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Find my saved source drafts</h2>
       {listing?<><p className="mt-3 text-sm text-slate-300">Only this staff identity's registered drafts for this business and account. Historical rows do not prove current eligibility.</p><div className="mt-4 grid gap-3">{listing.items.map(i=><Link key={i.id} href={sourceIntentUrl(q.client,q.account,{request:i.request_id})} className="min-w-0 rounded-lg border border-slate-600 p-4 text-cyan-300 underline">{i.name} · {i.status}<span className="mt-1 block break-all text-xs text-slate-300">{i.created_at} · {i.request_id}</span></Link>)}</div>{!listing.items.length?<p className="mt-4 text-sm">No registered source drafts visible on this page. This does not prove an unknown operation failed.</p>:null}{listing.next_cursor?<Link className="inline-block min-h-11 py-3 text-cyan-300 underline" href={sourceIntentUrl(q.client,q.account,{after:listing.next_cursor})}>Next source draft page</Link>:null}</>:<p role="alert" className="mt-3 text-amber-200">Original source draft discovery is unavailable. No empty success is fabricated.</p>}
      </section>
      <section className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Start a separate new source review</h2><p className="mt-3 text-sm text-amber-200">If an earlier change is uncertain, recover its original request instead of creating a replacement.</p>
       {account&&management?<form method="get" action="/fulfillment/buyers/source" className="mt-4 grid gap-3"><p>{account.name}{account.active?'':' · inactive — stays inactive'}</p><input type="hidden" name="client" value={q.client}/><input type="hidden" name="account" value={account.id}/>
        <label htmlFor="reviewed-source-target" className="text-sm">Proposed future-order stock source</label><select id="reviewed-source-target" name="location" required defaultValue="" className="min-h-11 min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100"><option value="">Choose explicitly</option>{management.locations.filter(l=>l.id!==account.fulfillment_location_id).map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select>
        <button type="submit" className="min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950">Read exact source context</button><p className="text-sm text-slate-300">Read-only selection. No stock or source is changed by this step.</p>
       </form>:<p role="alert" className="mt-3 text-amber-200">The exact account or source choices are unavailable. No account or target is selected automatically.</p>}
      </section>
     </>}
    </>:<p role="alert" className="mt-5 text-amber-200">Choose an authorized business; no workspace is assumed.</p>}
  </div>
 </OperationsShell></FulfillmentIdentityProvider>;
}
