import { WorkspaceText } from "@/components/localization/workspace-language";
import Link from "next/link";
import type { OrderReadiness } from "@/lib/fulfillment-pos/order-readiness";
export function OrderEntryNotice({ tenantId, readiness }: {
    tenantId: string;
    readiness: OrderReadiness;
}) {
    const ready = readiness.state === "ready";
    return <section aria-label="New order" className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
    <div className="max-w-2xl"><h2 className="font-semibold">{<WorkspaceText text={readiness.title}/>}</h2><p className="mt-1 text-sm text-slate-600">{<WorkspaceText text={readiness.description}/>}</p></div>
    <Link className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-slate-950 px-4 text-sm font-semibold text-white" href={`/fulfillment/pos?client=${tenantId}${ready || readiness.state === "unavailable" ? "" : "&setup=1#pos-setup"}`}>
      {ready ? <WorkspaceText text="New order"/> : readiness.state === "unavailable" ? <WorkspaceText text="Open point of sale"/> : <WorkspaceText text="Review order setup"/>}
    </Link>
  </section>;
}
