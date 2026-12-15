import Link from 'next/link';
import {redirect} from 'next/navigation';
import {z} from 'zod';
import {OperationsShell} from '@/components/fulfillment-operations/shell';
import {getFulfillmentAccessSession,listFulfillmentAccessContexts} from '@/lib/fulfillment-access/data';
import {listFulfillmentWorkspaces} from '@/lib/fulfillment-operations/data';
import {isClientWorkspaceView} from '@/lib/fulfillment-access/client-capabilities';
import {ClientQuoteSetup} from '@/lib/fulfillment-quotes/contracts';
import {listSpecialInvoices} from '@/lib/fulfillment-quotes/special-invoice-data';
import {SpecialInvoiceForm} from '@/components/fulfillment-quotes/special-invoice-form';
export const dynamic='force-dynamic';
export default async function SpecialInvoicesPage({searchParams}:{searchParams:Promise<{client?:string;new?:string;q?:string}>}){
 const [query,session,contexts,workspaces]=await Promise.all([searchParams,getFulfillmentAccessSession(),listFulfillmentAccessContexts(),listFulfillmentWorkspaces()]);
 const choices=[...new Map([...contexts.providers.filter(p=>p.status==='active'&&p.role==='provider_manager').map(p=>({id:p.tenant_id,name:p.name})),...workspaces].map(c=>[c.id,c])).values()];
 const current=choices.find(c=>c.id===query.client),provider=contexts.providers.find(p=>p.tenant_id===current?.id),workspace=workspaces.find(w=>w.id===current?.id)??null;
 if(current&&query.new==='1') redirect(`/fulfillment/invoices?client=${current.id}&new=1`);
 const valid=(!query.new||query.new==='1')&&(!query.q||query.q.length<=100);
 let setup:z.infer<typeof ClientQuoteSetup>|null=null,list:Awaited<ReturnType<typeof listSpecialInvoices>>|null=null;
 if(current&&valid){
  try{if(query.new){const r=await session.client.rpc('read_fulfillment_client_quote_setup',{p_tenant:current.id}),p=ClientQuoteSetup.safeParse(r.data);if(!r.error&&p.success&&p.data.tenant_id===current.id)setup=p.data;}else list=await listSpecialInvoices(current.id,query.q??'');}catch{/* Render unavailable, never an empty successful ledger. */}
 }
 return <OperationsShell providerWorkspace={provider} clientView={isClientWorkspaceView(contexts,current?.id)} email={session.user.email??''} workspace={workspace} workspaces={workspaces} platformAdmin={contexts.platform_admin}><main className="mx-auto min-w-0 max-w-4xl text-slate-100"><div className="flex flex-wrap items-center justify-between gap-4"><div><h1 className="text-3xl font-semibold">{query.new?'Create special invoice':'Special invoices'}</h1><p className="mt-3 text-slate-300">{current?.name??'Choose a company'} · Two-for-one and fixed-price product specials.</p></div>{current?<Link className="inline-flex min-h-11 items-center rounded-lg border border-slate-600 px-4 text-cyan-200" href={`/fulfillment/special-invoices?client=${current.id}${query.new?'':'&new=1'}`}>{query.new?'All special invoices':'Create special invoice'}</Link>:null}</div>
 {!current?<nav className="mt-6 flex flex-wrap gap-3">{choices.map(c=><Link key={c.id} className="min-h-11 rounded-lg border border-slate-600 p-3 text-cyan-200" href={`/fulfillment/special-invoices?client=${c.id}`}>{c.name}</Link>)}</nav>:setup?<SpecialInvoiceForm setup={setup} actor={session.user.id}/>:list?<><form className="mt-6 flex flex-wrap gap-3" method="get"><input type="hidden" name="client" value={current.id}/><label className="grid min-w-0 flex-1 gap-2 text-sm">Search special invoices<input className="min-h-11 rounded-lg border border-slate-600 bg-slate-950 px-3" type="search" name="q" maxLength={100} defaultValue={query.q??''} placeholder="Invoice number, customer or special name"/></label><button className="min-h-11 self-end rounded-lg border border-slate-600 px-4" type="submit">Search</button></form><p className="mt-4 text-sm text-slate-300">Up to 50 most recent matching invoices. Staff-issued invoices remain unpaid until payment is independently confirmed.</p><ul className="mt-4 grid gap-3">{list.map(i=><li key={i.invoice_id}><Link className="block min-h-11 rounded-xl border border-slate-700 bg-slate-900 p-4 text-cyan-200" href={`/fulfillment/special-invoices/${i.invoice_id}?client=${current.id}`}><span className="block break-words font-semibold">{i.invoice_number} · {i.quote.customer_name}</span><span className="mt-2 block break-words text-sm">{i.promotion.label} · ${(i.total_cents/100).toFixed(2)} before tax · Unpaid</span></Link></li>)}</ul>{!list.length?<p className="mt-5">No matching special invoices.</p>:null}</>:<p role="alert" className="mt-6">Special invoices or approved company prices could not be verified. Current company sales or pricing access is required.</p>}
 {current?<Link className="mt-6 inline-flex min-h-11 items-center text-cyan-200 underline" href={`/fulfillment/quotes?client=${current.id}`}>Quotes</Link>:null}</main></OperationsShell>;
}
