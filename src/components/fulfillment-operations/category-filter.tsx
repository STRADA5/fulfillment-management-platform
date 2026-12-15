"use client";
import {INVENTORY_CATEGORIES,type CategoryFilter} from "@/lib/fulfillment-inventory/categories";
export function CategoryFilterButtons({value,onChange}:{value:CategoryFilter;onChange:(value:CategoryFilter)=>void}){
 return <div role="group" aria-label="Inventory categories" className="my-5 flex flex-wrap gap-2">{[{value:"all" as const,label:"All"},...INVENTORY_CATEGORIES].map(c=><button key={c.value} type="button" aria-pressed={value===c.value} onClick={()=>onChange(c.value)} className={`min-h-11 max-w-full rounded-lg border px-4 py-2 text-sm ${value===c.value?"border-cyan-300 bg-slate-800 text-cyan-200":"border-slate-600 bg-slate-900 text-slate-200"}`}>{c.label}</button>)}</div>;
}
