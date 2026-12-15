import { WorkspaceText } from "@/components/localization/workspace-language";
import Link from 'next/link';
import { z } from 'zod';
import { OperationsShell } from '@/components/fulfillment-operations/shell';
import { CustomerList } from '@/components/fulfillment-pos/customer-list';
import { listFulfillmentAccessContexts, readFulfillmentAccessManagement } from '@/lib/fulfillment-access/data';
import { CompanyClients } from '@/components/fulfillment-customers/company-clients';
import { canSwitchFulfillmentWorkspaces, canUseFulfillmentPos, canManageFulfillmentPos } from '@/lib/fulfillment-access/client-capabilities';
import { getFulfillmentSession, listFulfillmentWorkspaces } from '@/lib/fulfillment-operations/data';
import { readCompanyCustomers, readCustomerHistory } from '@/lib/fulfillment-customers/data';
const money = (amount: number, currency: string) => new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount / 100);
const date = (value: string) => new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));
export default async function CustomersPage({ searchParams }: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const query = await searchParams;
    const [contexts, session, workspaces] = await Promise.all([listFulfillmentAccessContexts(), getFulfillmentSession(), listFulfillmentWorkspaces()]);
    const parsed = z.object({ provider: z.uuid().optional(), client: z.uuid().optional(), customer: z.uuid().optional(), after: z.uuid().optional(), historyAfter: z.iso.datetime({ offset: true }).optional(), historyId: z.uuid().optional() }).refine(q=>!q.provider||(!q.client&&!q.customer&&!q.after&&!q.historyAfter&&!q.historyId)).safeParse(query);
    if(parsed.success&&parsed.data.provider){
        const provider=contexts.providers.find(p=>p.id===parsed.data.provider&&p.status==='active'&&p.role==='provider_manager');
        let companies:Awaited<ReturnType<typeof readFulfillmentAccessManagement>>|null=null;
        if(provider)try{const data=await readFulfillmentAccessManagement({providerId:provider.id});if(data.scope_kind==='provider'&&data.scope_id===provider.id)companies=data;}catch{/* Show an explicit unavailable state. */}
        return <OperationsShell providerWorkspace={provider} email={session.user.email??''} platformAdmin={contexts.platform_admin} workspace={null} workspaces={workspaces}>
          <h1 className="text-3xl font-semibold"><WorkspaceText text="Company clients"/></h1>{provider&&companies?<CompanyClients provider={provider} clients={companies.relationships}/>:<p role="alert" className="mt-6"><WorkspaceText text="Company clients could not be loaded. Check your provider management access."/></p>}
        </OperationsShell>;
    }
    const clients = [...new Map(contexts.clients.filter(canUseFulfillmentPos).map(c => [c.client_tenant_id, c])).values()];
    const client = parsed.success ? clients.find(c => c.client_tenant_id === parsed.data.client) ?? (clients.length === 1 && !parsed.data.client ? clients[0] : undefined) : undefined;
    const manager = client && canManageFulfillmentPos(client);
    let list: Awaited<ReturnType<typeof readCompanyCustomers>> | null = null, history: Awaited<ReturnType<typeof readCustomerHistory>> | null = null, unavailable = false;
    if (client && manager && parsed.success) {
        try {
            if (parsed.data.customer)
                history = await readCustomerHistory(client.client_tenant_id, parsed.data.customer, parsed.data.historyAfter, parsed.data.historyId);
            else
                list = await readCompanyCustomers(client.client_tenant_id, parsed.data.after);
        }
        catch {
            unavailable = true;
        }
    }
    const workspace = client ? workspaces.find(w => w.id === client.client_tenant_id) ?? null : null;
    const next = history?.next_after;
    const nextQuery = client && history && next ? new URLSearchParams({ client: client.client_tenant_id, customer: history.customer.customer_id, historyAfter: next.created_at, historyId: next.order_id }) : null;
    return <OperationsShell canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} email={session.user.email ?? ''} platformAdmin={contexts.platform_admin} workspace={workspace} workspaces={workspaces}>
  <p className="text-sm text-cyan-200">{client?.name ?? 'SolSeal OS'}</p><h1 className="mt-2 text-3xl font-semibold"><WorkspaceText text="Customers"/></h1><p className="mt-3 text-sm text-slate-300"><WorkspaceText text="Saved contacts and their purchases for this company."/></p>
  {!client || !manager ? <p role="status" className="mt-6 rounded-xl border border-amber-400 p-5"><WorkspaceText text="Choose a company with customer-history manager access. Sales staff can find saved customers in Point of sale."/></p> : null}
  {unavailable ? <p role="alert" className="mt-6 rounded-xl border border-amber-400 p-5"><WorkspaceText text="Customers could not be loaded. Please refresh."/></p> : null}
  {list ? <CustomerList key={client!.client_tenant_id + (parsed.success ? parsed.data.after ?? '' : '')} tenant={client!.client_tenant_id} initial={list.customers} nextAfter={list.next_after}/> : null}
  {history && client ? <section className="mt-6"><Link href={`/fulfillment/customers?client=${client.client_tenant_id}`} className="inline-flex min-h-11 items-center text-cyan-200 underline"><WorkspaceText text="All customers"/></Link><h2 className="mt-3 text-2xl font-semibold">{history.customer.name ?? 'Customer'}</h2><p className="mt-2 break-all text-sm text-slate-300">{history.customer.phone} {history.customer.email}</p>
   <div className="mt-5 grid gap-4">{history.orders.map(o => <article key={o.order_id} className="min-w-0 rounded-xl border border-slate-700 bg-slate-900 p-5"><div className="flex flex-wrap justify-between gap-3"><Link href={`/fulfillment/${client.client_tenant_id}/orders/${o.order_id}/invoice`} className="break-all font-semibold text-cyan-200 underline">{o.order_number}</Link><span>{money(o.total_cents, o.currency)}</span></div><p className="mt-2 text-sm text-slate-300">{date(o.created_at)} · {<WorkspaceText text={o.status.replaceAll('_', ' ')}/>}<WorkspaceText text=" · Payment "/>{<WorkspaceText text={o.payment_status.replaceAll('_', ' ')}/>}</p>
    {o.payment_attempts.length ? <div className="mt-4"><h3 className="text-sm font-semibold"><WorkspaceText text="Payment attempts"/></h3><ul className="mt-2 grid gap-2 text-sm">{o.payment_attempts.map(t => <li key={t.id}>{money(t.amount_cents, t.currency)} · {<WorkspaceText text={t.status}/>}{t.refunded_amount_cents > 0 ? <WorkspaceText text=" · Refunded {0}" values={{ "0": String(money(t.refunded_amount_cents, t.currency)) }}/> : null}</li>)}</ul></div> : null}
    {o.recorded_payments.length ? <div className="mt-4"><h3 className="text-sm font-semibold"><WorkspaceText text="Recorded payments and reversals"/></h3><ul className="mt-2 grid gap-2 text-sm">{o.recorded_payments.map(t => <li key={t.id}>{money(t.amount_cents, t.currency)} · {t.record_type} · {<WorkspaceText text={t.payment_method.replaceAll('_', ' ')}/>}</li>)}</ul></div> : null}
   </article>)}</div>{!history.orders.length ? <p className="mt-5 text-slate-300"><WorkspaceText text="No purchases are linked to this customer yet."/></p> : null}{nextQuery ? <Link href={`/fulfillment/customers?${nextQuery}`} className="mt-4 inline-flex min-h-11 items-center text-cyan-200 underline"><WorkspaceText text="Older purchases"/></Link> : null}
  </section> : null}
 </OperationsShell>;
}
