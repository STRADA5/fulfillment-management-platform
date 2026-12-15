import Link from 'next/link';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {getFulfillmentSession,listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {readBackorderManagement} from '@/lib/customer-portal/backorder-management';
import {BackorderAllocationForm} from './forms';
export default async function BackorderManagementPage({searchParams}:{searchParams:Promise<{client?:string}>}){
 const[q,session,workspaces]=await Promise.all([searchParams,getFulfillmentSession(),listFulfillmentWorkspaces()]);
 const current=q.client?workspaces.find(w=>w.id===q.client):workspaces.length===1?workspaces[0]:undefined;
 const snapshot=current?await readBackorderManagement(current.id):null;
 return <OperationsShell email={session.user.email??''} workspace={current??null} workspaces={workspaces} canSwitchWorkspaces={workspaces.length>1}><div className="mx-auto max-w-3xl"><h1 className="text-3xl font-semibold">Backorders</h1><p className="mt-3 text-slate-300">{current?.name??'Choose a company'} · Payment in full, then released stock, then packing.</p>
  {!current?<div className="mt-6 grid gap-3">{workspaces.map(w=><Link className="text-cyan-200 underline" key={w.id} href={`/fulfillment/backorders?client=${w.id}`}>{w.name}</Link>)}</div>:!snapshot?<p role="alert" className="mt-6">Backorders are unavailable. Check your company’s order-management access.</p>:!snapshot.orders.length?<p className="mt-6">No backorders to review.</p>:snapshot.orders.map(order=><article key={order.order_id} className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">{order.order_number}</h2><p className="mt-2">{order.account_name} · {(order.total_cents/100).toLocaleString('en-US',{style:'currency',currency:'USD'})}</p><BackorderAllocationForm key={`${session.user.id}:${order.order_id}`} actor={session.user.id} owner={current.id} order={order}/></article>)}
 </div></OperationsShell>;
}
