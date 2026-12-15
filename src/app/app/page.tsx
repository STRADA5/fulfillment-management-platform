import Link from "next/link";
import { OrderPurposeChoices } from "@/components/customer-portal/order-purpose";
import { PLATFORM_NAME } from "@/lib/platform-brand";

export default function AppHome() {
  return <main className="min-h-screen bg-[#031221] px-5 py-16 text-slate-100"><div className="mx-auto max-w-xl">
    <p className="text-sm font-semibold uppercase tracking-widest text-cyan-300">{PLATFORM_NAME}</p>
    <h1 className="mt-4 text-3xl font-semibold">Welcome</h1>
    <p className="mt-3 text-slate-300">Choose the type of order you need. Product purchases and shipments of your own inventory stay separate.</p>
    <OrderPurposeChoices />
    <div className="mt-6 grid gap-4">
      <Link href="/fulfillment" className="rounded-xl border border-slate-600 bg-slate-900 p-6"><h2 className="text-xl font-semibold text-cyan-200">Fulfillment team</h2><p className="mt-2 text-sm text-slate-300">Manage orders, inventory and shipments.</p></Link>
    </div>
    <Link href="/install" className="mt-8 inline-flex min-h-11 items-center text-sm text-cyan-200">Install on a phone or tablet</Link>
  </div></main>;
}
