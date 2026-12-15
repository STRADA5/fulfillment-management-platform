import {ReceiptTraceabilityForm} from '@/components/fulfillment-operations/receipt-traceability-form';
import {receivingOwner} from '@/lib/fulfillment-inventory/receiving-owner';
import Link from "next/link";
import {randomUUID} from "node:crypto";
import {z} from "zod";
import {OperationsShell} from "@/components/fulfillment-operations/shell";
import {QualityReviewForm} from "@/components/fulfillment-operations/quality-review-form";
import {getFulfillmentSession,listFulfillmentWorkspaces} from "@/lib/fulfillment-operations/data";
import {listFulfillmentAccessContexts} from "@/lib/fulfillment-access/data";
import {canSwitchFulfillmentWorkspaces} from "@/lib/fulfillment-access/client-capabilities";
import {readReceivingSetup,ReceivingUnavailable} from "@/lib/fulfillment-inventory/receiving";
import {readQualityPreview,QualityUnavailable} from "@/lib/fulfillment-inventory/quality";
import {packLabel} from "@/lib/fulfillment-inventory/packs";
export const dynamic="force-dynamic";
export default async function QualityPage({searchParams}:{searchParams:Promise<{client?:string;location?:string;receipt?:string;traceRequest?:string;traceCheck?:string}>}) {
  const query=await searchParams;
  const [session,workspaces,contexts]=await Promise.all([getFulfillmentSession(),listFulfillmentWorkspaces(),listFulfillmentAccessContexts()]);
  const client=query.client&&z.uuid().safeParse(query.client).success?query.client:query.client?null:workspaces.length===1?workspaces[0].id:null;
  const {workspace,provider,ownerId}=receivingOwner(client,workspaces,contexts.providers);
  let custodian:string|null=null;
  let preview:Awaited<ReturnType<typeof readQualityPreview>>|null=null,sourceName="";
  let unavailable="Choose a saved receipt from receiving history to review its quality decision.";
  if(ownerId&&query.location&&query.receipt) {
    if(z.uuid().safeParse(query.location).success&&z.uuid().safeParse(query.receipt).success) {
      try {
        const setup=await readReceivingSetup(ownerId),source=setup.sources.find(item=>item.location_id===query.location);
        if(source) {custodian=source.custodian_provider_id;preview=await readQualityPreview(ownerId,source.location_id,source.custodian_provider_id,query.receipt);sourceName=`${source.name} (${source.code})`;}
        else unavailable="This source is not an authorized active receiving location. No quality review is available.";
      } catch(error) {
        if(!(error instanceof ReceivingUnavailable)&&!(error instanceof QualityUnavailable))throw error;
        unavailable=error.reason==="missing"?"Quality or receiving setup is not installed. Its separate database updates require owner approval.":error.reason==="denied"?
          "Quality review requires active stock and manager-location authority. A receiver assignment alone is not enough. No access is granted automatically.":"Quality review could not be verified. No release form is available; do not assume stock changed.";
      }
    } else unavailable="The receipt or source identifier is invalid. No review is available.";
  }
  const back=ownerId?`/fulfillment/receiving?client=${ownerId}${query.location&&z.uuid().safeParse(query.location).success?`&location=${query.location}#receipts`:""}`:"/fulfillment";
  return <OperationsShell providerWorkspace={provider??undefined} email={session.user.email??""} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} workspace={workspace} workspaces={workspaces}>
    <div className="mx-auto max-w-3xl text-slate-100"><Link href={back} className="text-sm text-cyan-300">← Saved receiving records</Link><h1 className="mt-3 text-3xl font-semibold">Manager quality review</h1>
      <p className="mt-3 text-sm text-slate-300">Review one complete quarantined receipt. Receiving, stock release and catalog publication are separate.</p>
      {!ownerId?<section className="mt-6"><h2 className="text-xl">Choose a business</h2><div className="mt-4 flex flex-wrap gap-3">{contexts.providers.filter(item=>item.status==='active'&&item.role==='provider_manager').map(item=><Link key={item.id} className="min-h-11 rounded-lg border border-slate-600 px-4 py-3" href={`/fulfillment/quality?client=${item.tenant_id}`}>{item.name} stock</Link>)}{workspaces.map(item=><Link key={item.id} className="min-h-11 rounded-lg border border-slate-600 px-4 py-3" href={`/fulfillment/quality?client=${item.id}`}>{item.name}</Link>)}</div></section>:
      !preview?<p role="alert" className="mt-6 rounded-xl border border-amber-500 p-5 text-amber-200">{unavailable}</p>:<>
        <section aria-label="Current quality stock view" className="mt-6 min-w-0 rounded-xl border border-slate-600 bg-slate-900 p-5">
          <h2 className="break-words text-xl font-semibold">{preview.sku} · {packLabel(preview.units_per_pack)}</h2><p className="mt-3">Original receipt: {preview.package_count} packages · {preview.item_count} items</p>
          <p className="mt-2 break-words text-sm">{sourceName} · {preview.custodian_provider_id?"Warehouse custody":"Business location"}<br/>Supplier lot: {preview.supplier_lot_number} · Reference: {preview.receiving_reference}</p>
          <p className="mt-2 text-sm">Manufactured: {preview.manufactured_at??"Unknown"} · Expires: {preview.expires_at??"Unknown"}</p>
          {preview.condition_notes?<p className="mt-2 break-words text-sm">Receiving condition notes: {preview.condition_notes}</p>:null}
          <p className="mt-3 text-sm text-cyan-200">Current read: batch {preview.current_batch_status}; available {preview.current_batch_quantity_available} packages; exact source quantity {preview.current_source_quantity}.</p>
          <p className="mt-2 text-xs text-slate-400">These are verified read-time values, not a promise of future availability or an automated quality approval.</p>
        </section>
        <ReceiptTraceabilityForm owner={ownerId!} location={preview.location_id} custodian={custodian} receipt={preview.receipt_id} request={z.uuid().safeParse(query.traceRequest).data} check={query.traceCheck}/>
        <section className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-5 sm:p-6"><QualityReviewForm key={ownerId+":"+preview.receipt_id} preview={preview} initialRequestId={randomUUID()} today={new Date().toISOString().slice(0,10)}/></section>
      </>}
    </div>
  </OperationsShell>;
}
