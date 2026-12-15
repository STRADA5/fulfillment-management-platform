import Link from 'next/link';
import {WorkspaceText} from '@/components/localization/workspace-language';
export function InventoryTabs({tenant,name,view}:{tenant:string;name:string;view:'own'|'supplier'}){
 return <nav aria-label="Inventory views" className="my-6 flex flex-wrap gap-3">
  <Link aria-current={view==='own'?'page':undefined} href={`/fulfillment/${tenant}/inventory`} className={`min-h-11 rounded-lg border px-4 py-3 text-sm ${view==='own'?'border-cyan-300 bg-cyan-300 text-slate-950':'border-slate-600 text-cyan-200'}`}>{name} <WorkspaceText text="Inventory"/></Link>
  <Link aria-current={view==='supplier'?'page':undefined} href={`/fulfillment/purchasing?client=${tenant}`} className={`min-h-11 rounded-lg border px-4 py-3 text-sm ${view==='supplier'?'border-cyan-300 bg-cyan-300 text-slate-950':'border-slate-600 text-cyan-200'}`}><WorkspaceText text="Strada Inventory"/></Link>
 </nav>;
}
