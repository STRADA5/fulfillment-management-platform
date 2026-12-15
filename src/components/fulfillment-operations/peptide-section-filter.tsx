import {peptideSections} from '@/lib/fulfillment-inventory/peptide-sections';
export function PeptideSectionFilter({client,category,selected,search}:{client:string;category:string;selected:string;search?:string}){
 return <form action="/fulfillment/products" className="mt-4 flex flex-wrap items-end gap-3">
  <input type="hidden" name="client" value={client}/><input type="hidden" name="category" value={category}/>{search?<input type="hidden" name="search" value={search}/>:null}
  <label className="grid w-full max-w-md gap-2 text-sm">Product section
   <select name="section" defaultValue={selected} className="min-h-11 min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-3">
    <option value="all">All sections</option>{peptideSections.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}
   </select>
  </label><button className="min-h-11 rounded-lg border border-cyan-700 px-4 text-cyan-200">Show section</button>
 </form>;
}
