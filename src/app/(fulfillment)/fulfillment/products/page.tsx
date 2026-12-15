import {PeptideSectionFilter} from '@/components/fulfillment-operations/peptide-section-filter';
import {groupPeptideRows,sectionFilter} from '@/lib/fulfillment-inventory/peptide-sections';
import Link from "next/link";
import {CategoryTabs} from "@/components/fulfillment-operations/category-tabs";
import {categoryFilter,categoryLabel} from "@/lib/fulfillment-inventory/categories";
import { z } from "zod";
import { OperationsShell } from "@/components/fulfillment-operations/shell";
import { getFulfillmentSession, listFulfillmentWorkspaces } from "@/lib/fulfillment-operations/data";
import { canSwitchFulfillmentWorkspaces } from "@/lib/fulfillment-access/client-capabilities";
import { listFulfillmentAccessContexts } from "@/lib/fulfillment-access/data";
import { ProductSetupUnavailable, readProductSetup } from "@/lib/fulfillment-inventory/product-setup";
import { packLabel } from "@/lib/fulfillment-inventory/packs";
import { blendDisplayName } from "@/lib/fulfillment-inventory/blend-display";

export const dynamic = "force-dynamic";

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ client?: string; page?: string;category?:string;section?:string;search?:string }> }) {
  const query = await searchParams;
  const category=categoryFilter(query.category),section=sectionFilter(query.section),search=typeof query.search==='string'?query.search.trim().slice(0,120):'';
  const [session, workspaces, contexts] = await Promise.all([getFulfillmentSession(), listFulfillmentWorkspaces(), listFulfillmentAccessContexts()]);
  const clientId = query.client ? z.uuid().safeParse(query.client).success ? query.client : null : workspaces.length === 1 ? workspaces[0].id : null;
  const workspace = workspaces.find(item => item.id === clientId) ?? null;
  const providerWorkspace=contexts.providers.find(p=>p.status==='active'&&p.role==='provider_manager'&&p.tenant_id===clientId);
  const company=workspace??(providerWorkspace?{id:providerWorkspace.tenant_id,name:providerWorkspace.name}:null);
  const page = query.page === undefined ? 1 : /^[1-9]\d{0,6}$/.test(query.page) ? Number(query.page) : 0;
  let setup: Awaited<ReturnType<typeof readProductSetup>> | null = null;
  let unavailable = "Product setup is temporarily unavailable. No inventory has been changed.";
  if (company && page > 0 && page <= 1000000) {
    try { setup = await readProductSetup(company.id, page, category,section,search); }
    catch (error) {
      if (!(error instanceof ProductSetupUnavailable)) throw error;
      if (error instanceof ProductSetupUnavailable) unavailable = error.reason === "missing"
        ? "Product setup is not installed in this database. Its separate migration needs owner approval before it can be installed."
        : error.reason === "denied" ? "Product setup requires active fulfillment catalog management access. No permission has been granted automatically." : unavailable;
    }
  } else if (company) unavailable = "Choose a valid product-list page. No inventory has been changed.";
  return <OperationsShell providerWorkspace={providerWorkspace} canSwitchWorkspaces={canSwitchFulfillmentWorkspaces(contexts)} email={session.user.email ?? ""} platformAdmin={contexts.platform_admin} workspace={workspace} workspaces={workspaces}>
    <div className="mx-auto max-w-5xl text-slate-100">
      <Link href={company ? providerWorkspace?`/fulfillment/inventory?provider=${providerWorkspace.id}`:`/fulfillment/${company.id}/inventory` : "/fulfillment"} className="text-sm text-cyan-300">← Inventory</Link>
      <h1 className="mt-3 text-3xl font-semibold">Products and SKUs</h1>
      <p className="mt-2 text-sm text-slate-300">Define your products, single items and kits before receiving or publishing stock.</p>
      {company&&setup?<div className="mt-5 flex flex-wrap gap-4"><Link className="inline-flex min-h-11 items-center rounded-lg bg-cyan-300 px-4 py-3 font-semibold text-slate-950" href={`/fulfillment/products/new?client=${company.id}`}>Add product</Link><Link className="inline-flex min-h-11 items-center text-sm text-cyan-300 underline" href={`/fulfillment/prices?client=${company.id}`}>Selling prices</Link></div>:null}
      {company&&setup?<Link className="mt-3 inline-flex min-h-11 items-center text-sm text-cyan-300 underline" href={`/fulfillment/labels?client=${company.id}`}>Print registered SKU labels</Link>:null}
      {company&&!setup?<p role="alert" className="mt-5 rounded-xl border border-amber-700 p-5">{unavailable}</p>:null}
      {!company ? <section className="mt-8"><h2 className="text-xl font-semibold">Choose a business</h2><div className="mt-4 flex flex-wrap gap-3">{[...new Map([...contexts.providers.filter(p=>p.status==='active'&&p.role==='provider_manager').map(p=>({id:p.tenant_id,name:p.name})),...workspaces].map(c=>[c.id,c])).values()].map(item => <Link key={item.id} className="rounded-lg border border-slate-600 px-4 py-3 text-cyan-300" href={`/fulfillment/products?client=${item.id}`}>{item.name}</Link>)}</div></section> : <>
        {setup?<section className="mt-8" aria-label="Saved product packs"><h2 className="text-xl font-semibold">Saved product packs</h2><p className="mt-2 text-sm text-slate-400">Pack definitions are not stock balances. Receiving, quality review and catalog publication are separate steps.</p><p className="mt-2 text-xs text-slate-500">Research-area sections are discovery tags only; they do not change product category, compliance, pricing, stock, or approval status.</p>
          {setup.unclassified_product_count > 0 ? <p className="mt-4 rounded-lg border border-slate-600 p-4 text-sm">{setup.unclassified_product_count} existing products need separate pack review. Their SKUs and quantities have not been converted.</p> : null}
          <form action="/fulfillment/products" className="mt-5 flex flex-wrap items-end gap-3" role="search">
            <input type="hidden" name="client" value={company.id}/><input type="hidden" name="category" value={category}/><input type="hidden" name="section" value={section}/>
            <label className="grid w-full max-w-xl gap-2 text-sm">Search products, family codes or SKUs<input name="search" defaultValue={search} className="min-h-11 rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100" placeholder="Search by product name, code or SKU"/></label>
            <button className="min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950">Search</button>
            {search?<Link className="min-h-11 py-3 text-cyan-300 underline" href={`/fulfillment/products?client=${company.id}&category=${category}&section=${section}`}>Clear</Link>:null}
          </form>
          <CategoryTabs selected={category} href={value=>`/fulfillment/products?client=${company.id}&category=${value}&section=${section}${search?`&search=${encodeURIComponent(search)}`:''}`}/>
          <PeptideSectionFilter client={company.id} category={category} selected={section} search={search}/><div className="mt-5 grid gap-6">{groupPeptideRows(setup.products,p=>p.name,p=>p.subcategory).map(group=><section key={group.id} aria-label={group.label}><h3 className="mb-3 text-xl font-semibold text-cyan-200">{group.label}</h3><div className="grid gap-4">{group.rows.map(({row:product}) => <article key={product.product_id} className="min-w-0 rounded-xl border border-slate-600 bg-slate-900 p-5"><h3 className="break-words text-lg font-semibold">{blendDisplayName(product.name,product.family_code)}</h3><p className="mt-1 break-all text-sm text-slate-400">{product.family_code} · {product.status}</p><ul className="mt-3 grid gap-2">{product.variants.map(variant => <li key={variant.variant_id} className="break-words text-sm">{packLabel(variant.units_per_pack)} · <span className="font-mono">{variant.sku}</span> · {variant.inventory_only?'Inventory only - not for sale; no sale price supplied':`$${(variant.price_cents / 100).toFixed(2)} USD base/reference`} · {variant.status}{!variant.inventory_only&&variant.status!=='archived'&&product.status!=='archived'?<Link className="ml-2 inline-block min-h-11 py-3 text-cyan-300 underline" href={`/fulfillment/products/pricing?client=${company.id}&variant=${variant.variant_id}`}>Review pack tier pricing</Link>:null}</li>)}</ul>
            <p className="mt-2 text-sm text-slate-300">{categoryLabel(product.item_settings?.category)}</p>
            <Link className="inline-flex min-h-11 items-center text-sm text-cyan-200 underline" href={`/fulfillment/products/category?client=${company.id}&product=${product.product_id}`}>Category & tax</Link>
            {product.specification?<details className="mt-4 min-w-0 rounded-lg border border-slate-600 p-3"><summary className="min-h-11 cursor-pointer py-2 text-sm text-cyan-300">Original full specification</summary><p className="mt-2 whitespace-pre-wrap break-words text-sm">{product.specification.text}</p>{product.specification.source_reference?<p className="mt-2 break-words text-xs text-slate-400">Source reference: {product.specification.source_reference}</p>:null}<p className="mt-2 text-xs text-slate-400">Staff source record, not current sale or quality approval.</p></details>:null}
            {product.specification_correction?<details className="mt-4 min-w-0 rounded-lg border border-cyan-800 p-3"><summary className="min-h-11 cursor-pointer py-2 text-sm text-cyan-200">Current corrected specification — version {product.specification_correction.version}</summary><p className="mt-2 whitespace-pre-wrap break-words text-sm">{product.specification_correction.specification.text}</p>{product.specification_correction.specification.source_reference?<p className="mt-2 break-words text-xs text-slate-300">Staff-only source reference: {product.specification_correction.specification.source_reference}</p>:null}<p className="mt-2 break-all text-xs text-slate-400">Revision {product.specification_correction.revision_id}. Any original source record remains unchanged; current sale/quality approval is separate.</p></details>:null}
            <Link className="mt-3 inline-block min-h-11 py-3 text-sm text-cyan-300 underline" href={`/fulfillment/products/specification?client=${company.id}&product=${product.product_id}`}>{product.status==='draft'?'Review source correction or saved history':'Read your saved source corrections'}</Link>
            {product.status==='draft'?<Link className="ml-3 mt-3 inline-block min-h-11 py-3 text-sm text-cyan-300 underline" href={`/fulfillment/products/publication?client=${company.id}&product=${product.product_id}`}>Review catalog readiness</Link>:null}
          </article>)}</div></section>)}</div>
          {setup.total === 0 ? <p className="mt-5 text-sm text-slate-300">No registered products in this selection.</p> : null}
          <nav aria-label="Product list pages" className="mt-5 flex flex-wrap items-center gap-5 text-sm text-cyan-300">{page > 1 ? <Link href={`/fulfillment/products?client=${company.id}&category=${category}&section=${section}&page=${page - 1}${search?`&search=${encodeURIComponent(search)}`:''}`}>Previous page</Link> : null}<span className="text-slate-400">Page {page} · {setup.total} products</span>{page * 50 < setup.total ? <Link href={`/fulfillment/products?client=${company.id}&category=${category}&section=${section}&page=${page + 1}${search?`&search=${encodeURIComponent(search)}`:''}`}>Next page</Link> : null}</nav>
        </section>:null}
      </>}
    </div>
  </OperationsShell>;
}

