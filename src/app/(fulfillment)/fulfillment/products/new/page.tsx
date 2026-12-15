import Link from 'next/link';
import {z} from 'zod';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {AddProductForm} from '@/components/fulfillment-inventory/add-product-form';
import {getFulfillmentAccessSession,listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {isClientWorkspaceView} from '@/lib/fulfillment-access/client-capabilities';
import {NewCompanyProductSetup,NewCompanyProductReceipt} from '@/lib/fulfillment-inventory/add-product-contracts';
import {readReceivingSetup} from '@/lib/fulfillment-inventory/receiving';
import type {ReceivingSetup} from '@/lib/fulfillment-inventory/receiving-contracts';
import {WorkspaceText} from '@/components/localization/workspace-language';
export default async function AddProductPage({searchParams}:{searchParams:Promise<{client?:string;request?:string}>}){
 const [q,session,contexts,workspaces]=await Promise.all([searchParams,getFulfillmentAccessSession(),listFulfillmentAccessContexts(),listFulfillmentWorkspaces()]);
 const choices=[...new Map([...contexts.providers.filter(p=>p.status==='active'&&p.role==='provider_manager').map(p=>({id:p.tenant_id,name:p.name})),...contexts.clients.filter(c=>c.capabilities.includes('client.catalog.manage')&&c.capabilities.includes('client.pricing.manage')).map(c=>({id:c.client_tenant_id,name:c.name}))].map(c=>[c.id,c])).values()];
 const current=q.client?choices.find(c=>c.id===q.client):choices.length===1?choices[0]:undefined;
 const provider=contexts.providers.find(p=>p.tenant_id===current?.id&&p.role==='provider_manager'&&p.status==='active');
 let setup:z.infer<typeof NewCompanyProductSetup>|null=null,receipt:z.infer<typeof NewCompanyProductReceipt>|null=null,receiving:ReceivingSetup|null=null,failed=false;
 if(current&&(!q.request||z.uuid().safeParse(q.request).success))try{
  const result=await session.client.rpc('read_company_product_creation_setup',{p_tenant:current.id}),parsed=NewCompanyProductSetup.safeParse(result.data);
  if(result.error||!parsed.success||parsed.data.tenant_id!==current.id)throw Error('Unavailable');setup=parsed.data;
  if(q.request){const r=await session.client.rpc('read_company_product_receipt',{p_tenant:current.id,p_request:q.request}),saved=NewCompanyProductReceipt.safeParse(r.data);if(r.error||!saved.success||saved.data.tenant_id!==current.id||saved.data.actor_user_id!==session.user.id||saved.data.request_id!==q.request)throw Error('Unavailable');receipt=saved.data;}
  receiving=await readReceivingSetup(current.id).catch(()=>null);
 }catch{failed=true;setup=null;}
 else if(current)failed=true;
 return <OperationsShell providerWorkspace={provider} clientView={isClientWorkspaceView(contexts,current?.id)} email={session.user.email??''} workspace={workspaces.find(w=>w.id===current?.id)??null} workspaces={workspaces} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={workspaces.length>1}>
  <div className="mx-auto min-w-0 max-w-3xl text-slate-100"><Link href={current?`/fulfillment/products?client=${current.id}`:'/fulfillment'} className="inline-block min-h-11 py-3 text-cyan-200 underline"><WorkspaceText text="Products"/></Link><h1 className="text-3xl font-semibold"><WorkspaceText text="Add product"/></h1><p className="mb-6 mt-3 text-slate-300">{current?.name??'Choose a company'} · Details, packages, prices, then stock.</p>
   {current&&setup&&!receipt?<Link className="mb-5 inline-flex min-h-11 items-center rounded-lg border border-slate-600 px-4 py-3 text-cyan-200" href={`/fulfillment/products/register?client=${current.id}`}>Set up an existing price-sheet product</Link>:null}
   {!current?<nav className="flex flex-wrap gap-3">{choices.map(c=><Link key={c.id} href={`/fulfillment/products/new?client=${c.id}`} className="min-h-11 rounded-lg border border-slate-600 px-4 py-3 text-cyan-200">{c.name}</Link>)}</nav>:failed||!setup?<p role="alert" className="rounded-xl border border-amber-700 p-5">Product setup or this saved request is unavailable. Check company access and reload; no replacement product was created.</p>:<AddProductForm key={`${session.user.id}:${current.id}`} setup={setup} actor={session.user.id} receiving={receiving} savedReceipt={receipt}/>}
  </div>
 </OperationsShell>;
}
