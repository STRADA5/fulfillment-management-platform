import Link from 'next/link';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {getFulfillmentSession,listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {LiveStripeCheck} from './forms';
import {SquareConnectionSetup} from './square-setup';
export default async function PaymentSetupPage({searchParams}:{searchParams:Promise<{client?:string;square?:string}>}){
 const[q,session,workspaces]=await Promise.all([searchParams,getFulfillmentSession(),listFulfillmentWorkspaces()]);
 const current=q.client?workspaces.find(w=>w.id===q.client):workspaces.length===1?workspaces[0]:undefined;
 // A redirect flag is not proof of a saved connection; the owner-scoped reader below is.
 const notice=['authorized','denied','revoked'].includes(q.square??'')?'Check the Square connection status below.':q.square==='uncertain'?'The Square connection could not be confirmed. Check its status before starting again.':q.square==='unavailable'?'The Square connection could not finish. Sign in as the company owner and try again.':null;
 return <OperationsShell email={session.user.email??''} workspace={current??null} workspaces={workspaces} canSwitchWorkspaces={workspaces.length>1}><div className="mx-auto max-w-2xl"><h1 className="text-3xl font-semibold">Payment setup</h1><p className="mt-3 text-slate-300">{current?.name??'Choose the company receiving payment'}</p>{notice?<p role="status" className="mt-4 rounded border border-slate-600 p-3 text-sm text-slate-200">{notice}</p>:null}{current?<><LiveStripeCheck key={current.id} owner={current.id}/><SquareConnectionSetup owner={current.id}/></>:<div className="mt-6 grid gap-3">{workspaces.map(w=><Link className="text-cyan-200 underline" key={w.id} href={`/fulfillment/payments?client=${w.id}`}>{w.name}</Link>)}</div>}<p className="mt-6 text-sm text-slate-300">Each company must use its own approved merchant. Payment confirmation and stock allocation are separate steps.</p></div></OperationsShell>;
}
