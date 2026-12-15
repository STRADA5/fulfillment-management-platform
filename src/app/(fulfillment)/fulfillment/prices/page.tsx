import {readTopTierSheet} from '@/lib/fulfillment-pricing/top-tier-sheet';
import {TopTierPriceTable} from '@/components/fulfillment-pricing/top-tier-price-table';
import Link from 'next/link';
import {z} from 'zod';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {WorkspaceText} from '@/components/localization/workspace-language';
import {getFulfillmentAccessSession,listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {ApprovedPosPrices} from '@/lib/fulfillment-pos/approved-prices';
import {isClientWorkspaceView} from '@/lib/fulfillment-access/client-capabilities';
import {ApprovedPriceTable} from '@/components/fulfillment-pricing/approved-price-table';
import {SellingPriceSelector} from '@/components/fulfillment-pricing/selling-price-selector';
import {SupplierPrices} from '@/components/fulfillment-operations/supplier-prices';
import {CompanyEditorAccess} from '@/lib/fulfillment-pricing/company-editor';
import {CompanyCatalogEditor} from '@/components/fulfillment-pricing/company-catalog-editor';
import {CompanyPriceEditor} from '@/components/fulfillment-pricing/company-price-editor';
export default async function SellingPricesPage({searchParams}:{searchParams:Promise<{client?:string}>}){
 const [q,session,contexts,workspaces]=await Promise.all([searchParams,getFulfillmentAccessSession(),listFulfillmentAccessContexts(),listFulfillmentWorkspaces()]);
 const choices=[...new Map([...contexts.providers.filter(p=>p.status==='active'&&p.role==='provider_manager').map(p=>({id:p.tenant_id,name:p.name})),...contexts.clients.filter(c=>c.capabilities.some(p=>['client.pos.checkout','client.sales.create','client.pricing.manage'].includes(p))).map(c=>({id:c.client_tenant_id,name:c.name}))].map(c=>[c.id,c])).values()];
 const current=q.client?choices.find(c=>c.id===q.client):choices.length===1?choices[0]:undefined;
 let book:z.infer<typeof ApprovedPosPrices>|null=null,failed=false;
 if(current)try{const result=await session.client.rpc('read_approved_pos_prices',{p_seller:current.id});if(result.error)failed=true;else{book=ApprovedPosPrices.parse(result.data);if(book.seller_tenant_id!==current.id){book=null;failed=true;}}}catch{failed=true;}
 let editor:z.infer<typeof CompanyEditorAccess>|null=null;
 if(current&&book?.configured)try{const response=await session.client.rpc('read_company_price_editor',{p_seller:current.id});const parsed=CompanyEditorAccess.safeParse(response.data);if(!response.error&&parsed.success&&parsed.data.seller_tenant_id===current.id&&(!parsed.data.allowed||parsed.data.book_id===book.book_id))editor=parsed.data;}catch{/* Read-only prices remain usable when editing is unavailable. */}
 const topTier=current&&book?.configured?await readTopTierSheet(current.id):null;
 const workspace=workspaces.find(w=>w.id===current?.id)??null;
 const providerWorkspace=contexts.providers.find(p=>p.tenant_id===current?.id&&p.status==='active'&&p.role==='provider_manager');
 const suppliers=[...new Map(contexts.clients.filter(c=>c.client_tenant_id===current?.id).map(c=>[c.provider_id,{id:c.provider_id,name:contexts.providers.find(p=>p.id===c.provider_id)?.name??'Your supplier'}])).values()];
 return <OperationsShell providerWorkspace={providerWorkspace} clientView={isClientWorkspaceView(contexts,current?.id)} email={session.user.email??''} workspace={workspace} workspaces={workspaces} platformAdmin={contexts.platform_admin} canSwitchWorkspaces={workspaces.length>1}>
  <div className="mx-auto max-w-6xl text-slate-100"><h1 className="text-3xl font-semibold"><WorkspaceText text="Selling prices"/></h1><p className="mt-3 text-slate-300">{current?.name??'Choose your company'}</p>
   <nav className="mt-4 flex flex-wrap gap-3">{choices.map(c=><Link key={c.id} href={`/fulfillment/prices?client=${c.id}`} aria-current={current?.id===c.id?'page':undefined} className="min-h-11 rounded-lg border border-slate-600 px-4 py-3 text-cyan-200">{c.name}</Link>)}</nav>
   {failed?<p role="alert" className="mt-6">Selling prices could not be loaded. Check access and refresh.</p>:current&&!book?.configured?<p role="status" className="mt-6">This company’s resale price book still needs to be configured. Supplier purchasing prices are separate.</p>:book?.configured?<>
    <p className="mt-6 text-sm text-slate-300">Approved selling prices for singles and kits. </p>
    {editor?.allowed?<><CompanyPriceEditor book={book} access={editor} actor={session.user.id}/>{(providerWorkspace||contexts.clients.some(c=>c.client_tenant_id===current?.id&&c.capabilities.includes('client.catalog.manage')))?<CompanyCatalogEditor book={book} access={editor} actor={session.user.id}/>:null}</>:null}
    <div className="mt-4 flex flex-wrap gap-4 text-cyan-200"><Link href={`/fulfillment/pos?client=${current!.id}`} className="min-h-11 py-3 underline">Point of sale</Link>{!book.can_view_costs&&suppliers.length?<a href="#purchase-cost-reference" className="min-h-11 py-3 underline">Your purchase costs</a>:null}{book.can_view_costs?<Link href={`/fulfillment/pricing?owner=${current!.id}`} className="min-h-11 py-3 underline">Cost worksheet</Link>:null}{book.can_view_costs?<Link href="/fulfillment/clients" className="min-h-11 py-3 underline">Client administration</Link>:null}</div>
    <SellingPriceSelector key={current!.id}
     retail={<ApprovedPriceTable book={book} mode="retail"/>}
     topTier={topTier?<TopTierPriceTable sheet={topTier}/>:undefined}
     tier2={book.wholesale_rows.length?<ApprovedPriceTable book={book} mode="tier_2"/>:<p className="text-sm text-amber-200">This company’s resale tier prices have not been supplied.</p>}
     tier3={book.wholesale_rows.length?<ApprovedPriceTable book={book} mode="tier_3"/>:<p className="text-sm text-amber-200">This company’s resale tier prices have not been supplied.</p>}
    />
    {!book.can_view_costs&&suppliers.length?<SupplierPrices client={current!.id} providers={suppliers} reference/>:null}
    <p className="mt-5 text-sm text-amber-200">A price sheet does not create stock. Checkout requires an explicitly matched, registered package and available stock at your selling location.</p>
   </>:null}
  </div>
 </OperationsShell>;
}
