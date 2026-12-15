import { WorkspaceText } from "@/components/localization/workspace-language";
import Link from "next/link";
import type { OperationsSnapshot } from "@/lib/fulfillment-operations/data";
import type { OrderReadiness } from "@/lib/fulfillment-pos/order-readiness";
import { OrderEntryNotice } from "@/components/fulfillment-pos/order-entry-notice";
import { ClientInventoryTasks } from "./client-inventory-tasks";
import { toDisplayLabel } from "@/lib/utils";
export function ClientHome({ snapshot, readiness }: {
    snapshot: OperationsSnapshot;
    readiness?: OrderReadiness;
}) {
    const { workspace, metrics, orders } = snapshot, base = `/fulfillment/${workspace.id}`;
    return <div className="mx-auto max-w-6xl">
    <h1 className="text-3xl font-semibold">{workspace.name}</h1>
    <p className="mt-3 text-slate-400"><WorkspaceText text="Your purchases, inventory and customer orders."/></p>
    <ClientInventoryTasks client={workspace.id}/>
    {snapshot.pos_enabled && readiness ? <OrderEntryNotice tenantId={workspace.id} readiness={readiness}/> : null}
    <section aria-label="Needs attention" className="mt-6 flex flex-wrap gap-3">
      {[
            { count: metrics.held_orders, label: "Orders to review", href: `${base}/orders?filter=held` },
            { count: metrics.inventory_review, label: "Stock to review", href: `${base}/inventory?filter=review` },
            { count: metrics.inventory_expiring, label: "Expiring soon", href: `${base}/inventory?filter=expiring` },
            { count: metrics.low_stock_products, label: "Low stock", href: `${base}/inventory?filter=low-stock` },
        ].filter(item => item.count > 0).map(item => <Link key={item.label} href={item.href} className="rounded-lg border border-amber-600 px-4 py-3 text-sm text-amber-200">{<WorkspaceText text={item.label}/>}: {item.count}</Link>)}
    </section>
    <section className="mt-7 rounded-xl border border-slate-700 bg-slate-900 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold"><WorkspaceText text="Customer orders"/></h2><Link href={`${base}/orders`} className="inline-flex min-h-11 items-center text-cyan-200"><WorkspaceText text="View orders →"/></Link></div>
      <p className="mt-2 text-sm text-slate-400">{metrics.open_orders}<WorkspaceText text=" open orders"/></p>
      {orders.slice(0, 5).map(order => <Link key={order.id} href={`${base}/orders#order-${order.id}`} className="mt-3 flex min-h-11 flex-wrap justify-between gap-3 border-t border-slate-700 py-3 text-sm"><span>{order.order_number}</span><span>{<WorkspaceText text={toDisplayLabel(order.status)}/>}</span></Link>)}
      {!orders.length ? <p className="mt-3 text-sm text-slate-300"><WorkspaceText text="Your customer orders will appear here."/></p> : null}
    </section>
  </div>;
}
