"use client";
import { WorkspaceButton, WorkspaceInput, WorkspaceSelect, WorkspaceText } from "@/components/localization/workspace-language";
import { useEffect, useMemo, useRef, useState } from 'react';
import { searchSaleCustomersAction, saveSaleCustomerAction } from '@/app/(fulfillment)/fulfillment/pos/customer-actions';
import { validCustomerContact, type SaleCustomerCard, type SaleCustomerDetails } from '@/lib/fulfillment-customers/contracts';
const field = 'min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 text-sm text-slate-100';
type SaveState = 'editing' | 'saving' | 'saved' | 'uncertain' | 'invalid' | 'conflict' | 'blocked';
type Frozen = {
    tenant: string;
    request: string;
    details: SaleCustomerDetails;
    signature: string;
};
type Props = {
    tenant: string;
    method: 'local_handover' | 'shipment';
    region: string;
    onMethodChange: (method: 'local_handover' | 'shipment') => void;
    onRegionChange: (region: string) => void;
    onReadyChange: (ready: boolean) => void;
};
export function CustomerContactFields({ tenant, method, region, onMethodChange, onRegionChange, onReadyChange }: Props) {
    const [name, setName] = useState(''), [phone, setPhone] = useState(''), [email, setEmail] = useState('');
    const [address, setAddress] = useState({ line1: '', line2: '', city: '', region: '', postal_code: '', country: 'US' as const });
    const [query, setQuery] = useState(''), [matches, setMatches] = useState<SaleCustomerCard[]>([]), [lookup, setLookup] = useState<'idle' | 'searching' | 'ready' | 'unavailable'>('idle');
    const [status, setStatus] = useState<SaveState>('editing'), [cycle, setCycle] = useState(0);
    const frozen = useRef<Frozen | null>(null), savedSignature = useRef(''), mounted = useRef(true);
    const details = useMemo<SaleCustomerDetails>(() => ({ name: name.trim(), phone: phone.trim() || null, email: email.trim().toLowerCase() || null,
        address: Object.values(address).some((v, i) => i < 5 && Boolean(v.trim())) ? { ...address, region: method === 'shipment' ? region : address.region } : null }), [name, phone, email, address, method, region]);
    const signature = JSON.stringify(details), current = useRef(signature);
    current.current = signature;
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    async function send(original: Frozen) {
        setStatus('saving');
        onReadyChange(false);
        const data = new FormData();
        data.set('tenant', original.tenant);
        data.set('request', original.request);
        data.set('details', JSON.stringify(original.details));
        let result: Awaited<ReturnType<typeof saveSaleCustomerAction>>;
        try {
            result = await saveSaleCustomerAction(data);
        }
        catch {
            result = { state: 'uncertain' };
        }
        if (!mounted.current)
            return;
        if (result.state === 'saved') {
            frozen.current = null;
            savedSignature.current = original.signature;
            if (current.current === original.signature) {
                setStatus('saved');
                onReadyChange(true);
            }
            else {
                setStatus('editing');
                setCycle(v => v + 1);
            }
        }
        else if (result.state === 'uncertain') {
            setStatus('uncertain');
        }
        else {
            frozen.current = null;
            setStatus(result.state);
        }
    }
    useEffect(() => {
        onReadyChange(false);
        if (signature === savedSignature.current) {
            setStatus('saved');
            onReadyChange(true);
            return;
        }
        if (frozen.current)
            return;
        setStatus('editing');
        if (!details.name || !validCustomerContact(details.phone ?? '', details.email ?? ''))
            return;
        const timer = setTimeout(() => { const original = { tenant, request: crypto.randomUUID(), details, signature }; frozen.current = original; void send(original); }, 900);
        return () => clearTimeout(timer);
        // The frozen original is retained across edits until its outcome is known.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [signature, tenant, cycle]);
    useEffect(() => {
        let active = true;
        setMatches([]);
        if (query.trim().length < 2) {
            setLookup('idle');
            return;
        }
        setLookup('searching');
        const timer = setTimeout(async () => {
            const data = new FormData();
            data.set('tenant', tenant);
            data.set('query', query.trim());
            try {
                const result = await searchSaleCustomersAction(data);
                if (!active)
                    return;
                if (result.state === 'ready') {
                    setMatches(result.customers);
                    setLookup('ready');
                }
                else
                    setLookup('unavailable');
            }
            catch {
                if (active)
                    setLookup('unavailable');
            }
        }, 300);
        return () => { active = false; clearTimeout(timer); };
    }, [query, tenant]);
    function choose(card: SaleCustomerCard) {
        if (card.tenant_id !== tenant || status === 'saving' || status === 'uncertain')
            return;
        setName(card.name ?? '');
        setPhone(card.phone ?? '');
        setEmail(card.email ?? '');
        const supported = card.address?.country === 'US' ? card.address : null;
        const next = { line1: supported?.line1 ?? '', line2: supported?.line2 ?? '', city: supported?.city ?? '', region: supported?.region ?? '', postal_code: supported?.postal_code ?? '', country: 'US' as const };
        setAddress(next);
        if (method === 'shipment' && next.region)
            onRegionChange(next.region);
        setQuery('');
        setMatches([]);
    }
    const copy: Record<SaveState, string> = { editing: 'Enter a name and a valid phone number or email. Customer details save automatically after you pause.', saving: 'Saving customer…', saved: 'Customer saved. Purchases will appear in their company customer history.', uncertain: 'Customer save is not confirmed. Check the original save before continuing.', invalid: 'Check the customer name, email and phone number.', conflict: 'The email and phone match different customers. A manager needs to review this.', blocked: 'This customer record or your access needs a manager’s review.' };
    return <>
  <label className="mb-4 grid gap-2 text-sm"><WorkspaceText text="Find a saved customer"/><WorkspaceInput type="search" aria-label="Find customer by name or phone" value={query} onChange={e => setQuery(e.target.value)} placeholder="Name or phone number" maxLength={100} className={field}/></label>
  {lookup === 'searching' ? <p className="mb-4 text-sm text-slate-300"><WorkspaceText text="Finding customers…"/></p> : null}
  {lookup === 'unavailable' ? <p role="status" className="mb-4 text-sm text-amber-200"><WorkspaceText text="Customer search is unavailable. Try again shortly."/></p> : null}
  {lookup === 'ready' && !matches.length ? <p className="mb-4 text-sm text-slate-300"><WorkspaceText text="No matching saved customers. Enter the new customer below."/></p> : null}
  {matches.length ? <ul aria-label="Matching customers" className="mb-4 grid gap-2">{matches.map(card => <li key={card.customer_id}><WorkspaceButton type="button" disabled={status === 'saving' || status === 'uncertain'} onClick={() => choose(card)} className="min-h-12 w-full rounded-lg border border-slate-600 px-3 py-2 text-left text-sm disabled:opacity-40"><span className="block font-semibold">{card.name ?? 'Customer'} </span><span className="break-all text-slate-300">{card.phone ?? card.email ?? 'No contact recorded'}</span></WorkspaceButton></li>)}</ul> : null}
  <div className="grid gap-4 sm:grid-cols-2">
   <label className="grid gap-2 text-sm"><WorkspaceText text="Customer name"/><WorkspaceInput name="customerName" value={name} onChange={e => setName(e.target.value)} required maxLength={200} autoComplete="name" className={field}/></label>
   <label className="grid gap-2 text-sm"><WorkspaceText text="Phone"/><WorkspaceInput name="customerPhone" type="tel" value={phone} onChange={e => setPhone(e.target.value)} maxLength={200} required={!email.trim()} autoComplete="tel" className={field}/></label>
   <label className="grid gap-2 text-sm"><WorkspaceText text="Email"/><WorkspaceInput name="customerEmail" type="email" value={email} onChange={e => setEmail(e.target.value)} maxLength={200} required={method === 'shipment'} autoComplete="email" className={field}/></label>
   <label className="grid gap-2 text-sm"><WorkspaceText text="Pickup or delivery"/><WorkspaceSelect name="fulfillmentMethod" value={method} onChange={e => {
            const next = e.target.value as Props['method'];
            onMethodChange(next);
            if (next === 'shipment' && address.region)
                onRegionChange(address.region);
        }} className={field}><option value="local_handover"><WorkspaceText text="Customer pickup / handover"/></option><option value="shipment"><WorkspaceText text="Ship to customer"/></option></WorkspaceSelect></label>
  </div>
  <p role="status" className={`mt-3 text-sm ${status === 'saved' ? 'text-emerald-200' : status === 'editing' || status === 'saving' ? 'text-slate-300' : 'text-amber-200'}`}>{<WorkspaceText text={copy[status]}/>}</p>
  {status === 'uncertain' ? <WorkspaceButton type="button" className="mt-2 min-h-11 text-sm text-cyan-200 underline" onClick={() => {
                if (frozen.current)
                    void send(frozen.current);
            }}><WorkspaceText text="Check customer save"/></WorkspaceButton> : null}
  <details className="mt-4" open={method === 'shipment'}><summary className="min-h-11 cursor-pointer py-3 text-sm"><WorkspaceText text="Customer address"/>{method === 'shipment' ? <WorkspaceText text=" · required for shipping"/> : <WorkspaceText text=" · optional for pickup"/>}</summary>
   <div className="grid gap-4 sm:grid-cols-2">{(['line1', 'line2', 'city', 'postal_code'] as const).map(key => <label key={key} className="grid gap-2 text-sm">{{ line1: 'Street address', line2: 'Unit or suite', city: 'City', postal_code: 'ZIP code' }[key]}<WorkspaceInput name={{ line1: 'addressLine1', line2: 'addressLine2', city: 'addressCity', postal_code: 'addressPostalCode' }[key]} value={address[key]} onChange={e => setAddress(old => ({ ...old, [key]: e.target.value }))} required={method === 'shipment' && key !== 'line2'} maxLength={key === 'postal_code' ? 20 : 200} autoComplete={{ line1: 'address-line1', line2: 'address-line2', city: 'address-level2', postal_code: 'postal-code' }[key]} className={field}/></label>)}
   {method === 'local_handover' ? <label className="grid gap-2 text-sm"><WorkspaceText text="Address state"/><WorkspaceInput value={address.region} onChange={e => setAddress(old => ({ ...old, region: e.target.value.toUpperCase() }))} maxLength={2} placeholder="Two-letter state" autoComplete="address-level1" className={field}/></label> : null}</div>
  </details>
 </>;
}
