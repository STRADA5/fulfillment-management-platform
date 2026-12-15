"use client";
import {PriceSheetSearchResults} from './price-sheet-search-results';
import { WorkspaceButton, WorkspaceInput, WorkspaceSelect, WorkspaceText } from "@/components/localization/workspace-language";
import { useMemo, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { CustomerContactFields } from './customer-contact-fields';
import { createApprovedPosQuoteAction } from '@/app/(fulfillment)/fulfillment/pos/approved-actions';
import type { PosSellerWorkspace } from '@/lib/fulfillment-pos/contracts';
import { initialRegisterId, operableRegisters } from '@/lib/fulfillment-pos/order-readiness';
import { allocateSaleDraft, groupSaleCatalog, saleDraftQuantity, saleLinePreview } from '@/lib/fulfillment-pos/walk-up-sale';
import {approvedPackagePrice,activeSellingPriceModes,priceModeLabel,salePackageName,type SellingPriceMode} from '@/lib/fulfillment-pos/approved-prices';
import {parseShippingCharge} from '@/lib/fulfillment-pos/approved-quote-input';
const field = 'min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 text-sm text-slate-100';
const panel = 'min-w-0 rounded-xl border border-slate-700 bg-slate-900 p-5';
const money = (cents: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
function Checkout({ disabled }: {
    disabled: boolean;
}) { const { pending } = useFormStatus(); return <WorkspaceButton type="submit" disabled={disabled || pending} className="min-h-12 w-full rounded-lg bg-cyan-300 px-5 font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-40">{pending ? <WorkspaceText text="Reviewing checkout…"/> : <WorkspaceText text="Checkout"/>}</WorkspaceButton>; }
export function WalkUpSaleForm({ clientTenantId, workspace, workspaceName, requestId }: {
    clientTenantId: string;
    workspace: PosSellerWorkspace;
    workspaceName: string;
    requestId: string;
}) {
    const registers = operableRegisters(workspace);
    const [registerId, setRegisterId] = useState(() => initialRegisterId(workspace));
    const [priceMode, setPriceMode] = useState<SellingPriceMode>('retail');
    const [search, setSearch] = useState('');
    const [category, setCategory] = useState('all');
    const [packages, setPackages] = useState<Record<string, string>>({});
    const [cart, setCart] = useState<Record<string, number>>({});
    const [method, setMethod] = useState<'local_handover' | 'shipment'>('local_handover');
    const [region, setRegion] = useState(''), [customerReady, setCustomerReady] = useState(false);
    const [shippingCharge,setShippingCharge]=useState('0.00');
    const shipping=method==='shipment'?parseShippingCharge(shippingCharge):0;
    const shippingPolicyReady=shipping===0||Boolean((workspace.shipping_tax_policies??[]).some(p=>p.region===region));
    const register = registers.find(r => r.id === registerId);
    const groups = useMemo(() => groupSaleCatalog(workspace.catalog, search, category), [workspace.catalog, search, category]);
    const categories = useMemo(() => ['all', ...new Set(workspace.catalog.map(i => i.category_name ?? 'Other'))], [workspace.catalog]);
    const book=workspace.approved_prices;
    const priceModes=activeSellingPriceModes(book);
    const price = (item: PosSellerWorkspace['catalog'][number]) => approvedPackagePrice(book,item.variant_id,priceMode);
    const rows = workspace.catalog.flatMap(item => cart[item.variant_id] > 0 ? [{ item, quantity: cart[item.variant_id], amount: saleLinePreview(price(item), cart[item.variant_id]) }] : []);
    const completePrices = rows.length > 0 && rows.every(r => r.amount !== null);
    const subtotal = completePrices ? rows.reduce((sum, r) => sum + r.amount!, 0) : null;
    const lines = rows.flatMap(r => allocateSaleDraft(r.item, register?.location_id, r.quantity));
    const completeStock = rows.length > 0 && lines.reduce((sum, l) => sum + l.quantity, 0) === rows.reduce((sum, r) => sum + r.quantity, 0);
    const checkoutReady = customerReady && Boolean(book?.configured) && Boolean(register) && completePrices && completeStock && lines.length <= 100
        && subtotal !== null && shipping!==null && subtotal+shipping<=2000000000 && shippingPolicyReady;
    function quantity(id: string, value: number) {
        const n = saleDraftQuantity(value);
        setCart(old => {
            const next = { ...old };
            if (n)
                next[id] = n;
            else
                delete next[id];
            return next;
        });
    }
    return <section aria-labelledby="new-sale-heading" className="mt-8 text-slate-100">
  <p className="text-sm font-medium text-cyan-200"><WorkspaceText text="Selling for "/>{workspaceName}</p>
  <h2 id="new-sale-heading" className="mt-2 text-2xl font-semibold"><WorkspaceText text="New sale"/></h2>
  <p className="mt-2 text-sm text-slate-300"><WorkspaceText text="Enter the customer, add products, then review checkout."/></p>
  <form action={createApprovedPosQuoteAction} className="mt-6 grid gap-6" onKeyDown={event => {
            if (event.key === 'Enter' && event.target instanceof HTMLInputElement && ['search', 'number'].includes(event.target.type))
                event.preventDefault();
        }}>
   <WorkspaceInput type="hidden" name="quoteRequestId" value={requestId}/>{priceMode==='top_tier'&&book?.configured&&book.top_tier?<WorkspaceInput type="hidden" name="namedSheetJson" value={JSON.stringify(book.top_tier.reference)}/>:null}<WorkspaceInput type="hidden" name="clientTenantId" value={clientTenantId}/>
   <WorkspaceInput type="hidden" name="registerId" value={register?.id ?? ''}/><WorkspaceInput type="hidden" name="locationId" value={register?.location_id ?? ''}/>
   <WorkspaceInput type="hidden" name="bookId" value={book?.configured?book.book_id:''}/><WorkspaceInput type="hidden" name="bookVersion" value={book?.configured?book.book_version:''}/><WorkspaceInput type="hidden" name="expectedSubtotalCents" value={subtotal??''}/><WorkspaceInput type="hidden" name="linesJson" value={JSON.stringify(lines)}/>
   <WorkspaceInput type="hidden" name="shippingCents" value={shipping??''}/>
   <fieldset className={panel}><legend className="px-2 text-lg font-semibold"><WorkspaceText text="1. Customer"/></legend>
    <CustomerContactFields tenant={clientTenantId} method={method} region={region} onMethodChange={setMethod} onRegionChange={setRegion} onReadyChange={setCustomerReady}/>
    <div className="mt-4 grid gap-4 sm:grid-cols-2"><label className="grid gap-2 text-sm"><WorkspaceText text="Pricing"/><WorkspaceSelect aria-label="Pricing" name="priceMode" value={priceMode} onChange={e => setPriceMode(e.target.value as SellingPriceMode)} className={field}>{priceModes.map(mode=><option key={mode} value={mode}><WorkspaceText text={priceModeLabel(mode)}/></option>)}</WorkspaceSelect></label><label className="grid gap-2 text-sm">{method === 'shipment' ? <WorkspaceText text="Delivery state"/> : <WorkspaceText text="Sale state"/>}<WorkspaceInput name="region" value={region} onChange={e => setRegion(e.target.value.toUpperCase())} required minLength={2} maxLength={2} placeholder="Two-letter state" autoComplete={method === 'shipment' ? 'address-level1' : 'off'} className={field}/></label></div>
    {!book?.configured?<p role="status" className="mt-4 text-sm text-amber-200"><WorkspaceText text="Approved selling prices are needed before checkout. You can prepare a draft."/></p>:null}
   </fieldset>
   <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_23rem]">
    <section className={panel} aria-labelledby="sale-products-heading"><h3 id="sale-products-heading" className="text-lg font-semibold"><WorkspaceText text="2. Add products"/></h3>
     <label className="mt-4 grid gap-2 text-sm"><WorkspaceText text="Search inventory"/><WorkspaceInput type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Product, package, or SKU" className={field}/></label>
     <div className="mt-3 flex max-w-full gap-2 overflow-x-auto pb-2" aria-label="Product categories">{categories.map(c => <WorkspaceButton key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={`min-h-11 shrink-0 rounded-lg border px-3 text-sm ${category === c ? 'border-cyan-300 bg-cyan-300 text-slate-950' : 'border-slate-600 text-slate-200'}`}>{c === 'all' ? <WorkspaceText text="All"/> : <WorkspaceText text={c}/>}</WorkspaceButton>)}</div>
     <div className="mt-4 grid gap-3">{groups.map(group => {
            const item = group.items.find(i => i.variant_id === packages[group.productId]) ?? group.items[0];
            const selected = cart[item.variant_id] ?? 0;
            const available = register ? item.batches.filter(b => b.location_id === register.location_id).reduce((sum, b) => sum + b.quantity_on_hand, 0) : null;
            const itemPrice = price(item);
            const reference=book?.configured?book.variants.find(v=>v.variant_id===item.variant_id):null;
            return <article key={group.productId} className="grid min-w-0 gap-4 rounded-lg border border-slate-600 p-4 sm:grid-cols-[minmax(0,1fr)_9rem]">
       <div className="min-w-0"><h4 className="break-words font-semibold">{group.name}</h4><label className="mt-3 grid gap-2 text-xs"><WorkspaceText text="Package"/><WorkspaceSelect aria-label={`Package for ${group.name}`} value={item.variant_id} onChange={e => setPackages(old => ({ ...old, [group.productId]: e.target.value }))} className={field}>{group.items.map(i => <option key={i.variant_id} value={i.variant_id}>{salePackageName(book,i.variant_id,i.variant_name).toLowerCase() === 'default' ? <WorkspaceText text="Standard package"/> : salePackageName(book,i.variant_id,i.variant_name)}{i.sku ? ` · ${i.sku}` : ''}</option>)}</WorkspaceSelect></label><p className="mt-2 text-sm">{itemPrice ? <WorkspaceText text="{0} per package" values={{ "0": String(money(itemPrice.each)) }}/> : <WorkspaceText text="Price pending"/>}</p><p className={`mt-1 text-xs ${available === 0 ? 'text-amber-200' : 'text-slate-300'}`}>{available === null ? <WorkspaceText text="Choose a selling register to check availability"/> : available > 0 ? <WorkspaceText text="{0} packages available here" values={{ "0": String(available) }}/> : <WorkspaceText text="Not available at this location"/>}</p></div>
       <div className="grid content-center gap-2"><label className="text-xs" htmlFor={`sale-qty-${item.variant_id}`}><WorkspaceText text="Quantity"/></label><div className="flex items-center gap-1"><WorkspaceButton type="button" aria-label={`Decrease ${salePackageName(book,item.variant_id,item.variant_name)} ${group.name}`} disabled={!selected} onClick={() => quantity(item.variant_id, selected - 1)} className="min-h-11 min-w-9 rounded-lg border border-slate-600 disabled:opacity-40">−</WorkspaceButton><WorkspaceInput id={`sale-qty-${item.variant_id}`} type="number" min={0} max={1000000} value={selected} onChange={e => quantity(item.variant_id, Number(e.target.value))} className={`${field} min-w-0 px-1 text-center`}/><WorkspaceButton type="button" aria-label={`Increase ${salePackageName(book,item.variant_id,item.variant_name)} ${group.name}`} onClick={() => quantity(item.variant_id, selected + 1)} className="min-h-11 min-w-9 rounded-lg border border-slate-600">+</WorkspaceButton></div></div>
       {reference?<details className="text-xs text-slate-300 sm:col-span-2"><summary className="min-h-11 cursor-pointer py-3"><WorkspaceText text="Compare prices"/></summary><dl className="grid grid-cols-2 gap-2">{priceModes.map(mode=><div key={mode}><dt><WorkspaceText text={priceModeLabel(mode)}/></dt><dd>{reference[mode]?money(reference[mode].unit_price_cents):<WorkspaceText text="Price pending"/>}</dd></div>)}{book?.configured&&book.can_view_costs===true&&reference.actual_cost_ten_cents!==null?<div><dt><WorkspaceText text="Actual cost · kit of 10 · reference only"/></dt><dd>{money(reference.actual_cost_ten_cents)}</dd></div>:null}</dl></details>:null}
      </article>;
        })}</div>{!groups.length ? <p className="mt-4 text-sm text-slate-300"><WorkspaceText text="No sale-ready inventory matches this search."/></p> : null}{!groups.length&&search.trim()?<PriceSheetSearchResults book={book} query={search} mode={priceMode} tenant={clientTenantId}/>:null}
    </section>
    <aside className={`${panel} xl:sticky xl:top-24`} aria-labelledby="sale-invoice-heading"><div className="flex flex-wrap items-center justify-between gap-3"><h3 id="sale-invoice-heading" className="text-lg font-semibold"><WorkspaceText text="3. Invoice preview"/></h3><span className="rounded-full border border-amber-500 px-3 py-1 text-xs text-amber-200"><WorkspaceText text="Draft · not paid"/></span></div>
     <p className="mt-3 text-sm text-slate-300">{workspaceName} · <WorkspaceText text={priceModeLabel(priceMode)}/></p>
     <ul className="mt-4 grid gap-4">{rows.map(r => <li key={r.item.variant_id} className="min-w-0 border-b border-slate-700 pb-3"><p className="break-words text-sm font-medium">{r.item.product_name} · {salePackageName(book,r.item.variant_id,r.item.variant_name)}</p><div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm"><span>{r.quantity}<WorkspaceText text=" package"/>{r.quantity === 1 ? '' : 's'} · {r.amount === null ? <WorkspaceText text="Price pending"/> : money(r.amount)}</span><WorkspaceButton type="button" onClick={() => quantity(r.item.variant_id, 0)} className="min-h-11 text-cyan-200 underline" aria-label={`Remove ${r.item.product_name} ${salePackageName(book,r.item.variant_id,r.item.variant_name)}`}><WorkspaceText text="Remove"/></WorkspaceButton></div></li>)}</ul>
     {!rows.length ? <p className="my-5 text-sm text-slate-300"><WorkspaceText text="Choose products to build the invoice."/></p> : null}
     <div className="mt-5 flex justify-between gap-3 font-semibold"><span><WorkspaceText text="Subtotal before tax"/></span><span>{subtotal === null ? '—' : money(subtotal)}</span></div>
     {method==='shipment'?<label className="mt-4 grid gap-2 text-sm"><WorkspaceText text="Shipping charge (USD)"/><WorkspaceInput aria-label="Shipping charge (USD)" inputMode="decimal" value={shippingCharge} onChange={e=>setShippingCharge(e.target.value)} maxLength={10} className={field}/></label>:null}
     <div className="mt-3 flex justify-between gap-3 text-sm"><span><WorkspaceText text="Shipping"/></span><span>{shipping===null?'—':money(shipping)}</span></div><div className="mt-3 flex justify-between gap-3 font-semibold"><span><WorkspaceText text="Total before tax"/></span><span>{subtotal===null||shipping===null?'—':money(subtotal+shipping)}</span></div>
     {!shippingPolicyReady&&shipping!==null?<p className="mt-3 text-sm text-amber-200"><WorkspaceText text="Shipping tax setup is needed before checkout."/></p>:null}
     <p className="mt-3 text-xs leading-relaxed text-slate-300"><WorkspaceText text="You’ll review the final total before payment. This draft does not reserve stock or record a sale."/></p>
     <details className="mt-5"><summary className="min-h-11 cursor-pointer py-3 text-sm"><WorkspaceText text="Sale setup"/></summary><label className="grid gap-2 text-sm"><WorkspaceText text="Selling register"/><WorkspaceSelect value={register?.id ?? ''} onChange={e => setRegisterId(e.target.value)} className={field}>{!register ? <option value=""><WorkspaceText text="No selling register available"/></option> : null}{registers.map(r => <option key={r.id} value={r.id}>{r.name} · {r.location_name}</option>)}</WorkspaceSelect></label>{!register ? <a href={`?client=${clientTenantId}&setup=1#pos-setup`} className="mt-2 inline-flex min-h-11 items-center text-sm text-cyan-200 underline"><WorkspaceText text="Set up checkout"/></a> : null}</details>
     <div className="mt-5"><Checkout disabled={!checkoutReady}/></div>{rows.length > 0 && !checkoutReady ? <p className="mt-3 text-sm text-amber-200">{!customerReady ? <WorkspaceText text="Save the customer details before checkout."/> : !register ? <WorkspaceText text="A selling register is needed before checkout."/> : !completePrices ? <WorkspaceText text="Approved prices are needed for every selected package."/> : !completeStock ? <WorkspaceText text="Review stock at this selling location before checkout."/> : <WorkspaceText text="Review the order before checkout."/>}</p> : null}
    </aside>
   </div>
  </form>
 </section>;
}
