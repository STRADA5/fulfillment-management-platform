import { WorkspaceText } from "@/components/localization/workspace-language";
import Link from "next/link";
import { INVENTORY_CATEGORIES, type CategoryFilter } from "@/lib/fulfillment-inventory/categories";
export function CategoryTabs({ selected, href }: {
    selected: CategoryFilter;
    href: (category: CategoryFilter) => string;
}) {
    return <nav aria-label="Inventory categories" className="mt-5 flex flex-wrap gap-2">
    {[{ value: "all" as const, label: "All" }, ...INVENTORY_CATEGORIES].map(item => <Link key={item.value} href={href(item.value)} aria-current={selected === item.value ? "page" : undefined} className={`inline-flex min-h-11 max-w-full items-center rounded-lg border px-4 py-2 text-sm ${selected === item.value ? "border-cyan-300 bg-slate-800 text-cyan-200" : "border-slate-600 bg-slate-900 text-slate-200"}`}>
        {<WorkspaceText text={item.label}/>}
      </Link>)}
  </nav>;
}
