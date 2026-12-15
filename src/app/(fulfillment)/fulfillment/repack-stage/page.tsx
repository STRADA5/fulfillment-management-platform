import Link from "next/link";
import {randomUUID} from "node:crypto";
import {z} from "zod";
import {OperationsShell} from "@/components/fulfillment-operations/shell";
import {RepackStageForm} from "@/components/fulfillment-operations/repack-stage-form";
import {getFulfillmentSession,listFulfillmentWorkspaces} from "@/lib/fulfillment-operations/data";
import {listFulfillmentAccessContexts} from "@/lib/fulfillment-access/data";
import {canSwitchFulfillmentWorkspaces} from "@/lib/fulfillment-access/client-capabilities";
import {readReceivingSetup,readReceivingReceipts,ReceivingUnavailable} from "@/lib/fulfillment-inventory/receiving";
import {RepackWorkUnavailable} from "@/lib/fulfillment-inventory/repack-work";
import {previewRepackStage} from "@/lib/fulfillment-inventory/repack-stage";
import {RepackSelectionSchema} from "@/lib/fulfillment-inventory/repack-stage-contracts";
import {packLabel} from "@/lib/fulfillment-inventory/packs";
export const dynamic='force-dynamic';
type Query={client?:string;location?:string;batch?:string;packages?:string;target?:string;targets?:string;page?:string};
const whole=(value:unknown)=>typeof value==='string'&&/^[1-9][0-9]{0,9}$/.test(value)&&Number(value)<=2147483647?Number(value):null;
const sizes=[1,6,10,12] as const;
export default async function RepackStagePage({searchParams}:{searchParams:Promise<Query>}) {
 const q=await searchParams,[session,workspaces,contexts]=await Promise.all([getFulfillmentSession(),listFulfillmentWorkspaces(),listFulfillmentAccessContexts()]);
 const workspace=workspaces.find(w=>w.id===(q.client??(workspaces.length===1?workspaces[0].id:null)))??null;
 let setup:Awaited<ReturnType<typeof readReceivingSetup>>|null=null,receipts:Awaited<ReturnType<typeof readReceivingReceipts>>|null=null,plan:Awaited<ReturnType<typeof previewRepackStage>>|null=null;
 let selection:z.infer<typeof RepackSelectionSchema>|null=null,error='';const page=q.page?whole(q.page):1;
 if(workspace)try {
  setup=await readReceivingSetup(workspace.id);const source=setup.sources.find(s=>s.location_id===q.location);
  if(q.location&&!source)error='Choose an existing authorized physical source. No access or location is created.';
  else if(source) {
   if(!page||page>1000000)error='Invalid receipt page. Choose the source again.';
   else receipts=await readReceivingReceipts(workspace.id,source.location_id,source.custodian_provider_id,page);
   if(q.batch&&!z.uuid().safeParse(q.batch).success)error='The original batch identifier is invalid.';
   if(!error&&(q.packages!==undefined||q.target!==undefined||q.targets!==undefined)) {
    const parsed=RepackSelectionSchema.safeParse({owner:workspace.id,custodian:source.custodian_provider_id,location:source.location_id,batch:q.batch,packages:whole(q.packages),target:whole(q.target),targets:whole(q.targets)});
    if(!parsed.success)error='Choose an original batch and enter exact source and target package counts and pack size.';
    else {selection=parsed.data;plan=await previewRepackStage(selection);}
   }
  }
 }catch(caught) {
  if(!(caught instanceof ReceivingUnavailable)&&!(caught instanceof RepackWorkUnavailable))throw caught;
  plan=null;error=caught.reason==='missing'?'Repack setup is not installed. Hosted installation needs separate owner approval.':caught.reason==='denied'?'Active exact-source stock and manager authority are required. No access was granted.':'The source or plan could not be verified. It may be held, reserved, expired or missing a registered output SKU. Do not open goods.';
 }
 const base=workspace?`/fulfillment/repack-stage?client=${workspace.id}`:'/fulfillment/repack-stage',sourceBase=`${base}&location=${q.location}`;
 const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-3';
 return <OperationsShell email={session.user.email??''} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} workspace={workspace} workspaces={workspaces}>
  <div className="mx-auto max-w-4xl text-slate-100"><h1 className="text-3xl font-semibold">Plan and hold repack work</h1><p className="mt-3 text-sm text-slate-300">One original released lot at its authorized source. No mixed lots or products. Preview first; save the protective hold before opening goods.</p>
   {!workspace?<nav aria-label="Choose repack business" className="mt-5 flex flex-wrap gap-3">{workspaces.map(w=><Link key={w.id} href={`/fulfillment/repack-stage?client=${w.id}`} className="min-h-11 border border-slate-600 p-3">{w.name}</Link>)}</nav>:null}
   {setup?<section className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-lg font-semibold">1. Choose the physical source</h2><div className="mt-3 flex flex-wrap gap-3">{setup.sources.map(s=><Link key={s.location_id} href={`${base}&location=${s.location_id}`} className="min-h-11 rounded-lg border border-slate-600 p-3 text-cyan-300">{s.name} ({s.code})</Link>)}</div>{!setup.sources.length?<p className="mt-3 text-amber-200">No authorized active sources. None will be created automatically.</p>:null}</section>:null}
   {receipts?<details open={!q.batch} className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-5"><summary className="min-h-11 cursor-pointer text-lg font-semibold">2. Choose an original receiving lot</summary><p className="mt-2 text-sm text-slate-400">Receipt counts are historical. Only the guarded preview can verify eligibility; matching supplier-lot names do not permit mixing stock.</p><ul className="mt-3 grid gap-3">{receipts.receipts.map(r=><li key={r.batch_id}><Link href={`${sourceBase}&batch=${r.batch_id}`} className="block min-h-11 break-words rounded-lg border border-slate-600 p-4 text-cyan-200">{r.sku} · {r.supplier_lot_number}<span className="mt-1 block text-sm">{r.receiving_reference} · currently {r.current_batch_status}, available {r.current_quantity_available} packages</span></Link></li>)}</ul>{!receipts.receipts.length?<p className="mt-3">No original receipts on this page.</p>:null}
    <nav aria-label="Repack receipt pages" className="mt-4 flex flex-wrap gap-4 text-cyan-300">{page&&page>1?<Link href={`${sourceBase}&page=${page-1}`} className="min-h-11 py-3">Previous receipt page</Link>:null}{receipts.receipts.length===50?<Link href={`${sourceBase}&page=${(page??1)+1}`} className="min-h-11 py-3">Next receipt page</Link>:null}</nav></details>:null}
   {receipts&&q.batch&&z.uuid().safeParse(q.batch).success?<section className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-lg font-semibold">3. Choose the conversion</h2><form method="get" className="mt-4 grid gap-4 sm:grid-cols-3" aria-label="Preview repack plan">
    <input type="hidden" name="client" value={workspace!.id}/><input type="hidden" name="location" value={q.location}/><input type="hidden" name="batch" value={q.batch}/>
    <label className="grid gap-1 text-sm">Original packages to open<input className={field} name="packages" inputMode="numeric" pattern="[1-9][0-9]{0,9}" required defaultValue={q.packages??''}/></label>
    <div className="grid gap-1 text-sm"><label htmlFor="repack-target">Make pack size</label><select id="repack-target" name="target" className={field} required defaultValue={q.target??''}><option value="">Choose size</option>{sizes.map(n=><option key={n} value={n}>{packLabel(n)}</option>)}</select></div>
    <label className="grid gap-1 text-sm">Target packages to make<input className={field} name="targets" inputMode="numeric" pattern="[1-9][0-9]{0,9}" required defaultValue={q.targets??''}/></label>
    <p className="text-sm text-slate-300 sm:col-span-3">Leftover contents become singles automatically. For full breakdown to singles, enter the full contents count. This read-only preview does not reserve or hold stock.</p><button className="min-h-11 rounded-lg border border-cyan-500 px-4 text-cyan-200" type="submit">Preview plan</button></form></section>:null}
   {error?<p role="alert" className="mt-6 rounded-xl border border-amber-500 p-5 text-amber-200">{error}</p>:null}
   {plan&&selection?<><section aria-label="Repack plan preview" className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Preview — no stock changed</h2><p className="mt-3 break-words">{plan.source.package_count} × {packLabel(plan.source.units_per_pack)} · {plan.source.sku}</p><ul className="mt-3 list-inside list-disc">{plan.outputs.map(o=><li key={o.variant_id}>{o.package_count} × {packLabel(o.units_per_pack)} · {o.sku}</li>)}</ul><p className="mt-3 text-sm">{plan.input_item_count} contents accounted for. {plan.remaining_source_packages} untouched original packages remain. Staging holds the entire source: {plan.source.source_quantity_available} packages.</p><p className="mt-3 break-words text-sm">Supplier lot {plan.source.supplier_lot_number} · Manufactured {plan.source.manufactured_at??'Unknown'} · Expires {plan.source.expires_at}. Dates and ownership will not change.</p></section>
    </>:null}
   {q.batch?<section className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-5"><RepackStageForm key={JSON.stringify([q.client,q.location,q.batch,q.packages,q.target,q.targets])} plan={plan} selection={selection} initialRequestId={randomUUID()}/></section>:null}
   {workspace?<a href={`/fulfillment/repack-work?client=${workspace.id}${q.location&&setup?.sources.some(s=>s.location_id===q.location)?`&location=${q.location}`:''}`} className="mt-5 inline-block min-h-11 py-3 text-cyan-300 underline">Find existing held work</a>:null}
  </div></OperationsShell>;
}
