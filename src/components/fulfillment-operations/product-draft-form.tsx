"use client";

import { startTransition, useActionState, useRef, useState } from "react";
import { createProductDraftAction } from "@/app/(fulfillment)/fulfillment/products/actions";
import { PACK_SIZES, packLabel, packSku, type PackSize } from "@/lib/fulfillment-inventory/packs";
import {retainProductDraftUncertainty,type ProductDraftState} from "@/lib/fulfillment-inventory/product-setup-contracts";
import {INVENTORY_CATEGORIES} from "@/lib/fulfillment-inventory/categories";
import {useFormReady} from "@/lib/fulfillment-inventory/use-form-ready";

const field = "min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-100";
const button = "min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50";

export function ProductDraftForm({ tenantId, initialRequestId, available=true, unavailable='Product setup is unavailable.' }: { tenantId: string; initialRequestId: string; available?:boolean;unavailable?:string }) {
  const [requestId, setRequestId] = useState(initialRequestId);
  const [initiallyAvailable]=useState(available);
  if(!initiallyAvailable)return <p role="alert" className="text-amber-200">{unavailable}</p>;
  return <ProductDraftEditor key={tenantId + requestId} tenantId={tenantId} requestId={requestId} available={available} onNew={() => setRequestId(crypto.randomUUID())} />;
}

