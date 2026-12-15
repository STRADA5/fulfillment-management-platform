import {receivingOwner} from '@/lib/fulfillment-inventory/receiving-owner';
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { OperationsShell } from "@/components/fulfillment-operations/shell";
import { ReceivingForm } from "@/components/fulfillment-operations/receiving-form";
import { getFulfillmentSession,listFulfillmentWorkspaces } from "@/lib/fulfillment-operations/data";
import { listFulfillmentAccessContexts } from "@/lib/fulfillment-access/data";
import { canSwitchFulfillmentWorkspaces } from "@/lib/fulfillment-access/client-capabilities";
import { readReceivingSetup,readReceivingReceipts,ReceivingUnavailable } from "@/lib/fulfillment-inventory/receiving";
import { packLabel } from "@/lib/fulfillment-inventory/packs";
export const dynamic="force-dynamic";
export default async function ReceivingPage({searchParams}:{searchParams:Promise<{client?:string;page?:string;location?:string;receiptsPage?:string}>}) {
  const query=await searchParams;
  const [session,workspaces,contexts]=await Promise.all([getFulfillmentSession(),listFulfillmentWorkspaces(),listFulfillmentAccessContexts()]);
  const client=query.client&&z.uuid().safeParse(query.client).success?query.client:query.client?null:workspaces.length===1?workspaces[0].id:null;
  const {workspace,provider,ownerId}=receivingOwner(client,workspaces,contexts.providers);
  const page=query.page===undefined?1:/^[1-9]\d{0,6}$/.test(query.page)?Number(query.page):0;
  let setup:Awaited<ReturnType<typeof readReceivingSetup>>|null=null;
  let unavailable="Receiving is unavailable. No receipt has been saved.";
  if(ownerId&&page>0&&page<=1000000) {
    try {setup=await readReceivingSetup(ownerId,page);}
    catch(error) {if(!(error instanceof ReceivingUnavailable))throw error;
      unavailable=error.reason==="missing"?"Receiving setup is not installed. Separate database approval is required.":error.reason==="denied"?
        "Active stock and receiving-location permissions are required. No access is granted automatically.":error.reason==="limit"?
        "More than 100 receiving locations are authorized. A narrower location selector is required before receiving here.":unavailable;}
  } else if(ownerId) unavailable="Choose a valid SKU-list page. No receipt has been saved.";
  const selectedSource=setup?.sources.find(item=>item.location_id===query.location);
  const receiptsPage=query.receiptsPage===undefined?1:/^[1-9]\d{0,6}$/.test(query.receiptsPage)?Number(query.receiptsPage):0;
  let receipts:Awaited<ReturnType<typeof readReceivingReceipts>>|null=null;
  if(ownerId&&selectedSource&&receiptsPage>0&&receiptsPage<=1000000) {
    try {receipts=await readReceivingReceipts(ownerId,selectedSource.location_id,selectedSource.custodian_provider_id,receiptsPage);}
    catch(error){if(!(error instanceof ReceivingUnavailable))throw error;}
  }
  return <OperationsShell providerWorkspace={provider??undefined} email={session.user.email??""} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} workspace={workspace} workspaces={workspaces}>
    <div className="mx-auto max-w-3xl text-slate-100"><Link href={ownerId?`/fulfillment/products?client=${ownerId}`:"/fulfillment"} className="text-sm text-cyan-300">← Products and SKUs</Link>
      <h1 className="mt-3 text-3xl font-semibold">Receive inventory</h1><p className="mt-3 text-sm text-slate-300">Record packages and supplier lots for quality review. Stock release and packing are separate.</p>
      {!ownerId?<section className="mt-6"><h2 className="text-xl">Choose a business</h2><div className="mt-4 flex flex-wrap gap-3">{contexts.providers.filter(item=>item.status==='active'&&item.role==='provider_manager').map(item=><Link key={item.id} className="min-h-11 rounded-lg border border-slate-600 px-4 py-3" href={`/fulfillment/receiving?client=${item.tenant_id}`}>{item.name} stock</Link>)}{workspaces.map(item=><Link key={item.id} className="min-h-11 rounded-lg border border-slate-600 px-4 py-3" href={`/fulfillment/receiving?client=${item.id}`}>{item.name}</Link>)}</div></section>:
      !setup?<p role="alert" className="mt-6 rounded-xl border border-amber-500 p-5 text-amber-200">{unavailable}</p>:<>
        {!setup.sources.length?<p role="alert" className="mt-6 rounded-xl border border-amber-500 p-5">No authorized active receiving location. Request an explicitly approved location assignment; none will be created automatically.</p>:
        !setup.packs.length?<p className="mt-6">No registered pack SKUs on this page. Create a hidden product draft or choose another SKU page first.</p>:
        <section className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-5 sm:p-6"><ReceivingForm key={ownerId+":"+page} setup={setup} initialRequestId={randomUUID()}/></section>}
        <nav aria-label="Receiving SKU pages" className="mt-5 flex flex-wrap gap-5 text-sm text-cyan-300">{page>1?<Link href={`/fulfillment/receiving?client=${ownerId}&page=${page-1}`}>Previous SKU page</Link>:null}<span className="text-slate-400">Page {page} · {setup.total} pack SKUs</span>{page*50<setup.total?<Link href={`/fulfillment/receiving?client=${ownerId}&page=${page+1}`}>Next SKU page</Link>:null}</nav>
        <section id="receipts" aria-label="Saved receiving records" className="mt-8"><h2 className="text-xl font-semibold">Review saved receipts</h2>
          <p className="mt-2 text-sm text-slate-300">Choose a location to review its saved history. Original package counts are not current sellable balances.</p>
          <form method="get" className="mt-4 flex flex-wrap gap-3"><input type="hidden" name="client" value={ownerId}/><label className="grid min-w-0 gap-1 text-sm">Receipt location<select name="location" required defaultValue={selectedSource?.location_id??""} className="min-h-11 max-w-full rounded-lg border border-slate-600 bg-slate-900 px-3"><option value="">Choose location</option>{setup.sources.map(item=><option key={item.location_id} value={item.location_id}>{item.name} ({item.code})</option>)}</select></label><button type="submit" className="min-h-11 self-end rounded-lg border border-slate-600 px-4">Show receipts</button></form>
          {query.location&&!receipts?<p role="alert" className="mt-4 text-amber-200">Receipt history could not be verified for this location and page. Do not receive the same delivery line again.</p>:null}
          {receipts?<div className="mt-4 grid gap-4">{!receipts.receipts.length?<p>No saved receipts on this page.</p>:receipts.receipts.map(item=><article key={item.receipt_id} className="min-w-0 rounded-xl border border-slate-600 bg-slate-900 p-5"><h3 className="break-words font-semibold">{item.receiving_reference}</h3><p className="mt-2 break-words text-sm">{item.package_count} × {packLabel(item.units_per_pack)} · {item.sku} · {item.item_count} items received</p><p className="mt-2 break-words text-sm">Supplier lot: {item.supplier_lot_number} · Expires: {item.expires_at??"Unknown"}</p><p className="mt-2 text-sm">Current batch status: {item.current_batch_status} · Current batch available: {item.current_quantity_available} packages</p><p className="mt-2 break-all text-xs text-slate-400">Receipt {item.receipt_id} · Operator {item.actor_user_id} · {item.received_at}</p><Link className="mt-3 inline-block min-h-11 py-3 text-sm text-cyan-300 underline" href={`/fulfillment/quality?client=${ownerId}&location=${selectedSource?.location_id}&receipt=${item.receipt_id}`}>Manager quality review</Link></article>)}
            <nav aria-label="Receipt history pages" className="flex flex-wrap gap-4 text-sm text-cyan-300">{receiptsPage>1?<Link href={`/fulfillment/receiving?client=${ownerId}&location=${selectedSource?.location_id}&receiptsPage=${receiptsPage-1}#receipts`}>Previous receipt page</Link>:null}<span>Page {receiptsPage}</span>{receipts.receipts.length===50?<Link href={`/fulfillment/receiving?client=${ownerId}&location=${selectedSource?.location_id}&receiptsPage=${receiptsPage+1}#receipts`}>Next receipt page</Link>:null}</nav>
          </div>:null}
        </section>
      </>}
    </div>
  </OperationsShell>;
}
