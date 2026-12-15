"use client";
import { WorkspaceInput, WorkspaceText } from "@/components/localization/workspace-language";
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { searchSaleCustomersAction } from '@/app/(fulfillment)/fulfillment/pos/customer-actions';
import type { SaleCustomerCard } from '@/lib/fulfillment-customers/contracts';
export function CustomerList({ tenant, initial, nextAfter }: {
    tenant: string;
    initial: SaleCustomerCard[];
    nextAfter: string | null;
}) {
    const [query, setQuery] = useState(''), [customers, setCustomers] = useState(initial), [state, setState] = useState<'ready' | 'searching' | 'unavailable'>('ready');
    useEffect(() => {
        let active = true;
        const term = query.trim();
        if (!term) {
            setCustomers(initial);
            setState('ready');
            return;
        }
        setCustomers([]);
        if (term.length < 2) {
            setState('ready');
            return;
        }
        setState('searching');
        const timer = setTimeout(async () => {
            const data = new FormData();
            data.set('tenant', tenant);
            data.set('query', term);
            try {
                const result = await searchSaleCustomersAction(data);
                if (!active)
                    return;
                if (result.state === 'ready') {
                    setCustomers(result.customers);
                    setState('ready');
                }
                else
                    setState('unavailable');
            }
            catch {
                if (active)
                    setState('unavailable');
            }
        }, 300);
        return () => { active = false; clearTimeout(timer); };
    }, [query, tenant, initial]);
    return <section className="mt-6"><label className="grid gap-2 text-sm"><WorkspaceText text="Find a customer"/><WorkspaceInput type="search" value={query} onChange={e => setQuery(e.target.value)} maxLength={100} placeholder="Name or phone number" className="min-h-11 rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100"/></label>
  {state === 'unavailable' ? <p role="alert" className="mt-4 text-amber-200"><WorkspaceText text="Customers could not be loaded. Please refresh."/></p> : state === 'searching' ? <p role="status" className="mt-4 text-slate-300"><WorkspaceText text="Finding customers…"/></p> : <>
   <ul className="mt-4 grid gap-3 sm:grid-cols-2">{customers.map(c => <li key={c.customer_id} className="min-w-0 rounded-xl border border-slate-700 bg-slate-900 p-4"><h2 className="break-words font-semibold">{c.name ?? 'Customer'}</h2><p className="mt-2 break-all text-sm text-slate-300">{c.phone ?? 'No phone recorded'}</p><p className="mt-1 break-all text-sm text-slate-300">{c.email ?? 'No email recorded'}</p><Link href={`/fulfillment/customers?client=${tenant}&customer=${c.customer_id}`} className="mt-3 inline-flex min-h-11 items-center text-sm text-cyan-200 underline"><WorkspaceText text="View purchases"/></Link></li>)}</ul>
   {!customers.length ? <p className="mt-4 text-slate-300">{query.trim().length === 1 ? <WorkspaceText text="Enter at least two characters to search."/> : query.trim() ? <WorkspaceText text="No matching customers."/> : <WorkspaceText text="No saved customers on this page."/>}</p> : null}
   {query.trim() && customers.length === 25 ? <p className="mt-4 text-sm text-slate-300"><WorkspaceText text="Showing 25 matches. Enter more of the name or phone number to narrow the search."/></p> : null}
   {!query.trim() && nextAfter ? <Link className="mt-4 inline-flex min-h-11 items-center text-cyan-200 underline" href={`/fulfillment/customers?client=${tenant}&after=${nextAfter}`}><WorkspaceText text="Next customers"/></Link> : null}
  </>}
 </section>;
}