function ProductDraftEditor({ tenantId, requestId, onNew,available }: { tenantId: string; requestId: string; onNew: () => void;available:boolean }) {
  const [fields, setFields] = useState({ name: "", familyCode: "", classification: "", category:"", ageGate: "", complianceSummary: "", specificationText:"", specificationReference:"" });
  const [selected, setSelected] = useState<PackSize[]>([]);
  const [prices, setPrices] = useState<Record<PackSize, string>>({ 1: "", 6: "", 10: "", 12: "", 100: "" });
  const [modes,setModes]=useState<Record<PackSize,string>>({1:'',6:'',10:'',12:'',100:''});
  const lastSubmission = useRef<FormData | null>(null);
  const busy=useRef(false);
  const [state, action, pending] = useActionState(async (previous: ProductDraftState, submitted: FormData): Promise<ProductDraftState> => {
    // An uncertain response can follow a committed write. Keep the original
    // payload and key even while the visible controls are disabled for retry.
    const data = previous.uncertain && lastSubmission.current ? lastSubmission.current : submitted;
    lastSubmission.current = data;
    try { return retainProductDraftUncertainty(previous,await createProductDraftAction({}, data)); }
    catch { return { error: "Connection interrupted. Your details are kept. Retry the same save to confirm it.", uncertain: true }; }
    finally{busy.current=false;}
  }, {});
  const ready=useFormReady();
  const update = (name: keyof typeof fields, value: string) => setFields(current => ({ ...current, [name]: value }));
  if (state.saved) return <section role="status" aria-label="Product draft saved" className="rounded-xl border border-emerald-600 bg-slate-900 p-5">
    <h2 className="text-xl font-semibold text-emerald-300">Draft saved</h2>
    <p className="mt-2 text-sm text-slate-300">These SKUs are saved but hidden from customers. No inventory was received or published.</p>
    {state.saved.specification?<div className="mt-4 min-w-0 rounded-lg border border-slate-600 p-4"><h3 className="font-semibold">Saved full specification</h3><p className="mt-2 whitespace-pre-wrap break-words text-sm">{state.saved.specification.text}</p>{state.saved.specification.source_reference?<p className="mt-2 break-words text-sm text-slate-300">Source reference: {state.saved.specification.source_reference}</p>:null}<p className="mt-2 text-xs text-slate-400">Original staff record. This does not approve sale, classification or receiving.</p></div>:null}
    <ul className="mt-4 grid gap-2">{state.saved.variants.map(item => <li key={item.variant_id} className="break-words text-sm">{packLabel(item.units_per_pack)} · <span className="font-mono">{item.sku}</span> · {item.inventory_only?'Inventory only - not for sale; no sale price supplied':`$${(item.price_cents / 100).toFixed(2)} base/reference`}</li>)}</ul>
    <button type="button" disabled={!available} onClick={onNew} className={button + " mt-5"}>Add another product</button>
  </section>;
  // Dispatch manually so React's native form-action reset cannot clear visible
  // select/checkbox choices after a rejected or uncertain save.
  return <form method="post" onSubmit={event => {
    event.preventDefault();
    if(busy.current||pending||!ready||(!available&&!state.uncertain))return;
    const submitted = state.uncertain?lastSubmission.current:new FormData(event.currentTarget);
    if(!submitted)return;lastSubmission.current=submitted;busy.current=true;
    startTransition(() => action(submitted));
  }} aria-label="Create product draft" aria-describedby="draft-boundary" className="grid gap-5">
    <input type="hidden" name="tenantId" value={tenantId} /><input type="hidden" name="requestId" value={requestId} />
    <p id="draft-boundary" className="text-sm leading-relaxed text-slate-300">Create the product and choose its pack sizes. Prices are per single or whole kit. Saving a draft does not add stock, approve pricing or publish it.</p>
    <p className="text-sm text-slate-400">Choose inventory only when no sale price is supplied. For organization-tier businesses, sale-pack amounts here are base/reference amounts, not Tier 2 or Tier 3 approvals; approve those exact prices separately.</p>
    {!available?<p role="alert" className="text-sm text-amber-200">Current product setup could not be read. Existing details and retry key are retained; the server rechecks authority on retry.</p>:null}
    <fieldset disabled={!ready || pending || state.uncertain || !available} className="grid min-w-0 gap-4 disabled:opacity-70">
      <legend className="mb-3 text-lg font-semibold">1. Product details</legend>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">Product name<input className={field} name="name" required minLength={2} maxLength={120} value={fields.name} onChange={event => update("name", event.target.value)} /></label>
        <div className="grid gap-1 text-sm"><label htmlFor="product-family-code">Product code</label><input id="product-family-code" aria-describedby="product-family-help" className={field} name="familyCode" required maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9._\-]{0,31}" autoCapitalize="characters" spellCheck={false} value={fields.familyCode} onChange={event => update("familyCode", event.target.value)} /><p id="product-family-help" className="text-xs text-slate-400">One family code; each pack gets its own SKU.</p></div>
        <label className="grid gap-1 text-sm">Inventory category<select className={field} name="category" required value={fields.category} onChange={event=>{update("category",event.target.value);if(event.target.value!=="pharmaceuticals")setSelected(v=>v.filter(n=>n!==100));}}><option value="">Choose category</option>{INVENTORY_CATEGORIES.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
        <div className="grid gap-1 text-sm"><label htmlFor="product-classification">Product classification</label><select id="product-classification" className={field} name="classification" required value={fields.classification} onChange={event => update("classification", event.target.value)}><option value="">Choose classification</option><option value="research_only">Research only</option><option value="cosmetic">Cosmetic</option><option value="supplement">Supplement</option><option value="prescription">Prescription</option><option value="compounded">Compounded</option><option value="other_regulated">Other regulated</option></select></div>
        <div className="grid gap-1 text-sm"><label htmlFor="product-age-gate">Age restriction</label><select id="product-age-gate" className={field} name="ageGate" required value={fields.ageGate} onChange={event => update("ageGate", event.target.value)}><option value="">Choose age requirement</option><option value="required">Age verification required</option><option value="not-required">No age verification required</option></select></div>
      </div>
      <div className="grid min-w-0 gap-1 text-sm"><label htmlFor="product-specification-text">Full product specification (optional)</label><textarea id="product-specification-text" className={field+" min-h-28 py-2"} name="specificationText" maxLength={4000} value={fields.specificationText} onChange={event=>update("specificationText",event.target.value)} aria-describedby="product-specification-help" /></div>
      <p id="product-specification-help" className="text-xs text-slate-400">Keep the complete strength, formulation and physical package description here, even when the product name is shorter. Saved as plain text with this draft; it cannot be edited here later. Do not include passwords or private download links.</p>
      <div className="grid min-w-0 gap-1 text-sm"><label htmlFor="product-specification-reference">Specification source reference (optional)</label><input id="product-specification-reference" aria-describedby="product-specification-reference-help" className={field} name="specificationReference" maxLength={160} value={fields.specificationReference} onChange={event=>update("specificationReference",event.target.value)} /><p id="product-specification-reference-help" className="text-xs text-slate-400">For example, a supplier document and row. A reference requires the full specification above.</p></div>
      <label className="grid gap-1 text-sm">Review notes (optional)<textarea className={field + " min-h-20 py-2"} name="complianceSummary" maxLength={2000} value={fields.complianceSummary} onChange={event => update("complianceSummary", event.target.value)} /></label>
      <h3 className="mt-2 text-lg font-semibold">2. Choose pack sizes and their use</h3>
      <div className="grid gap-3 sm:grid-cols-2">{PACK_SIZES.filter(size=>size!==100||fields.category==="pharmaceuticals").map(size => {
        const checked = selected.includes(size);
        let sku = "Enter a valid product code to preview the SKU.";
        try { sku = packSku(fields.familyCode, size); } catch { /* Preview is not an assigned SKU. */ }
        return <div key={size} className="min-w-0 rounded-xl border border-slate-600 bg-slate-950 p-4">
          <label className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold"><input type="checkbox" className="h-5 w-5" name="packSize" value={size} checked={checked} onChange={event => {setSelected(current => event.target.checked ? [...current, size] : current.filter(value => value !== size));setModes(current=>({...current,[size]:''}));setPrices(current=>({...current,[size]:''}));}} />{packLabel(size)}</label>
          <p className="mb-3 break-all font-mono text-xs text-slate-400" aria-label={`${packLabel(size)} SKU preview`}>{sku}</p>
          <div className="grid gap-1 text-sm"><label htmlFor={`pack-sale-mode-${size}`}>Use for {packLabel(size)}</label><select id={`pack-sale-mode-${size}`} name={`saleMode_${size}`} className={field} required={checked} disabled={!checked} value={modes[size]} onChange={event=>{setModes(current=>({...current,[size]:event.target.value}));setPrices(current=>({...current,[size]:''}));}}><option value="">Choose explicitly</option><option value="sale">For sale</option><option value="inventory">Inventory only - not for sale</option></select></div>
          {modes[size]==='inventory'?<p className="mt-3 text-sm text-amber-200">Inventory only - not for sale. No price is supplied or inferred. This designation cannot be changed here after saving.</p>:<label className="mt-3 grid gap-1 text-sm">Price for {packLabel(size)} (USD)<input className={field} name={`price_${size}`} inputMode="decimal" type="text" required={checked&&modes[size]==='sale'} disabled={!checked||modes[size]!=='sale'} pattern="[0-9]{1,8}(\.[0-9]{1,2})?" value={prices[size]} onChange={event => setPrices(current => ({ ...current, [size]: event.target.value }))} /></label>}
        </div>;
      })}</div>
    </fieldset>
    {state.error ? <p role="alert" className="rounded-lg border border-amber-500 bg-slate-900 p-4 text-sm text-amber-200">{state.error}</p> : null}
    <div className="flex flex-wrap items-center gap-4"><button type="submit" className={button} disabled={!ready || pending || !selected.length || (!available&&!state.uncertain)}>{pending ? "Saving…" : state.uncertain ? "Retry same save" : "Save hidden draft"}</button>
      {state.uncertain ? <a href={`/fulfillment/products?client=${tenantId}`} target="_blank" rel="noopener noreferrer" className="text-sm text-cyan-300 underline">Review saved products</a> : null}</div>
    {state.uncertain?<p className="text-sm text-amber-200">Keep this page open. The original details and key stay locked, even after a denied retry. Do not create another draft.</p>:null}
  </form>;
}
