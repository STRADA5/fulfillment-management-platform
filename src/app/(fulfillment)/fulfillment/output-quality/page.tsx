import Link from "next/link";
import {randomUUID} from "node:crypto";
import {z} from "zod";
import {OperationsShell} from "@/components/fulfillment-operations/shell";
import {OutputQualityReviewForm} from "@/components/fulfillment-operations/output-quality-review-form";
import {getFulfillmentSession,listFulfillmentWorkspaces} from "@/lib/fulfillment-operations/data";
import {listFulfillmentAccessContexts} from "@/lib/fulfillment-access/data";
import {canSwitchFulfillmentWorkspaces} from "@/lib/fulfillment-access/client-capabilities";
import {readReceivingSetup,ReceivingUnavailable} from "@/lib/fulfillment-inventory/receiving";
import {readOutputQuality,listOutputQuality} from "@/lib/fulfillment-inventory/output-quality";
import {QualityUnavailable} from "@/lib/fulfillment-inventory/quality";
import {packLabel} from "@/lib/fulfillment-inventory/packs";
export const dynamic="force-dynamic";
type Query={client?:string;location?:string;batch?:string;before?:string;beforeBatch?:string};
export default async function OutputQualityPage({searchParams}:{searchParams:Promise<Query>}) {
  const query=await searchParams;
  const [session,workspaces,contexts]=await Promise.all([getFulfillmentSession(),listFulfillmentWorkspaces(),listFulfillmentAccessContexts()]);
  const client=query.client&&z.uuid().safeParse(query.client).success?query.client:query.client?null:workspaces.length===1?workspaces[0].id:null;
  const workspace=workspaces.find(item=>item.id===client)??null;
  let setup:Awaited<ReturnType<typeof readReceivingSetup>>|null=null,list:Awaited<ReturnType<typeof listOutputQuality>>|null=null;
  let preview:Awaited<ReturnType<typeof readOutputQuality>>|null=null,error="";
  if(workspace)try {
    setup=await readReceivingSetup(workspace.id);
    if(query.location) {
      const source=setup.sources.find(item=>item.location_id===query.location);
      if(!source)error="Choose an authorized active source. No review is available for that location.";
      else if(Boolean(query.before)!==Boolean(query.beforeBatch)||query.before&&(!z.iso.datetime({offset:true}).safeParse(query.before).success||!z.uuid().safeParse(query.beforeBatch).success))error="The queue cursor is invalid. Choose the source again.";
      else {
        list=await listOutputQuality(workspace.id,source.location_id,source.custodian_provider_id,query.before&&query.beforeBatch?{time:query.before,batch:query.beforeBatch}:undefined);
        if(query.batch) {
          if(!z.uuid().safeParse(query.batch).success)error="The output identifier is invalid.";
          else preview=await readOutputQuality(workspace.id,source.location_id,source.custodian_provider_id,query.batch);
        }
      }
    }
  }catch(caught) {
    if(!(caught instanceof QualityUnavailable)&&!(caught instanceof ReceivingUnavailable))throw caught;
    error=caught.reason==="missing"?"Repack output quality is not installed. Its separate hosted database update requires owner approval.":caught.reason==="denied"?
      "This review requires active stock and manager-location authority. A receiver assignment alone is not enough. No access is granted automatically.":"The quality queue could not be verified. No release is confirmed.";
    list=null;preview=null;
  }
  const base=workspace?`/fulfillment/output-quality?client=${workspace.id}`:"/fulfillment/output-quality";
  const last=list?.items.at(-1);
  const currentRestriction=preview?.review?.decision==="release"&&(preview.blockers.some(reason=>[
    "parent_safety_changed_since_conversion","parent_currently_restricted","incomplete_parent_safety_history","output_expiry_unavailable","product_pack_unavailable",
  ].includes(reason))||["held","recalled","expired"].includes(preview.output.current_status));
  return <OperationsShell email={session.user.email??""} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} workspace={workspace} workspaces={workspaces}>
    <div className="mx-auto max-w-4xl text-slate-100"><h1 className="text-3xl font-semibold">Repack output quality</h1>
      <p className="mt-3 text-sm text-slate-300">Inspect the finished packages before opening them for customer purchases. This does not publish a catalog, approve pricing, collect payment or confirm packing.</p>
      {!workspace?<section className="mt-6"><h2 className="text-xl">Choose a business</h2><div className="mt-4 flex flex-wrap gap-3">{workspaces.map(item=><Link key={item.id} className="min-h-11 rounded-lg border border-slate-600 px-4 py-3" href={`/fulfillment/output-quality?client=${item.id}`}>{item.name}</Link>)}</div></section>:null}
      {setup?<section className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-lg font-semibold">1. Choose the physical source</h2>
        <div className="mt-3 flex flex-wrap gap-3">{setup.sources.map(source=><Link key={source.location_id} aria-current={query.location===source.location_id?"page":undefined} className="min-h-11 rounded-lg border border-slate-600 px-4 py-3 text-sm text-cyan-300" href={`${base}&location=${source.location_id}`}>{source.name} ({source.code})</Link>)}</div>
        {!setup.sources.length?<p className="mt-3 text-amber-200">No active receiving sources are assigned. No source or permission will be created automatically.</p>:null}</section>:null}
      {error?<p role="alert" className="mt-6 rounded-xl border border-amber-500 p-5 text-amber-200">{error}</p>:null}
      {list?<details open={!preview} className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-5"><summary className="min-h-11 cursor-pointer text-xl font-semibold">2. Choose a repacked lot{preview?" — change selection":""}</summary><section aria-label="Repack output queue">
        <p className="mt-2 text-sm text-slate-400">Up to 50 newest output lots per page. A listing is not an approval to release.</p>
        {!list.items.length?<p className="mt-4">No repacked output lots on this page.</p>:<ul className="mt-4 grid gap-3">{list.items.map(item=><li key={item.batch_id}><Link className="block min-h-11 break-words rounded-lg border border-slate-600 p-4 text-cyan-200" href={`${base}&location=${list.location_id}&batch=${item.batch_id}`}>
          <span className="font-semibold">{item.sku} · {item.package_count} × {packLabel(item.units_per_pack)}</span><span className="mt-1 block text-sm text-slate-300">{item.operation_reference} · {item.status} · {item.review_decision?`Recorded ${item.review_decision}`:"Not reviewed"}</span><span className="mt-1 block break-all text-xs text-slate-400">Lot {item.batch_id}</span></Link></li>)}</ul>}
        {list.has_more&&last?<Link className="mt-4 inline-block min-h-11 py-3 text-cyan-300 underline" href={`${base}&location=${list.location_id}&before=${encodeURIComponent(last.created_at)}&beforeBatch=${last.batch_id}`}>Older output lots</Link>:null}</section></details>:null}
      {preview?<><section aria-label="Current repack quality view" className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-5">
        <h2 className="break-words text-xl font-semibold">{preview.output.sku} · {packLabel(preview.output.units_per_pack)}</h2>
        <p className="mt-3">Produced: {preview.output.package_count} packages · {preview.output.item_count} items</p>
        <p className="mt-2 text-sm">Current output: {preview.output.current_status}; {preview.output.current_quantity_available} packages available. Expires: {preview.output.expires_at??"Unknown"}.</p>
        <p className="mt-2 break-words text-sm">Parent {preview.parent.sku} · Supplier lot {preview.parent.supplier_lot_number} · Current parent status {preview.parent.current_status}</p>
        <p className="mt-2 text-xs text-slate-400">Safety generation {preview.parent_generation}. Values above are read-time stock; saved decisions are historical.</p>
        {currentRestriction?<p role="alert" className="mt-4 rounded-lg border border-amber-500 p-4 text-sm text-amber-200">A restriction now affects these goods. The earlier release does not clear the current hold, recall or changed safety history. Do not pack or ship them; a separate authorized resolution is required.</p>:null}
        {preview.blockers.length&&!preview.review?<div className="mt-4 rounded-lg border border-amber-600 p-4 text-sm text-amber-200"><p>Release is blocked. These safety gates need a separate supported resolution:</p><ul className="mt-2 list-inside list-disc">{preview.blockers.map(reason=><li key={reason}>{reason.replaceAll("_"," ")}</li>)}</ul></div>:null}
      </section><section className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-5 sm:p-6"><OutputQualityReviewForm key={workspace?.id+":"+preview.output.batch_id} preview={preview} initialRequestId={randomUUID()} today={new Date().toISOString().slice(0,10)}/></section></>:null}
    </div>
  </OperationsShell>;
}
