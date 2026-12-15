import Link from 'next/link';
import {z} from 'zod';
import {getFulfillmentSession,listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {readSkuLabels} from '@/lib/fulfillment-inventory/sku-labels';
import {ProductSetupUnavailable} from '@/lib/fulfillment-inventory/product-setup';
import {SkuLabelForm} from '@/components/fulfillment-operations/sku-label-form';
export const dynamic='force-dynamic';
export default async function LabelsPage({searchParams}:{searchParams:Promise<{client?:string;page?:string}>}) {
 const q=await searchParams;await getFulfillmentSession();
 const [workspaces,contexts]=await Promise.all([listFulfillmentWorkspaces(),listFulfillmentAccessContexts()]);
 const provider=contexts.providers.find(p=>p.tenant_id===q.client&&p.status==='active'&&p.role==='provider_manager');
 const workspace=workspaces.find(w=>w.id===q.client)??(provider?{id:provider.tenant_id,name:provider.name}:null);
 const page=q.page===undefined?1:/^[1-9]\d{0,5}$/.test(q.page)?Number(q.page):0;
 let setup:Awaited<ReturnType<typeof readSkuLabels>>|null=null;
 if(workspace&&z.uuid().safeParse(q.client).success&&page>0)try{setup=await readSkuLabels(workspace.id,page);}catch(error){if(!(error instanceof ProductSetupUnavailable))throw error;}
 return <main className="sku-label-workspace mx-auto max-w-4xl p-4 text-slate-100 sm:p-6"><header className="sku-label-page-heading">
  <Link className="inline-flex min-h-11 items-center text-cyan-300 underline" href={workspace?`/fulfillment/products?client=${workspace.id}`:'/fulfillment'}>Back to products and SKUs</Link>
  <h1 className="mt-3 text-3xl font-semibold">Print SKU labels</h1><p className="mt-3 text-sm">{workspace?.name??'Choose an authorized business'} · Internal pack identity, not inventory or quality approval.</p>
 </header>
 {!setup?<p role="alert" className="sku-label-controls mt-5 rounded-xl border border-amber-500 p-5 text-amber-200">Labels are unavailable. Choose an authorized business and valid product-list page. Current business-admin/catalog access and registered pack setup are required; no access or stock is created here.</p>:<>
  {!setup.labels.length?<p className="sku-label-controls mt-5">No printable registered packs on this page. Archived products and packs cannot be printed here.</p>:<SkuLabelForm key={JSON.stringify([workspace!.id,page])} labels={setup.labels} business={workspace!.name}/>}
  <nav className="sku-label-controls mt-5 flex flex-wrap gap-4 text-sm text-cyan-300" aria-label="Label product pages">{page>1?<Link href={`/fulfillment/labels?client=${workspace!.id}&page=${page-1}`}>Previous product page</Link>:null}
   <span>Page {page} · {setup.total} products</span>{page*50<setup.total?<Link href={`/fulfillment/labels?client=${workspace!.id}&page=${page+1}`}>Next product page</Link>:null}</nav>
 </>}
 </main>;
}
