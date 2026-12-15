import Link from 'next/link';
import {redirect} from 'next/navigation';
import {randomUUID} from 'node:crypto';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {FulfillmentIdentityProvider} from '@/components/fulfillment-operations/identity';
import {BuyerAccountSetupForm} from '@/components/fulfillment-operations/buyer-account-setup-form';
import {getCustomerApprovalSession} from '@/lib/customer-portal/access-approval';
import {readBuyerSetupContext} from '@/lib/customer-portal/account-setup';
import {readBuyerSetupIntent,listBuyerSetupIntents} from '@/lib/customer-portal/setup-intents';
import {parseSetupIntentQuery,setupIntentUrl} from '@/lib/customer-portal/setup-intent-contracts';
import {readCustomerPortalManagement} from '@/lib/customer-portal/management';
import {listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {canSwitchFulfillmentWorkspaces} from '@/lib/fulfillment-access/client-capabilities';
import {readReceivingSetup} from '@/lib/fulfillment-inventory/receiving';
export const dynamic='force-dynamic';
export default async function BuyerSetupPage({searchParams}:{searchParams:Promise<Record<string,unknown>>}){
 const raw=await searchParams,q=parseSetupIntentQuery(raw),path=q?setupIntentUrl(q.client,q):'/fulfillment/buyers/setup';
 let session:Awaited<ReturnType<typeof getCustomerApprovalSession>>|null=null;try{session=await getCustomerApprovalSession();}catch{/* Safe GET return only. */}
 if(!session)redirect('/login?next='+encodeURIComponent(path));
 let userCode:string|null=null;try{const r=await session.client.rpc('read_my_fulfillment_user_code');if(!r.error&&typeof r.data==='string')userCode=r.data;}catch{/* Optional display code is never authority. */}
 const[workspaces,contexts]=await Promise.all([listFulfillmentWorkspaces().catch(()=>[]),listFulfillmentAccessContexts().catch(()=>({platform_admin:false,providers:[]}))]);
 const workspace=workspaces.find(w=>w.id===q?.client)??null;
 let context:Awaited<ReturnType<typeof readBuyerSetupContext>>|null=null,lookup:Awaited<ReturnType<typeof readBuyerSetupIntent>>|null=null;
 let listing:Awaited<ReturnType<typeof listBuyerSetupIntents>>|null=null,management:Awaited<ReturnType<typeof readCustomerPortalManagement>>|null=null;
 let sourceLocations:Array<{id:string;name:string}>=[];
 if(q?.request)try{lookup=await readBuyerSetupIntent(q.client,q.request);}catch{/* Busy/denied is not missing. */}
 else if(q?.location)try{context=await readBuyerSetupContext(q.client,q.location);}catch{/* The authenticated reader checks this exact owner, source and current actor. */}
 else if(q&&workspace){[listing,management]=await Promise.all([listBuyerSetupIntents(q.client,q.after).catch(()=>null),readCustomerPortalManagement(q.client).catch(()=>null)]);}
 else if(q)try{const receiving=await readReceivingSetup(q.client);sourceLocations=receiving.sources.map(s=>({id:s.location_id,name:s.name}));}catch{/* Source visibility never grants buyer-account authority. */}
 const entryRequest=context?randomUUID():'';
 return <FulfillmentIdentityProvider code={userCode}><OperationsShell email={session.user.email??''} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} workspace={workspace} workspaces={workspaces}>
  <div className="mx-auto max-w-3xl text-slate-100"><Link href={q?`/fulfillment/buyers?client=${q.client}`:'/fulfillment'} className="inline-block min-h-11 py-3 text-cyan-300 underline">Back to customer portal management</Link>
   <h1 className="mt-3 text-3xl font-semibold">Reviewed buyer account setup</h1><p className="mt-3 text-sm text-slate-300">Review exact terms, save the original draft for recovery, then confirm account creation separately. Customer login access remains a separate approval.</p>
   {!q?<section className="mt-5 grid gap-3">{Object.keys(raw).length?<p role="alert" className="text-amber-200">Invalid, duplicate or mixed setup fields. No account action was sent.</p>:null}<h2 className="text-lg font-semibold">Choose an authorized business explicitly</h2>{workspaces.map(w=><Link key={w.id} href={setupIntentUrl(w.id)} className="min-h-11 py-3 text-cyan-300 underline">{w.name}</Link>)}</section>:
    q.request?<section className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5">
     <p className="mb-4 text-sm text-amber-200">Original-request recovery. No replacement request key or editable new-account form is generated here.</p>
     <p className="mb-4 break-all text-sm">Original operation: {q.request}</p>
     <BuyerAccountSetupForm key={JSON.stringify([session.user.id,q.client,q.request])} context={lookup?.intent?.context??null} initialRequestId={q.request} initialIntent={lookup?.intent??null}
      unavailable={lookup?'No matching original draft is visible. This is not proof of failure; do not create a replacement account.':'Original setup evidence is unavailable or busy under your current identity. Keep the original draft locked.'}/>
     <a href={path} className="mt-3 inline-block min-h-11 py-3 text-cyan-300 underline">Recheck original setup evidence</a>
    </section>:q.location?<section className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5"><BuyerAccountSetupForm key={JSON.stringify([session.user.id,q.client,entryRequest])}
     context={context} initialRequestId={entryRequest} unavailable="Current approved pricing/source setup is unavailable or busy, or reviewed setup is not installed. Keep any earlier uncertain draft locked; no account creation is offered."/>
    </section>:workspace||sourceLocations.length?<>
     <section className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Find my saved setup drafts</h2>
      {listing?<><p className="mt-3 text-sm text-slate-300">Only this staff identity's drafts in this business. These historical rows are not current account, stock or payment authority.</p><div className="mt-4 grid gap-3">{listing.items.map(i=><Link key={i.id} href={setupIntentUrl(q.client,{request:i.request_id})} className="min-w-0 rounded-lg border border-slate-600 p-4 text-cyan-300 underline">{i.name} · {i.status}<span className="mt-1 block break-all text-xs text-slate-300">{i.created_at} · {i.request_id}</span></Link>)}</div>{!listing.items.length?<p className="mt-4 text-sm">No drafts visible on this page. This does not prove an unknown request failed.</p>:null}{listing.next_cursor?<Link className="inline-block min-h-11 py-3 text-cyan-300 underline" href={setupIntentUrl(q.client,{after:listing.next_cursor})}>Next draft page</Link>:null}</>:<p role="alert" className="mt-3 text-amber-200">Original draft discovery is unavailable. Reviewed setup may require separate database installation approval; no empty success is fabricated.</p>}
     </section>
     <section className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Start a separate new account review</h2><p className="mt-3 text-sm text-amber-200">If an earlier save is uncertain, recover that original draft above instead. Never use a new review to replace an uncertain account request.</p>
      {management||sourceLocations.length?<form method="get" action="/fulfillment/buyers/setup" aria-label="Choose buyer setup source" className="mt-4 grid gap-3"><input type="hidden" name="client" value={q.client}/><label htmlFor="buyer-setup-source" className="text-sm">Approved stock source</label><select id="buyer-setup-source" name="location" required defaultValue="" className="min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-100"><option value="">Choose exact source</option>{(management?.locations??sourceLocations).map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select><button disabled={!(management?.locations??sourceLocations).length} className="min-h-11 justify-self-start rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50">Read approved setup context</button></form>:<p role="alert" className="mt-3 text-amber-200">Current authorized stock-source selection is unavailable.</p>}
     </section>
    </>:<p role="alert" className="mt-5 text-amber-200">Choose an authorized business; no workspace is assumed.</p>}
  </div>
 </OperationsShell></FulfillmentIdentityProvider>;
}
