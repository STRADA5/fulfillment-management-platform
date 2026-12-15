import Link from 'next/link';
import {z} from 'zod';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {getFulfillmentSession,listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {canSwitchFulfillmentWorkspaces} from '@/lib/fulfillment-access/client-capabilities';
import {readPackingVerification} from '@/lib/fulfillment-inventory/packing-verification';
import {parsePackingRecoveryQuery,packingRecoveryUrl} from '@/lib/fulfillment-inventory/packing-recovery-contracts';
import {packingReviewRecoveryUrl} from '@/lib/fulfillment-inventory/packing-review-recovery-contracts';
import {packingRegistrationUrl} from '@/lib/fulfillment-inventory/packing-registration-contracts';
import {randomUUID} from 'node:crypto';
import {readWarehousePackingSetup} from '@/lib/fulfillment-inventory/warehouse-packing';
import {WarehousePackingPreparation} from './warehouse-form';
import {readWarehouseDispatch} from '@/lib/fulfillment-inventory/warehouse-dispatch';
export const dynamic='force-dynamic';
export default async function PackingPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
 const parsed=z.strictObject({client:z.uuid(),order:z.uuid()}).safeParse(await searchParams),q=parsed.success?parsed.data:null;
 const [session,workspaces,contexts]=await Promise.all([getFulfillmentSession(),listFulfillmentWorkspaces(),listFulfillmentAccessContexts()]);
 const workspace=workspaces.find(w=>w.id===q?.client)??null,result=workspace&&q?await readPackingVerification(workspace.id,q.order):null,snapshot=result?.snapshot??null;
 const warehouseSetup=workspace&&q&&!snapshot?await readWarehousePackingSetup(workspace.id,q.order):null;
 const dispatch=workspace?.can_ship&&q&&snapshot?.lines.every(l=>l.remaining_packages===0)?await readWarehouseDispatch(workspace.id,q.order):null;
 const recovery=workspace?parsePackingRecoveryQuery(q):null;
 return <OperationsShell email={session.user.email??''} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} workspace={workspace} workspaces={workspaces}>
  <div className="mx-auto max-w-4xl text-slate-100"><h1 className="text-3xl font-semibold">Verify packing</h1>
   <p className="mt-3 text-sm text-slate-300">Confirm one physical package against an existing order reservation. Order allocation already reduced availability; scanning is not another stock deduction, payment or dispatch.</p>
   <Link className="mt-3 inline-block min-h-11 py-3 text-cyan-300 underline" href={workspace?`/fulfillment/${workspace.id}/orders`:'/fulfillment'}>Back to orders</Link>
   {recovery?<Link className="ml-5 mt-3 inline-block min-h-11 py-3 text-cyan-300 underline" href={packingRecoveryUrl(recovery)}>Recover saved packing for this order</Link>:null}
   {recovery?<Link className="ml-5 mt-3 inline-block min-h-11 py-3 text-cyan-300 underline" href={packingReviewRecoveryUrl({client:recovery.client,order:recovery.order,reviewer:session.user.id})}>Recover saved scan reviews</Link>:null}
   {recovery&&snapshot?<p className="mt-3 text-sm text-slate-300"><Link className="inline-block min-h-11 py-3 text-cyan-300 underline" href={packingRegistrationUrl({client:recovery.client,order:recovery.order,start:'yes'})}>Register a recoverable scan review</Link> — save its review first, then use its separate original confirmation screen. Registration does not pack a package. Do not use this to replace an uncertain existing scan.</p>:null}
   {recovery&&snapshot?<p className="mt-3 text-sm text-slate-300"><Link className="inline-block min-h-11 py-3 text-cyan-300 underline" href={'/fulfillment/packing/local?'+new URLSearchParams({client:recovery.client,order:recovery.order,start:'yes'})}>Keep or find local unsent text</Link> — explicit device-only text saving; it cannot submit a registration or replace an uncertain scan.</p>:null}
   {dispatch?.data&&q?<Link className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950" href={`/fulfillment/${q.client}/orders/${q.order}/dispatch`}>Record dispatch</Link>:null}
   {!snapshot?warehouseSetup?.setup?<WarehousePackingPreparation key={`${workspace?.id}:${q?.order}`} setup={warehouseSetup.setup} request={randomUUID()}/>:<p role="alert" className="mt-4 rounded-xl border border-amber-500 p-5 text-amber-200">Packing is unavailable. Choose a released order from its authorized workspace. Current warehouse/location access, exact allocations, payment, workflow and lot safety must pass. No access or release is created here.</p>:<section aria-label="Current packing counts" className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Current reservation counts</h2>
    <ul className="mt-3 grid gap-3">{snapshot.lines.map(l=><li key={l.reservation_id} className="break-words text-sm">{l.sku} · Lot {l.lot_number}: {l.packed_packages} packed / {l.allocated_packages} allocated · {l.remaining_packages} remaining</li>)}</ul></section>}
   <section aria-label="Recoverable packing workflow" className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Use a saved scan review</h2>
    <p className="mt-3 text-sm text-slate-300">New scans must first register their exact product and lot review, then use its separate packing confirmation. The legacy scanner is retired. No new scan or request key is created by loading this page.</p>
    <p className="mt-3 text-sm text-amber-200">For an uncertain earlier scan, recover the original saved packing or scan review first. Missing history does not prove failure and does not authorize a replacement scan.</p></section>
  </div></OperationsShell>;
}
