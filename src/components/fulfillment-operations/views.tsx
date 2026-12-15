import { WorkspaceText } from "@/components/localization/workspace-language";
import Link from "next/link";
import { CategoryTabs } from "./category-tabs";
import { categoryFilter } from "@/lib/fulfillment-inventory/categories";
import type { OperationsSnapshot } from "@/lib/fulfillment-operations/data";
import { operationFilters } from "@/lib/fulfillment-operations/filters";
import type { OrderReadiness } from "@/lib/fulfillment-pos/order-readiness";
import { OrderEntryNotice } from "@/components/fulfillment-pos/order-entry-notice";
import { toDisplayLabel } from "@/lib/utils";
import { PageHeading } from "./page-heading";
import { TrackingForm } from "./tracking-form";
import { ClientHome } from "./client-home";
import { normalizeBlendCompositionName } from "@/lib/fulfillment-inventory/blend-display";
export function OperationsView({ snapshot, view, readiness, clientView = false, invoicesEnabled = false, openingCountsEnabled = false, }: {
    snapshot: OperationsSnapshot;
    view: string;
    readiness?: OrderReadiness;
    clientView?: boolean;
    invoicesEnabled?: boolean;
    openingCountsEnabled?: boolean;
}) {
    const { workspace, metrics, orders, inventory, shipments, filter, totals, page, stock } = snapshot;
    const category = categoryFilter(snapshot.category);
    const categoryQuery = view === "inventory" ? `&category=${category}` : "";
    const base = `/fulfillment/${workspace.id}`;
    const pageSize = view === "inventory" ? 200 : 100;
    const total = view === "orders" ? totals.orders : view === "inventory" ? (filter === "low-stock" ? totals.stock : totals.inventory)
        : filter === "ready" ? totals.orders : filter === "today" ? totals.shipments : Math.max(totals.orders, totals.shipments);
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const activeLabel = operationFilters[view]?.find((item) => item.value === filter)?.label;
    const titles: Record<string, string> = {
        dashboard: "Dashboard",
        orders: "Orders",
        inventory: "Inventory",
        shipments: "Fulfillment queue",
    };
    const ready = orders.filter((o) => o.released && !o.compliance_hold && ["paid", "processing"].includes(o.status));
    if (clientView && view === "dashboard")
        return <ClientHome snapshot={snapshot} readiness={readiness}/>;
    return (<>
      <PageHeading title={clientView && view === "inventory" ? "My inventory" : titles[view]} description={view === "shipments"
            ? `Packing, verification, and dispatch for ${workspace.name}.`
            : view === "inventory" ? clientView ? `Stock received by ${workspace.name}. Shop supplier stock and track deliveries under Purchases.` : `Inventory across ${workspace.name}, including stock outside POS locations.`
                : `Bulk and POS orders for ${workspace.name}.`}/>
      {(view === "dashboard" || view === "orders") && snapshot.pos_enabled && readiness ? <OrderEntryNotice tenantId={workspace.id} readiness={readiness}/> : null}
      {view === "inventory" ? <CategoryTabs selected={category} href={value => `${base}/inventory?filter=${filter}&category=${value}`}/> : null}
      {view !== "dashboard" ? <nav aria-label="Filter records" className="mt-6 flex flex-wrap gap-2">{operationFilters[view]?.map((item) => <Link key={item.value} aria-current={filter === item.value ? "page" : undefined} href={`${base}/${view}?filter=${item.value}${categoryQuery}`} className={`inline-flex min-h-11 items-center rounded-lg border px-4 text-sm font-medium ${filter === item.value ? "border-cyan-300 bg-cyan-50" : "border-slate-200 bg-white"}`}>{<WorkspaceText text={item.label}/>}</Link>)}</nav> : null}
      {view === "dashboard" && (<>
          <section className="mt-8" aria-labelledby="daily-work-heading">
            <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 id="daily-work-heading" className="text-xl font-semibold"><WorkspaceText text="Daily work"/></h2><p className="text-sm text-slate-500"><WorkspaceText text="Bulk and POS orders · all open work"/></p></div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {[
                { label: "Ready to pack", count: metrics.awaiting_fulfillment, detail: "Payment confirmed · released", href: `${base}/shipments?filter=ready` },
                { label: "Awaiting payment", count: metrics.awaiting_payment, detail: "Pending, authorized, or failed", href: `${base}/orders?filter=payment` },
                { label: "Orders on hold", count: metrics.held_orders, detail: "Review before fulfillment", href: `${base}/orders?filter=held` },
                { label: "Low stock", count: metrics.low_stock_products, detail: "Tracked products at or below threshold", href: `${base}/inventory?filter=low-stock` },
                { label: "Expiring soon", count: metrics.inventory_expiring, detail: "Available stock · next 30 days (UTC)", href: `${base}/inventory?filter=expiring` },
                { label: "Batches needing review", count: metrics.inventory_review, detail: "Quarantined, held, recalled, or expired", href: `${base}/inventory?filter=review` },
            ].map(({ label, count, detail, href }) => (<Link key={label} href={href} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm hover:border-cyan-300">
                <h3 className="text-sm font-medium text-slate-600">{<WorkspaceText text={label}/>} <span aria-hidden="true">→</span></h3>
                <p className="mt-3 text-3xl font-semibold tabular-nums">{count.toLocaleString("en-US")}</p>
                <p className="mt-2 text-xs text-slate-500">{<WorkspaceText text={detail}/>}</p>
              </Link>))}
            </div>
            {metrics.open_orders === 0 && metrics.inventory_review === 0 && metrics.inventory_expiring === 0 && metrics.low_stock_products === 0 ? <p className="mt-4 text-sm text-slate-600"><WorkspaceText text="No additional location-owned order or stock warnings in this view."/></p> : null}
          </section>
          <section aria-label="Workspace summary" className="mt-6 grid gap-3 sm:grid-cols-3">
            {[
                { label: "Open orders", count: metrics.open_orders, detail: "Bulk and POS", href: `${base}/orders?filter=open` },
                { label: "Owned inventory batches", count: metrics.inventory_batches, detail: "Stock owned by this workspace", href: `${base}/inventory` },
                { label: "Shipments today", count: metrics.shipments_today, detail: "Bulk and POS · UTC day", href: `${base}/shipments?filter=today` },
            ].map(({ label, count, detail, href }) => <Link key={label} href={href} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-4"><div><h2 className="text-sm font-medium">{<WorkspaceText text={label}/>} <span aria-hidden="true">→</span></h2><p className="mt-1 text-xs text-slate-500">{<WorkspaceText text={detail}/>}</p></div><p className="text-xl font-semibold tabular-nums">{count.toLocaleString("en-US")}</p></Link>)}
          </section>
          <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold"><WorkspaceText text="Recent orders"/></h2><Link href={`${base}/orders`} className="inline-flex min-h-11 items-center text-sm text-blue-700"><WorkspaceText text="View all orders →"/></Link></div>
            {orders.slice(0, 10).map((o) => (<Link key={o.id} href={`${base}/orders#order-${o.id}`} className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-t border-slate-200 py-3 text-sm"><span>{o.order_number} <span className="text-slate-500">· {o.source === "pos" ? <WorkspaceText text="POS"/> : <WorkspaceText text="Bulk"/>}</span></span><span className="text-slate-600">{<WorkspaceText text={toDisplayLabel(o.status)}/>}</span></Link>))}
            {!orders.length && (<p className="mt-2 text-sm text-slate-500"><WorkspaceText text="No bulk or POS orders yet. Submitted orders will appear here."/></p>)}
          </section>
        </>)}
      {view === "orders" && (<section className="mt-6 rounded border border-slate-200 bg-white p-5">
          <h2 className="text-xl font-semibold">{filter === "all" ? <WorkspaceText text="Submitted orders"/> : <WorkspaceText text={activeLabel}/>}</h2>
          <ListCount page={page} pageSize={pageSize} shown={orders.length} total={totals.orders} noun="orders"/>
          {orders.map((o) => (<article id={`order-${o.id}`} key={o.id} className="mt-4 scroll-mt-24 border-t border-slate-200 pt-4">
              <h3 className="font-semibold">{o.order_number}</h3>
              {invoicesEnabled ? <Link className="mr-5 inline-flex min-h-11 items-center text-sm text-cyan-200 underline" href={`${base}/orders/${o.id}/invoice`}><WorkspaceText text="Invoice"/></Link> : null}
              {o.released && !o.compliance_hold && !["cancelled", "refunded"].includes(o.status) ? <Link className="inline-flex min-h-11 items-center text-sm text-blue-700" href={`${base}/orders/${o.id}/packing-sheet`}><WorkspaceText text="Packing sheet →"/></Link> : null}
              {o.submitted_by_code ? <p className="mt-1 text-sm text-slate-600"><WorkspaceText text="Submitted by "/><span className="font-mono">{o.submitted_by_code}</span></p> : null}
              <p className="text-sm">
                {o.source === "pos" ? <WorkspaceText text="POS order"/> : <WorkspaceText text="Bulk order"/>} · {<WorkspaceText text={toDisplayLabel(o.status)}/>} ·{" "}
                {o.compliance_hold ? <WorkspaceText text="On hold — review required"/> : o.released ? <WorkspaceText text="Payment confirmed"/> : <WorkspaceText text="Not released"/>}
              </p>
              <ul className="mt-2 text-sm">
                {o.items.map((i, index) => (<li key={index}>
                    {i.name} · {i.sku} · {i.quantity}<WorkspaceText text=" units"/></li>))}
              </ul>
            </article>))}
          {!orders.length && (<p className="mt-2 text-sm text-slate-600">{filter === "all" ? <WorkspaceText text="No bulk or POS orders have been submitted."/> : <WorkspaceText text="No orders match this filter."/>}</p>)}
        </section>)}
      {view === "inventory" && filter !== "low-stock" && (<section className="mt-6 rounded border border-slate-200 bg-white p-5">
          <h2 className="text-xl font-semibold">{filter === "review" ? <WorkspaceText text="Batches needing review"/> : filter === "expiring" ? <WorkspaceText text="Expiring soon"/> : <WorkspaceText text="Inventory lots"/>}</h2>
          {openingCountsEnabled ? <Link href={`/fulfillment/inventory/opening-counts?client=${workspace.id}`} className="mt-3 inline-flex min-h-11 items-center text-sm text-cyan-200 underline"><WorkspaceText text="Review opening inventory counts"/></Link> : null}
          <ListCount page={page} pageSize={pageSize} shown={inventory.length} total={totals.inventory} noun="batches"/>
          {filter === "review" ? <p className="mt-2 text-sm text-slate-600"><WorkspaceText text="Stocked batches marked quarantined, held, recalled, or expired, including lots past their expiry date (UTC)."/></p> : null}
          {filter === "expiring" ? <p className="mt-2 text-sm text-slate-600"><WorkspaceText text="Available stock expiring today through the next 30 days (UTC), earliest expiry first. Review usage and replenishment before these lots expire."/></p> : null}
          <div className="overflow-x-auto">
            <table className="mt-4 w-full text-left text-sm">
              <thead>
                <tr>
                  {["Product", "SKU", "Lot", "Status", "Expires", "Quantity"].map((h) => (<th className="p-2" key={h}>
                      {h}
                    </th>))}
                </tr>
              </thead>
              <tbody>
                {inventory.map((b) => (<tr className="border-t border-slate-200" key={b.id}>
                    <td className="p-2">{normalizeBlendCompositionName(b.name)}</td>
                    <td className="p-2">{b.sku ?? "—"}</td>
                    <td className="p-2">{b.lot_number}</td>
                    <td className="p-2">{<WorkspaceText text={toDisplayLabel(b.status)}/>}{b.needs_review && b.status === "available" ? <WorkspaceText text=" · Expired — review required"/> : ""}</td>
                    <td className="p-2">{b.expires_at ?? "Not recorded"}</td>
                    <td className="p-2">{b.quantity_available}</td>
                  </tr>))}
              </tbody>
            </table>
          </div>
          {!inventory.length && (<p className="mt-2 text-sm text-slate-600">{filter === "review" ? <WorkspaceText text="No stocked batches are flagged for review."/> : filter === "expiring" ? <WorkspaceText text="No available stocked batches expire in the next 30 days."/> : <WorkspaceText text="No inventory lots."/>}</p>)}
        </section>)}
      {view === "inventory" && filter === "low-stock" ? <section className="mt-6 rounded border border-slate-200 bg-white p-5">
        <h2 className="text-xl font-semibold"><WorkspaceText text="Low-stock products"/></h2>
        <p className="mt-2 text-sm text-slate-600"><WorkspaceText text="Products with inventory records at or below their configured threshold (default 10 units). Counts exclude unavailable and expired lots and already account for reserved stock. Compare variants before replenishing."/></p>
        <ListCount page={page} pageSize={pageSize} shown={stock.length} total={totals.stock} noun="products"/>
        <div className="overflow-x-auto"><table className="mt-4 w-full text-left text-sm"><thead><tr>{["Product", "Available units", "Threshold", "Status"].map(label => <th key={label} className="p-2">{<WorkspaceText text={label}/>}</th>)}</tr></thead><tbody>{stock.map(product => <tr key={product.id} className="border-t border-slate-200"><td className="p-2">{normalizeBlendCompositionName(product.name)}</td><td className="p-2">{product.available_quantity.toLocaleString("en-US")}</td><td className="p-2">{product.threshold.toLocaleString("en-US")}</td><td className="p-2">{product.available_quantity === 0 ? <WorkspaceText text="Out of stock"/> : <WorkspaceText text="Low stock"/>}</td></tr>)}</tbody></table></div>
        {!stock.length ? <p className="mt-3 text-sm text-slate-600"><WorkspaceText text="No tracked products are below their stock threshold."/></p> : null}
      </section> : null}
      {view === "shipments" && (<>
          {filter !== "ready" ? <section className="mt-6 rounded border border-slate-200 bg-white p-5">
            <h2 className="text-xl font-semibold">{filter === "today" ? <WorkspaceText text="Shipments today (UTC)"/> : <WorkspaceText text="Shipments"/>}</h2>
            <ListCount page={page} pageSize={pageSize} shown={shipments.length} total={totals.shipments} noun="shipments"/>
            {shipments.map((s) => (<p key={s.id} className="my-3 text-sm">
                {s.order_number} · {<WorkspaceText text={toDisplayLabel(s.status)}/>} · {s.carrier ?? "Carrier pending"}{" "}
                · {s.tracking_number ?? "Tracking pending"}
              </p>))}
            {!shipments.length && (<p className="mt-2 text-sm text-slate-600"><WorkspaceText text="No shipments are currently recorded."/></p>)}
          </section> : null}
          {filter !== "today" ? <section className="mt-6 rounded border border-slate-200 bg-white p-5">
            <h2 className="text-xl font-semibold"><WorkspaceText text="Packing and dispatch"/></h2>
            <ListCount page={page} pageSize={pageSize} shown={ready.length} total={totals.orders} noun="released orders"/>
            {ready.map((o) => (<article key={o.id} className="mt-4 border-t border-slate-200 pt-4">
                <h3 className="font-semibold">{o.order_number}</h3>
              {o.released && !o.compliance_hold && !["cancelled", "refunded"].includes(o.status) ? <Link className="inline-flex min-h-11 items-center text-sm text-blue-700" href={`${base}/orders/${o.id}/packing-sheet`}><WorkspaceText text="Packing sheet →"/></Link> : null}
              {o.submitted_by_code ? <p className="mt-1 text-sm text-slate-600"><WorkspaceText text="Submitted by "/><span className="font-mono">{o.submitted_by_code}</span></p> : null}
                <ul className="mt-2 text-sm">
                  {o.items.map((i, index) => (<li key={index}>
                      {i.name} · {i.quantity}<WorkspaceText text=" units"/></li>))}
                </ul>
                {o.shipping_address && (<address className="mt-3 text-sm not-italic">
                    {Object.entries(o.shipping_address)
                            .filter(([, value]) => value)
                            .map(([key, value]) => (<div key={key}>{value}</div>))}
                  </address>)}
                {o.managed ? (<p className="mt-3 text-sm"><WorkspaceText text="Managed fulfillment: continue in its assigned fulfillment workflow."/></p>) : workspace.can_ship ? (<TrackingForm tenantId={workspace.id} orderId={o.id}/>) : (<p className="mt-3 text-sm"><WorkspaceText text="An assigned warehouse operator records carrier tracking after allocation."/></p>)}
              </article>))}
            {!ready.length && (<p className="mt-2 text-sm text-slate-600"><WorkspaceText text="No released orders awaiting dispatch."/></p>)}
          </section> : null}
        </>)}
      {view !== "dashboard" && (pages > 1 || page > 1) ? <nav className="mt-6 flex flex-wrap items-center gap-4" aria-label="Record pages">
        {page > 1 ? <Link className="inline-flex min-h-11 items-center rounded-lg border border-slate-200 px-4 text-sm" href={`${base}/${view}?filter=${filter}${categoryQuery}&page=${page - 1}`}><WorkspaceText text="Previous page"/></Link> : null}
        <span className="text-sm text-slate-600"><WorkspaceText text="Page "/>{page.toLocaleString("en-US")}<WorkspaceText text=" of "/>{pages.toLocaleString("en-US")}</span>
        {page < pages ? <Link className="inline-flex min-h-11 items-center rounded-lg border border-slate-200 px-4 text-sm" href={`${base}/${view}?filter=${filter}&page=${page + 1}`}><WorkspaceText text="Next page"/></Link> : null}
        {page > pages ? <Link className="text-sm text-blue-700" href={`${base}/${view}?filter=${filter}${categoryQuery}`}><WorkspaceText text="Return to first page"/></Link> : null}
      </nav> : null}
    </>);
}
function ListCount({ shown, total, noun, page, pageSize }: {
    shown: number;
    total: number;
    noun: string;
    page: number;
    pageSize: number;
}) {
    const start = (page - 1) * pageSize;
    return <p className="mt-2 text-sm text-slate-500"><WorkspaceText text="Showing "/>{shown ? `${(start + 1).toLocaleString("en-US")}–${(start + shown).toLocaleString("en-US")}` : "0"}<WorkspaceText text=" of "/>{total.toLocaleString("en-US")} {<WorkspaceText text={noun}/>}.</p>;
}

