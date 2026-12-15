import Link from "next/link";
import {randomUUID} from "node:crypto";
import {z} from "zod";
import {OperationsShell} from "@/components/fulfillment-operations/shell";
import {RepackWorkForm} from "@/components/fulfillment-operations/repack-work-form";
import {getFulfillmentSession,listFulfillmentWorkspaces} from "@/lib/fulfillment-operations/data";
import {listFulfillmentAccessContexts} from "@/lib/fulfillment-access/data";
import {canSwitchFulfillmentWorkspaces} from "@/lib/fulfillment-access/client-capabilities";
import {readReceivingSetup,ReceivingUnavailable} from "@/lib/fulfillment-inventory/receiving";
import {listRepackWork,readRepackWork,RepackWorkUnavailable} from "@/lib/fulfillment-inventory/repack-work";
import {packLabel} from "@/lib/fulfillment-inventory/packs";
export const dynamic="force-dynamic";
type Query={client?:string;location?:string;work?:string;before?:string;beforeId?:string};
function evidenceText(evidence:Record<string,unknown>) {
 const data=evidence.report??evidence.review??evidence.input;if(!data||typeof data!=="object")return null;
 const value=data as Record<string,unknown>,ref=value.incident_reference??value.inspection_reference??value.operation_reference;
 return <p className="mt-2 whitespace-pre-wrap break-words text-sm">{typeof ref==="string"?`Reference: ${ref.slice(0,120)}`:""}{typeof value.notes==="string"?`\n${value.notes.slice(0,2000)}`:""}</p>;
}
export default async function RepackWorkPage({searchParams}:{searchParams:Promise<Query>}) {
 const query=await searchParams;
 const [session,workspaces,contexts]=await Promise.all([getFulfillmentSession(),listFulfillmentWorkspaces(),listFulfillmentAccessContexts()]);
 const client=query.client&&z.uuid().safeParse(query.client).success?query.client:query.client?null:workspaces.length===1?workspaces[0].id:null;
 const workspace=workspaces.find(w=>w.id===client)??null;
 let setup:Awaited<ReturnType<typeof readReceivingSetup>>|null=null,list:Awaited<ReturnType<typeof listRepackWork>>|null=null,work:Awaited<ReturnType<typeof readRepackWork>>|null=null,error="";
 if(workspace)try{
  setup=await readReceivingSetup(workspace.id);
  if(query.location) {
   const source=setup.sources.find(s=>s.location_id===query.location);
   if(!source)error="Choose an existing authorized source. No work can be reviewed at that location.";
   else if(Boolean(query.before)!==Boolean(query.beforeId)||query.before&&(!z.iso.datetime({offset:true}).safeParse(query.before).success||!z.uuid().safeParse(query.beforeId).success))error="Invalid work cursor. Choose the source again.";
   else {
    list=await listRepackWork(workspace.id,source.location_id,source.custodian_provider_id,query.before&&query.beforeId?{time:query.before,id:query.beforeId}:undefined);
    if(query.work){if(!z.uuid().safeParse(query.work).success)error="The work identifier is invalid.";else work=await readRepackWork(workspace.id,source.location_id,source.custodian_provider_id,query.work);}
   }
  }
 }catch(caught){
  if(!(caught instanceof RepackWorkUnavailable)&&!(caught instanceof ReceivingUnavailable))throw caught;
  error=caught.reason==="missing"?"Repack work setup is not installed. Its hosted database updates require separate owner approval.":caught.reason==="denied"?
   "Active stock and manager-location authority are required. A receiver assignment alone is not enough. No permission is granted automatically.":"The work queue or history could not be verified. No completion or cancellation form is available.";
  list=null;work=null;
 }
 const base=workspace?`/fulfillment/repack-work?client=${workspace.id}`:"/fulfillment/repack-work";
 return <OperationsShell email={session.user.email??""} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} workspace={workspace} workspaces={workspaces}>
  <div className="mx-auto max-w-4xl text-slate-100"><h1 className="text-3xl font-semibold">Held repack work</h1>
   <p className="mt-3 text-sm text-slate-300">Find an existing protected job, count its finished packages, or record a problem. This screen does not create a new work hold; do not open goods without a saved staging hold.</p>
   <Link href={workspace?`/fulfillment/repack-stage?client=${workspace.id}`:'/fulfillment/repack-stage'} className="mt-3 inline-block min-h-11 py-3 text-cyan-300 underline">Plan and hold new repack work</Link>
   {!workspace?<section className="mt-6"><h2 className="text-xl">Choose a business</h2><div className="mt-3 flex flex-wrap gap-3">{workspaces.map(w=><Link key={w.id} className="min-h-11 rounded-lg border border-slate-600 px-4 py-3" href={`/fulfillment/repack-work?client=${w.id}`}>{w.name}</Link>)}</div></section>:null}
   {setup?<section className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-lg font-semibold">1. Choose the physical source</h2><div className="mt-3 flex flex-wrap gap-3">{setup.sources.map(s=><Link key={s.location_id} aria-current={query.location===s.location_id?"page":undefined} className="min-h-11 rounded-lg border border-slate-600 px-4 py-3 text-sm text-cyan-300" href={`${base}&location=${s.location_id}`}>{s.name} ({s.code})</Link>)}</div>
    {!setup.sources.length?<p className="mt-3 text-amber-200">No active sources are assigned. No location or permission will be created automatically.</p>:null}</section>:null}
   {error?<p role="alert" className="mt-6 rounded-xl border border-amber-500 p-5 text-amber-200">{error}</p>:null}
   {list?<details open={!work} className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-5"><summary className="min-h-11 cursor-pointer text-xl font-semibold">2. Choose an unfinished job{work?" — change selection":""}</summary><section aria-label="Held repack queue">
    <p className="mt-2 text-sm text-slate-400">Up to fifty jobs per page, including blocked work. A listing is not authority to resume physical handling.</p>
    {list.items.length?<ul className="mt-4 grid gap-3">{list.items.map(job=><li key={job.work_id}><Link className="block min-h-11 break-words rounded-lg border border-slate-600 p-4 text-cyan-200" href={`${base}&location=${list.location_id}&work=${job.work_id}`}><span className="font-semibold">{job.operation_reference}</span>
     <span className="mt-1 block text-sm">{job.plan_at_stage.source.package_count} × {packLabel(job.plan_at_stage.source.units_per_pack)} selected · {job.full_batch_packages_held_at_stage} original packages held at stage</span><span className="mt-1 block text-sm text-amber-200">{job.requires_reconciliation?"Problem recorded — reconciliation required":"Staged — inspect current source before continuing"}</span></Link></li>)}</ul>:<p className="mt-4">No unfinished jobs on this page.</p>}
    {list.has_more&&list.next_cursor?<Link className="mt-4 inline-block min-h-11 py-3 text-cyan-300 underline" href={`${base}&location=${list.location_id}&before=${encodeURIComponent(list.next_cursor.before_created_at)}&beforeId=${list.next_cursor.before_id}`}>Older unfinished jobs</Link>:null}</section></details>:null}
   {work?<><section aria-label="Current repack job" className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="break-words text-xl font-semibold">{work.operation_reference}</h2>
    <p className="mt-3 text-sm">Current job: {work.status} · Version {work.version}{work.requires_reconciliation?" · Reconciliation required":""}</p>
    <p className="mt-2 text-sm">Current source read: {work.current_batch_status}; batch count {work.current_batch_quantity} packages; exact-source balance {work.current_source_quantity} packages. A held count is not sellable stock.</p>
    <h3 className="mt-4 font-semibold">Frozen plan — historical, not a new stock reservation</h3>
    <p className="mt-2 break-words text-sm">Convert {work.plan_at_stage.source.package_count} × {packLabel(work.plan_at_stage.source.units_per_pack)} · {work.plan_at_stage.source.sku} · Supplier lot {work.plan_at_stage.source.supplier_lot_number}</p>
    <ul className="mt-2 list-inside list-disc text-sm">{work.plan_at_stage.outputs.map(o=><li key={o.variant_id}>{o.package_count} × {packLabel(o.units_per_pack)} · {o.sku}</li>)}</ul>
    <p className="mt-2 text-sm">Contents conserved: {work.plan_at_stage.input_item_count} items. Untouched original remainder: {work.plan_at_stage.remaining_source_packages} packages.</p>
    <p className="mt-2 text-sm">Manufactured: {work.plan_at_stage.source.manufactured_at??"Unknown"} · Expires: {work.plan_at_stage.source.expires_at}</p>
   </section></>:null}
   {query.work?<section className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-5 sm:p-6"><RepackWorkForm key={JSON.stringify([query.client,query.location,query.work])} work={work} initialRequestId={randomUUID()} today={new Date().toISOString().slice(0,10)}/></section>:null}
   {work?<details className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-5"><summary className="min-h-11 cursor-pointer font-semibold">Recorded job history</summary><ol className="mt-3 grid gap-4">{work.events.map(e=><li key={e.event_id} className="rounded-lg border border-slate-700 p-4"><p className="font-semibold">{e.event_type.replaceAll("_"," ")} · Version {e.version}</p>{evidenceText(e.evidence)}<p className="mt-2 break-all text-xs text-slate-400">Operator {e.actor_user_id} · {e.created_at}<br/>Event {e.event_id}</p></li>)}</ol></details>:null}
  </div>
 </OperationsShell>;
}
