import { WorkspaceText } from "@/components/localization/workspace-language";
import Link from "next/link";
export function ClientInventoryTasks({ client }: {
    client: string;
}) {
    const purchasing = `/fulfillment/purchasing?client=${encodeURIComponent(client)}`;
    return <section aria-label="Inventory tasks" className="mt-7 grid min-w-0 gap-4 md:grid-cols-3">
    {[
            { title: "Shop supplier stock", description: "Shop available packages and approved backorders.", href: `${purchasing}#suppliers` },
            { title: "Incoming purchases", description: "Track purchases and check in deliveries when they arrive.", href: `${purchasing}#incoming` },
            { title: "My inventory", description: "See the stock your company has received.", href: `/fulfillment/${encodeURIComponent(client)}/inventory` },
        ].map(item => <Link key={item.title} href={item.href} className="min-w-0 rounded-xl border border-slate-700 bg-slate-900 p-5 hover:border-cyan-300"><h2 className="text-lg font-semibold text-cyan-200">{<WorkspaceText text={item.title}/>} <span aria-hidden="true">→</span></h2><p className="mt-3 text-sm leading-relaxed text-slate-300">{<WorkspaceText text={item.description}/>}</p></Link>)}
  </section>;
}
