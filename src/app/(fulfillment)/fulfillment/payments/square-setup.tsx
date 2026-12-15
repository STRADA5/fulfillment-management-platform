import {randomUUID} from 'node:crypto';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {SquareOAuthStatus,squareOAuthAvailable} from '@/lib/integrations/square-oauth';
import {beginSquareAuthorizationAction} from './square-actions';
import {SquareConnectSubmit} from './forms';
export async function SquareConnectionSetup({owner}:{owner:string}){
 const configured=squareOAuthAvailable('live'),{client}=await getFulfillmentAccessSession();
 const response=await client.rpc('read_square_oauth_status',{p_tenant:owner});
 const parsed=response.error?null:SquareOAuthStatus.safeParse(response.data);
 const status=parsed?.success&&parsed.data.tenant_id===owner?parsed.data:null;
 return <section className="mt-6 grid gap-4 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Square connection</h2>
  <p className="text-sm text-slate-300">Connect this company's Square account. Square will ask you to sign in and approve access.</p>
  {!configured?<p className="text-sm text-amber-200">Square is not available yet. Contact SolSeal support to finish setup.</p>:!status?<p className="text-sm text-amber-200">The company owner needs to finish this connection.</p>:<>
   {status.connections.filter(c=>c.environment==='live').map(c=><div className="rounded border border-slate-600 p-3 text-sm" key={c.provider_id}><p>{c.status==='revoked'?'Disconnected':'Authorization saved · verification pending'}</p><p className="mt-1 break-all text-slate-300">Square account: {c.merchant_id}</p></div>)}
   <form action={beginSquareAuthorizationAction}><input type="hidden" name="owner" value={owner}/><input type="hidden" name="requestId" value={randomUUID()}/><SquareConnectSubmit/></form>
   <p className="text-sm text-slate-300">Checkout stays off until the merchant and payment confirmation setup are verified.</p>
  </>}
 </section>;
}
