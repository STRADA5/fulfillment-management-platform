import Link from 'next/link';
import {redirect} from 'next/navigation';
import {randomUUID} from 'node:crypto';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {FulfillmentIdentityProvider} from '@/components/fulfillment-operations/identity';
import {BuyerPortalSettingsForm,BuyerPortalSettingsSavedView} from '@/components/fulfillment-operations/buyer-portal-settings-form';
import {getCustomerApprovalSession} from '@/lib/customer-portal/access-approval';
import {readBuyerPortalSettingsContext,readBuyerPortalSettings} from '@/lib/customer-portal/portal-settings';
import {readBuyerPortalIntent,listBuyerPortalIntents} from '@/lib/customer-portal/portal-intents';
import {parsePortalIntentQuery,portalIntentUrl} from '@/lib/customer-portal/portal-intent-contracts';
import {listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {canSwitchFulfillmentWorkspaces} from '@/lib/fulfillment-access/client-capabilities';
export const dynamic='force-dynamic';
export default async function BuyerPortalSettingsPage({searchParams}:{searchParams:Promise<Record<string,unknown>>}){
 const raw=await searchParams,q=parsePortalIntentQuery(raw),path=q?portalIntentUrl(q.client,q):'/fulfillment/buyers/portal';
 let session:Awaited<ReturnType<typeof getCustomerApprovalSession>>|null=null;try{session=await getCustomerApprovalSession();}catch{/* Safe GET return only. */}
 if(!session)redirect('/login?next='+encodeURIComponent(path));
 let userCode:string|null=null;try{const r=await session.client.rpc('read_my_fulfillment_user_code');if(!r.error&&typeof r.data==='string')userCode=r.data;}catch{/* Optional display is not authority. */}
 const[workspaces,contexts]=await Promise.all([listFulfillmentWorkspaces().catch(()=>[]),listFulfillmentAccessContexts().catch(()=>({platform_admin:false,providers:[]}))]);
 const workspace=workspaces.find(w=>w.id===q?.client)??null;
 let context:Awaited<ReturnType<typeof readBuyerPortalSettingsContext>>|null=null,lookup:Awaited<ReturnType<typeof readBuyerPortalIntent>>|null=null;
 let listing:Awaited<ReturnType<typeof listBuyerPortalIntents>>|null=null,legacy:Awaited<ReturnType<typeof readBuyerPortalSettings>>|null=null;
 const entryRequest=q?.review?randomUUID():'';
 if(q?.request){
  lookup=await readBuyerPortalIntent(q.client,q.request).catch(()=>null);
  if(!lookup?.intent)legacy=await readBuyerPortalSettings(q.client,q.request).catch(()=>null);
 }else if(q?.review){
  const[c,probe]=await Promise.all([readBuyerPortalSettingsContext(q.client).catch(()=>null),readBuyerPortalIntent(q.client,entryRequest).catch(()=>null)]);
  if(c&&probe&&!probe.intent&&c.owner_tenant_id===q.client&&probe.owner_tenant_id===q.client&&c.reviewing_actor_id===session.user.id&&probe.actor_user_id===session.user.id)context=c;
 }else if(q)listing=await listBuyerPortalIntents(q.client,q.after).catch(()=>null);
 const activeRequest=q?.request??entryRequest;
 return <FulfillmentIdentityProvider code={userCode}><OperationsShell email={session.user.email??''} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} workspace={workspace} workspaces={workspaces}>
  <div className="mx-auto max-w-3xl text-slate-100"><Link href={q?`/fulfillment/buyers?client=${q.client}`:'/fulfillment'} className="inline-block min-h-11 py-3 text-cyan-300 underline">Back to customer portal management</Link>
   <h1 className="mt-3 text-3xl font-semibold">Reviewed portal settings</h1><p className="mt-3 text-sm text-slate-300">Review the exact business, code, name and availability. Save an original draft for recovery, then confirm the portal change separately. Customer access and pricing approval stay separate.</p>
   {!q?<section className="mt-5 grid gap-3">{Object.keys(raw).length?<p role="alert" className="text-amber-200">Invalid, duplicate or mixed portal fields. No portal action was sent.</p>:null}<h2 className="text-lg font-semibold">Choose an authorized business explicitly</h2>{workspaces.map(w=><Link key={w.id} href={portalIntentUrl(w.id)} className="min-h-11 py-3 text-cyan-300 underline">{w.name}</Link>)}</section>:
    q.request||q.review?<section key="portal-editor" className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5">
     {q.request?<><p className="mb-4 text-sm text-amber-200">Original portal-request recovery. No replacement key or new portal editor is generated here.</p><p className="mb-4 break-all text-sm">Original operation: {q.request}</p></>:null}
     {legacy?.event?<BuyerPortalSettingsSavedView saved={legacy.event.result}/>:<BuyerPortalSettingsForm key={JSON.stringify([session.user.id,q.client,activeRequest])}
      context={lookup?.intent?.context??context} initialRequestId={activeRequest} initialIntent={lookup?.intent??null}
       unavailable={q.request?(lookup?'No matching original portal draft or saved evidence is visible. Missing evidence is not proof of failure; do not create a replacement.':'Original portal evidence is unavailable or busy under your current identity. Keep the original request locked.'):'Reviewed portal settings are unavailable, busy or not installed. Separate database installation approval may be required; no portal editor is offered.'}/>}
     {q.request?<a href={path} className="mt-3 inline-block min-h-11 py-3 text-cyan-300 underline">Recheck original portal evidence</a>:null}
    </section>:listing?<>
     <section className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Find my saved portal drafts</h2>
      {listing?<><p className="mt-3 text-sm text-slate-300">Only this staff identity's registered drafts in this business. Historical rows do not prove current portal, pricing or customer eligibility.</p><div className="mt-4 grid gap-3">{listing.items.map(i=><Link key={i.id} href={portalIntentUrl(q.client,{request:i.request_id})} className="min-w-0 rounded-lg border border-slate-600 p-4 text-cyan-300 underline">{i.name} · {i.status}<span className="mt-1 block break-all text-xs text-slate-300">{i.created_at} · {i.request_id}</span></Link>)}</div>{!listing.items.length?<p className="mt-4 text-sm">No registered portal drafts visible on this page. This does not prove an unknown operation failed.</p>:null}{listing.next_cursor?<Link className="inline-block min-h-11 py-3 text-cyan-300 underline" href={portalIntentUrl(q.client,{after:listing.next_cursor})}>Next portal draft page</Link>:null}</>:<p role="alert" className="mt-3 text-amber-200">Original portal draft discovery is unavailable. Reviewed settings may need separate installation approval; no empty success is fabricated.</p>}
     </section>
     <section className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Start a separate new portal review</h2><p className="mt-3 text-sm text-amber-200">If an earlier change is uncertain, recover that original request instead of creating a replacement.</p>
      <Link className="inline-block min-h-11 py-3 text-cyan-300 underline" href={portalIntentUrl(q.client,{review:'new'})}>Read current portal context for review</Link>
     </section>
    </>:<p role="alert" className="mt-5 text-amber-200">Choose an authorized business; no workspace is assumed.</p>}
  </div>
 </OperationsShell></FulfillmentIdentityProvider>;
}
