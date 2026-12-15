import Link from 'next/link';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {ProductPublicationForm} from '@/components/fulfillment-operations/product-publication-form';
import {getFulfillmentSession,listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {canSwitchFulfillmentWorkspaces} from '@/lib/fulfillment-access/client-capabilities';
import {readProductPublication,ProductPublicationUnavailable} from '@/lib/fulfillment-inventory/product-publication';
export const dynamic='force-dynamic';
export default async function ProductPublicationPage({searchParams}:{searchParams:Promise<{client?:string;product?:string}>}) {
 const q=await searchParams,[session,workspaces,contexts]=await Promise.all([getFulfillmentSession(),listFulfillmentWorkspaces(),listFulfillmentAccessContexts()]);
 const workspace=workspaces.find(w=>w.id===q.client)??null;
 const provider=contexts.providers.find(p=>p.status==='active'&&p.role==='provider_manager'&&p.tenant_id===q.client);
 const company=workspace??(provider?{id:provider.tenant_id,name:provider.name}:null);
 let snapshot:Awaited<ReturnType<typeof readProductPublication>>|null=null,unavailable='Choose an initial hidden draft in an authorized business. Catalog readiness is unavailable; nothing is marked ready.';
 if(company&&z.uuid().safeParse(q.product).success)try{snapshot=await readProductPublication(company.id,q.product!);}catch(error){
  if(!(error instanceof ProductPublicationUnavailable))throw error;
  unavailable=error.reason==='missing'?'Catalog-readiness setup is not installed. Hosted installation needs separate approval.':error.reason==='pricing'?
   'An already approved business pricing basis and each applicable package-tier price are required. This screen cannot replace missing setup or guess prices.':error.reason==='denied'?
   'Current business-admin, catalog and pricing permissions are required. No access is granted here.':error.reason==='ineligible'?
   'This product is not an eligible initial hidden draft. Check product/pack status and prices. A prior saved event is historical, not renewed permission to sell.':'Current product review could not be verified. Do not start another activation if an earlier save is unresolved.';
 }
 return <OperationsShell providerWorkspace={provider} email={session.user.email??''} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} workspace={workspace} workspaces={workspaces}>
  <div className="mx-auto max-w-3xl text-slate-100"><Link href={company?`/fulfillment/products?client=${company.id}`:'/fulfillment'} className="inline-block min-h-11 py-3 text-cyan-300 underline">Back to products and SKUs</Link>
   <h1 className="mt-3 text-3xl font-semibold">Product catalog readiness</h1><p className="mt-3 text-sm text-slate-300">Review the whole draft and its pack prices before making it eligible for buyer-catalog setup. Quality release, buyer assignment and payments stay separate.</p>
   <section className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5"><ProductPublicationForm key={JSON.stringify([q.client,q.product])} snapshot={snapshot} initialRequestId={randomUUID()} unavailable={unavailable}/></section>
  </div>
 </OperationsShell>;
}
