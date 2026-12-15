import Link from "next/link";

// These are customer intents, not aliases for POS/Bulk channels or inventory
// ownership. The later client-stock intake must have its own authorized flow.
export function OrderPurposeChoices({ purchaseHref = "/order" }: { purchaseHref?: string }) {
  return <section aria-label="Choose an order type" className="mt-8 grid gap-4 sm:grid-cols-2">
    <Link href={purchaseHref} aria-label="Buy products" data-order-intent="product_purchase" className="rounded-xl border border-cyan-400/60 bg-slate-900 p-6">
      <h2 className="text-xl font-semibold text-cyan-200">Buy products</h2>
      <p className="mt-2 text-sm leading-relaxed text-slate-300">Purchase products from your approved business catalog and have the order fulfilled.</p>
      <span className="mt-4 inline-flex min-h-11 items-center font-semibold text-cyan-200">Open product catalog →</span>
    </Link>
    <div aria-label="Ship my inventory" aria-disabled="true" data-order-intent="client_inventory_dispatch" className="rounded-xl border border-slate-600 bg-slate-900 p-6">
      <h2 className="text-xl font-semibold text-slate-200">Ship my inventory</h2>
      <p className="mt-2 text-sm leading-relaxed text-slate-300">Request shipment of products your business already owns and stores in the warehouse. This is not a new product purchase.</p>
      <p className="mt-4 text-sm font-semibold text-amber-200">Coming later — self-service shipment requests are not enabled.</p>
    </div>
  </section>;
}

export function ProductPurchaseNotice() {
  return <aside aria-label="Order type" className="mt-6 rounded-xl border border-cyan-500/40 bg-cyan-950/30 p-4">
    <p className="text-sm font-semibold text-cyan-200">Order type: Product purchase</p>
    <p className="mt-1 text-sm leading-relaxed text-slate-300">This checkout buys products from the approved catalog. Shipping inventory you already own is a separate workflow and is not enabled here.</p>
  </aside>;
}
