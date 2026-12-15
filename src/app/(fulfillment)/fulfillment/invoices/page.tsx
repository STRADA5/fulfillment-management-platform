import Link from 'next/link';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {getFulfillmentAccessSession,listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {isClientWorkspaceView} from '@/lib/fulfillment-access/client-capabilities';
import {listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {readSharedPosCatalog} from '@/lib/fulfillment-pos/shared-sales-data';
import {SharedSaleForm} from '@/components/fulfillment-pos/shared-sale-form';
import {SharedSalesList} from '@/components/fulfillment-pos/shared-sales-list';
import {readSharedPosSale} from '@/lib/fulfillment-pos/shared-sales-data';
import {z} from 'zod';

export const dynamic='force-dynamic';

export default async function InvoicesPage({searchParams}:{searchParams:Promise<{client?:string;new?:string;revision?:string}>}){
  const [query,session,contexts,workspaces]=await Promise.all([searchParams,getFulfillmentAccessSession(),listFulfillmentAccessContexts(),listFulfillmentWorkspaces()]);
  const choices=[...new Map([...contexts.providers.filter(p=>p.status==='active'&&p.role==='provider_manager').map(p=>({id:p.tenant_id,name:p.name})),...workspaces].map(c=>[c.id,c])).values()];
  const current=choices.find(c=>c.id===query.client);
  const provider=contexts.providers.find(p=>p.tenant_id===current?.id);
  const workspace=workspaces.find(w=>w.id===current?.id)??null;
  const catalog=current?await readSharedPosCatalog(current.id):null;
  const revisionId=query.revision&&z.uuid().safeParse(query.revision).success?query.revision:null;
  const revision=current&&query.new==='1'&&revisionId?await readSharedPosSale(current.id,revisionId):null;
  return <OperationsShell providerWorkspace={provider} clientView={isClientWorkspaceView(contexts,current?.id)} email={session.user.email??''} workspace={workspace} workspaces={workspaces} platformAdmin={contexts.platform_admin}>
    <main className="mx-auto min-w-0 max-w-5xl text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div><h1 className="text-3xl font-semibold">Invoices</h1><p className="mt-3 text-slate-300">Create a regular invoice from the approved inventory catalog. The same product, price, stock, tax, and hold checks used by POS apply here.</p></div>
        {current?<Link className="inline-flex min-h-11 items-center rounded-lg border border-slate-600 px-4 text-cyan-200" href={`/fulfillment/invoices?client=${current.id}${query.new?'':'&new=1'}`}>{query.new?'Invoice history':'Create invoice'}</Link>:null}
      </div>
      {!current ? <nav className="mt-6 flex flex-wrap gap-3">{choices.map(c=><Link key={c.id} className="min-h-11 rounded-lg border border-slate-600 p-3 text-cyan-200" href={`/fulfillment/invoices?client=${c.id}`}>{c.name}</Link>)}</nav> : query.new ? <>
        {catalog ? <>
          <SharedSaleForm catalog={catalog} actor={session.user.id} initial={revision}/>
          {revisionId&&!revision ? <p role="alert" className="mt-4 rounded-lg border border-amber-700 p-4 text-amber-200">The original invoice could not be verified for this company, so no revision was loaded.</p> : null}
        </> : <p role="alert" className="mt-6 rounded-xl border border-amber-700 p-5">The approved inventory catalog could not be verified. No invoice was created.</p>}
      </> : <>
        <SharedSalesList clientId={current.id}/>
        <p className="mt-5 text-sm text-slate-300">Accepted quote invoices remain in Quotes. Historical special-invoice records are preserved and are no longer offered as a new invoice type.</p>
        <Link className="mt-3 inline-flex min-h-11 items-center text-cyan-200 underline" href={`/fulfillment/invoices?client=${current.id}&new=1`}>Create regular invoice</Link>
      </>}
    </main>
  </OperationsShell>;
}

