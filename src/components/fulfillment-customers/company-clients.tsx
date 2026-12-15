import Link from 'next/link';
import {WorkspaceText} from '@/components/localization/workspace-language';
export function CompanyClients({provider,clients}:{provider:{id:string;name:string};clients:{id:string;scope_tenant_id:string;workspace_name:string;status:string}[]}){
 return <section className="mt-6"><p className="text-sm text-slate-300"><WorkspaceText text="Company workspaces supplied by"/> {provider.name}. <WorkspaceText text="Each company manages its own customers separately."/></p>
  <Link href={`/fulfillment/clients?provider=${provider.id}`} className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-cyan-300 px-4 font-semibold text-slate-950"><WorkspaceText text="Add client workspace"/></Link>
  <div className="mt-6 grid gap-4 sm:grid-cols-2">{clients.filter(c=>c.status==='active').map(c=><article key={c.id} className="rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-lg font-semibold">{c.workspace_name}</h2><p className="mt-2 text-sm text-slate-300"><WorkspaceText text="Separate company workspace"/></p><Link href={`/fulfillment/clients?provider=${provider.id}`} className="mt-3 inline-flex min-h-11 items-center text-cyan-200 underline"><WorkspaceText text="Client setup and purchasing prices"/></Link></article>)}</div>
 </section>;
}
