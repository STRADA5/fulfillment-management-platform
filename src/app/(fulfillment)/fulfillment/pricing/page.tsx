import Link from 'next/link';
import {z} from 'zod';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {getFulfillmentAccessSession,listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {canSwitchFulfillmentWorkspaces} from '@/lib/fulfillment-access/client-capabilities';
import {PricingWorksheetUnavailable,readPricingWorksheet,readPricingCostReceipt,listPricingWorksheetOwners} from '@/lib/fulfillment-pricing/data';
import {PricingWorksheetForm} from '@/components/fulfillment-pricing/worksheet';
import {WorkspaceText} from '@/components/localization/workspace-language';
export default async function PricingPage({searchParams}:{searchParams:Promise<{owner?:string;request?:string}>}){
 const q=await searchParams,[session,contexts,workspaces]=await Promise.all([getFulfillmentAccessSession(),listFulfillmentAccessContexts(),listFulfillmentWorkspaces()]);
 let owners:Array<{owner_tenant_id:string;name:string}>=[];
 try{owners=await listPricingWorksheetOwners();}catch{/* The guarded read below supplies the installation/access message. */}
 const owner=z.uuid().safeParse(q.owner).success?q.owner:owners[0]?.owner_tenant_id??contexts.providers.find(p=>p.role==='provider_manager'&&p.status==='active')?.tenant_id;
 let data=null,recovered=null,message='Choose an authorized supplier price sheet.',unresolved=false;
 if(owner)try{
  data=await readPricingWorksheet(owner);
  if(q.request){if(!z.uuid().safeParse(q.request).success)throw new PricingWorksheetUnavailable('unavailable');
   recovered=await readPricingCostReceipt(owner,q.request);unresolved=!recovered;}
 }catch(error){message=error instanceof PricingWorksheetUnavailable&&error.reason==='missing'?'The pricing worksheet is not installed yet.':
  'This price sheet could not be loaded. Check your access and refresh.';data=null;}
 return <OperationsShell canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} email={session.user.email??''} platformAdmin={contexts.platform_admin} workspace={null} workspaces={workspaces}>
  <div className="mx-auto max-w-6xl text-slate-100"><Link href="/fulfillment" className="text-sm text-cyan-300"><WorkspaceText text="Back to dashboard"/></Link>
   <h1 className="mt-3 text-3xl font-semibold"><WorkspaceText text="Price worksheet"/></h1>
   {data?.can_edit_costs?<section className="mt-4 rounded-xl border border-cyan-700 bg-slate-900 p-4"><p className="text-sm text-slate-300">This source worksheet saves drafts. To change current costs and selling prices for future invoices, use the company price editor.</p><Link href={`/fulfillment/prices?client=${data.owner_tenant_id}#company-price-editor`} className="inline-block min-h-11 py-3 text-cyan-200 underline"><WorkspaceText text="Edit selling prices and costs"/></Link></section>:null}
   {owners.length>1?<nav className="mt-4 flex flex-wrap gap-3">{owners.map(sheet=><Link key={sheet.owner_tenant_id} className="min-h-11 rounded-lg border border-slate-600 px-4 py-3 text-cyan-300" href={`/fulfillment/pricing?owner=${sheet.owner_tenant_id}`}>{sheet.name}</Link>)}</nav>:null}
   {data?<PricingWorksheetForm key={`${session.user.id}:${data.owner_tenant_id}`} data={data} recovered={recovered} unresolved={unresolved} recoveryRequest={q.request}/>:
    <section role="alert" className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-5"><WorkspaceText text={message}/></section>}
  </div></OperationsShell>;
}
