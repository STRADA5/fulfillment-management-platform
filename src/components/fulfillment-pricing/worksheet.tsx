'use client';
import {startTransition,useActionState,useEffect,useRef,useState} from 'react';
import {z} from 'zod';
import {WorkspaceButton,WorkspaceInput,WorkspaceText} from '@/components/localization/workspace-language';
import {savePricingCostAction} from '@/app/(fulfillment)/fulfillment/pricing/actions';
import {PricingWorksheet,CostEditReceipt,type PricingCostRow,type CostEditState} from '@/lib/fulfillment-pricing/contracts';
import {calculateWorksheetPrices,parseWorksheetMoney,type WorksheetPrices,type PackPrices} from '@/lib/fulfillment-pricing/worksheet';
const money=(value:number)=>`$${(value/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100';
const button='min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50';
type Entry={id:string;version:number;code:string;name:string;specification:string;pack:string;cost:string};
const entry=(row:PricingCostRow):Entry=>({id:row.id,version:row.version,code:row.source_code,name:row.name,specification:row.specification,
 pack:row.source_pack_count===null?'':String(row.source_pack_count),cost:(row.actual_cost_cents/100).toFixed(2)});
function Matrix({prices,retail=true}:{prices:WorksheetPrices;retail?:boolean}){
 return <div className="overflow-x-auto"><table className="mt-3 w-full min-w-[440px] text-sm"><thead><tr className="border-b border-slate-600 text-slate-300">
  {['Price','Single','Kit of 6','Kit of 10','Kit of 12'].map(text=><th key={text} className="px-2 py-3 text-right first:text-left"><WorkspaceText text={text}/></th>)}</tr></thead>
  <tbody>{([['tier_2','Tier 2'],['tier_3','Tier 3'],...(retail?[['retail','Retail draft']]:[])] as Array<[keyof WorksheetPrices,string]>).map(([key,label])=><tr key={key} className="border-b border-slate-700">
   <th className="px-2 py-3 text-left"><WorkspaceText text={label}/></th>{(['single','six','ten','twelve'] as Array<keyof PackPrices>).map(size=><td key={size} className="whitespace-nowrap px-2 py-3 text-right tabular-nums">{money(prices[key][size])}</td>)}</tr>)}</tbody></table></div>;
}
export function PricingWorksheetForm({data,recovered,unresolved=false,recoveryRequest}:{data:z.infer<typeof PricingWorksheet>;recovered:z.infer<typeof CostEditReceipt>|null;unresolved?:boolean;recoveryRequest?:string}){
 const [tab,setTab]=useState(data.can_edit_costs?'costs':'approved'),[search,setSearch]=useState(''),[page,setPage]=useState(1);
 const [rows,setRows]=useState(data.cost_rows),[editing,setEditing]=useState<Entry|null>(()=>{const row=data.cost_rows.find(r=>r.id===recovered?.row.id)??data.cost_rows[0];return row?entry(row):null;});
 const [request,setRequest]=useState(''),prepared=useRef<FormData|null>(null),busy=useRef(false),handled=useRef<string|null>(recovered?.request_id??null);
 const [state,action,pending]=useActionState<CostEditState>(async previous=>{
  try{if(!prepared.current)return {error:'Select a cost row first.'};const next=await savePricingCostAction({},prepared.current);
   return previous.uncertain&&!next.saved?{...next,uncertain:true,stale:false}:next;
  }catch{return {uncertain:true,error:'Save not confirmed. Retry the same cost save.'};}finally{busy.current=false;}
 },recovered?{saved:recovered}:{});
 useEffect(()=>setRequest(crypto.randomUUID()),[]);
 useEffect(()=>{
  const saved=state.saved;if(!saved||handled.current===saved.request_id)return;handled.current=saved.request_id;
  setRows(current=>{const found=current.find(r=>r.id===saved.row.id);if(found&&found.version>saved.row.version)return current;
   return found?current.map(r=>r.id===saved.row.id?saved.row:r):[saved.row,...current];});
  setEditing(entry(saved.row));setRequest(crypto.randomUUID());prepared.current=null;
  const url=new URL(window.location.href);url.searchParams.delete('request');window.history.replaceState(window.history.state,'',url);
 },[state.saved]);
 const locked=pending||Boolean(state.uncertain||state.stale||unresolved),ready=request!=='';
 const match=(name:string,code:string,spec:string)=>`${name} ${code} ${spec}`.toLowerCase().includes(search.trim().toLowerCase());
 const costRows=rows.filter(r=>match(r.name,r.source_code,r.specification));
 const approved=data.approved_wholesale.filter(r=>match(r.name,r.source_code,r.specification));
 const preserved=(data.preserved_prices??[]).filter(r=>match(r.name,r.source_code,r.specification));
 const count=tab==='costs'?costRows.length:tab==='other'?preserved.length:approved.length;
 const pack=editing?.pack&&/^[1-9]\d*$/.test(editing.pack)?Number(editing.pack):null;
 const cost=editing?parseWorksheetMoney(editing.cost):null;
 const preview=cost===null?null:calculateWorksheetPrices(cost,pack,data.retail_multiplier);
 const base=`/fulfillment/pricing?owner=${data.owner_tenant_id}`;
 function choose(row:PricingCostRow){if(locked)return;setEditing(entry(row));setRequest(crypto.randomUUID());prepared.current=null;}
 function change(key:keyof Omit<Entry,'id'|'version'>,value:string){setEditing(current=>current?{...current,[key]:value}:null);}
 function submit(){if(busy.current||!prepared.current)return;busy.current=true;startTransition(()=>action());}
 return <div className="mt-5 min-w-0 space-y-5"><p className="text-lg font-semibold">{data.owner_name}</p>
  <p className="text-sm text-slate-300"><WorkspaceText text="Approved wholesale prices stay fixed. Cost changes calculate drafts for review."/></p>
  <a href={`/fulfillment/prices?client=${data.owner_tenant_id}`} className="inline-flex min-h-11 items-center text-cyan-200 underline"><WorkspaceText text="Approved selling prices"/></a>
  <nav aria-label="Price worksheet sections" className="flex flex-wrap gap-3">{data.can_edit_costs?<WorkspaceButton type="button" disabled={locked} className={tab==='costs'?button:'min-h-11 rounded-lg border border-slate-600 px-4'} onClick={()=>{setTab('costs');setPage(1);}}><WorkspaceText text="Actual costs"/></WorkspaceButton>:null}
   <WorkspaceButton type="button" disabled={locked} className={tab==='approved'?button:'min-h-11 rounded-lg border border-slate-600 px-4'} onClick={()=>{setTab('approved');setPage(1);}}><WorkspaceText text="Approved wholesale"/></WorkspaceButton>
   {(data.preserved_prices??[]).length?<WorkspaceButton type="button" disabled={locked} className={tab==='other'?button:'min-h-11 rounded-lg border border-slate-600 px-4'} onClick={()=>{setTab('other');setPage(1);}}><WorkspaceText text="Other source prices"/></WorkspaceButton>:null}</nav>
  <label className="grid max-w-xl gap-2 text-sm"><WorkspaceText text="Search products"/><WorkspaceInput className={field} value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/></label>
  {unresolved?<p role="alert" className="rounded-xl border border-amber-600 p-4"><WorkspaceText text="The earlier save is not confirmed. Keep this request open and refresh its status before starting another save."/> <a className="text-cyan-300 underline" href={`${base}&request=${encodeURIComponent(recoveryRequest??'')}`}><WorkspaceText text="Check save status"/></a></p>:null}
  {state.saved?<p role="status" className="rounded-xl border border-emerald-700 p-4"><WorkspaceText text="Cost saved. Calculated prices are drafts; approved wholesale, stock and payments are unchanged."/> <span>{state.saved.row.name}</span></p>:null}
  {state.error?<p role="alert" className="rounded-xl border border-amber-600 p-4"><WorkspaceText text={state.error}/></p>:null}
  {state.stale&&!state.uncertain?<a href={base} className="inline-flex min-h-11 items-center text-cyan-300 underline"><WorkspaceText text="Reload current costs"/></a>:null}
  {tab==='other'?<section className="rounded-xl border border-slate-600 bg-slate-900 p-4"><h2 className="font-semibold"><WorkspaceText text="Other source prices"/></h2>
   <p className="mt-2 text-sm text-slate-300"><WorkspaceText text="Preserved source prices. No wholesale tier or retail calculation is assigned."/></p>
   <div className="overflow-x-auto"><table className="mt-4 w-full min-w-[440px] text-sm"><thead><tr>{['Product','Specification','Single','Source box / kit'].map(label=><th key={label} className="px-2 py-3 text-left"><WorkspaceText text={label}/></th>)}</tr></thead>
    <tbody>{preserved.slice((page-1)*12,page*12).map(row=><tr key={row.source_code} className="border-t border-slate-600"><td className="px-2 py-3">{row.name}<span className="block text-xs text-slate-400">{row.source_code}</span></td><td className="px-2 py-3">{row.specification}</td><td className="px-2 py-3 tabular-nums">{money(row.individual_cents)}</td><td className="px-2 py-3">{row.source_package_label}</td></tr>)}</tbody></table></div>
  </section>:tab==='approved'?<section aria-label="Approved wholesale prices" className="space-y-4">
   {approved.slice((page-1)*12,page*12).map((row,index)=><article key={`${row.source_code}:${row.specification}:${index}`} className="rounded-xl border border-slate-600 bg-slate-900 p-4">
    <h2 className="font-semibold">{row.name}</h2><p className="mt-1 text-sm text-slate-300">{row.source_code} - {row.specification}</p>
    <Matrix prices={{tier_2:row.tier_2,tier_3:row.tier_3,retail:row.tier_3}} retail={false}/>
    {row.review_notes.length?<details className="mt-3 text-sm"><summary className="cursor-pointer text-amber-200"><WorkspaceText text="Product setup notes"/></summary>{row.review_notes.map((note,i)=><p key={i} className="mt-2">{note}</p>)}</details>:null}
   </article>)}<p className="text-sm text-slate-400"><WorkspaceText text="Approved price sheets do not register products, release stock or enable checkout."/></p>
  </section>:<div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(200px,1fr)_minmax(0,2fr)]">
   <section className="min-w-0 space-y-2"><WorkspaceButton type="button" className={button+' w-full'} disabled={locked||!ready} onClick={()=>{setEditing({id:crypto.randomUUID(),version:0,code:'',name:'',specification:'',pack:'10',cost:''});setRequest(crypto.randomUUID());prepared.current=null;}}><WorkspaceText text="Add product cost"/></WorkspaceButton>
    {costRows.slice((page-1)*12,page*12).map(row=><WorkspaceButton key={row.id} type="button" disabled={locked} aria-pressed={editing?.id===row.id} onClick={()=>choose(row)} className={`min-h-16 w-full rounded-lg border p-3 text-left ${editing?.id===row.id?'border-cyan-300 bg-slate-800':'border-slate-600 bg-slate-900'}`}>
     <span className="block break-words font-semibold">{row.name}</span><span className="mt-1 block break-words text-xs text-slate-300">{row.source_code} - {row.specification}</span><span className="mt-2 block tabular-nums">{money(row.actual_cost_cents)}</span></WorkspaceButton>)}
   </section>
   {editing?<section className="min-w-0 rounded-xl border border-slate-600 bg-slate-900 p-4 sm:p-5"><h2 className="text-xl font-semibold"><WorkspaceText text={editing.version===0?'New product cost':'Edit actual cost'}/></h2>
    <form className="mt-4 grid gap-4" aria-label="Save actual product cost" onSubmit={event=>{
     event.preventDefault();if(locked||!ready||busy.current)return;prepared.current=new FormData(event.currentTarget);
     const url=new URL(window.location.href);url.searchParams.set('owner',data.owner_tenant_id);url.searchParams.set('request',request);window.history.replaceState(window.history.state,'',url);submit();
    }}>
     <input type="hidden" name="ownerTenantId" value={data.owner_tenant_id}/><input type="hidden" name="rowId" value={editing.id}/><input type="hidden" name="requestId" value={request}/><input type="hidden" name="expectedVersion" value={editing.version}/>
     <fieldset disabled={locked||!ready} className="grid min-w-0 gap-4 sm:grid-cols-2">
      {([['sourceCode','code','Product code',80],['name','name','Product name',200],['specification','specification','Specification',300],['sourcePackCount','pack','Vials in the source package',6],['actualCost','cost','Actual package cost (USD)',10]] as const).map(([name,key,label,max])=><label key={name} className="grid min-w-0 gap-2 text-sm"><WorkspaceText text={label}/>
       <WorkspaceInput name={name} className={field} value={editing[key]} maxLength={max} required={name!=='sourcePackCount'} inputMode={name==='actualCost'?'decimal':name==='sourcePackCount'?'numeric':'text'} onChange={e=>change(key,e.target.value)}/></label>)}
     </fieldset>
     <p className="text-sm text-slate-300"><WorkspaceText text="Enter the actual source package cost. Ten-vial costs calculate prices automatically."/></p>
     <WorkspaceButton type="submit" className={button+' justify-self-start'} disabled={locked||!ready||cost===null}><WorkspaceText text={pending?'Saving…':'Save cost'}/></WorkspaceButton>
    </form>
    {state.uncertain?<WorkspaceButton type="button" className={button+' mt-4'} disabled={pending||!prepared.current} onClick={submit}><WorkspaceText text="Retry same cost save"/></WorkspaceButton>:null}
    <h3 className="mt-6 font-semibold"><WorkspaceText text="Calculated draft prices"/></h3>{preview?<Matrix prices={preview}/>:<p className="mt-3 text-sm text-amber-200"><WorkspaceText text="A confirmed ten-vial package cost is needed to calculate prices."/></p>}
    <p className="mt-4 text-sm text-amber-200"><WorkspaceText text="Retail is awaiting approval. These draft calculations are not checkout prices."/></p>
    <details className="mt-5 text-sm text-slate-300"><summary className="min-h-11 cursor-pointer py-3 text-cyan-300"><WorkspaceText text="Preset formulas"/></summary>
     <p><WorkspaceText text="Tier 2 (10): cost × 2 + $52.50. Tier 3 (10): cost × 3 + $52.50."/></p><p><WorkspaceText text="Wholesale single: tier 10-pack ÷ 10 + $5.00. Wholesale 6: tier 10-pack × 41/78. Wholesale 12: tier 10-pack × 85/78."/></p><p><WorkspaceText text={data.retail_multiplier===7?'Retail 10: cost × 7. Retail single, 6, 12: retail 10-pack × 0.1, 0.6, 1.2.':'Retail 10: cost × 6. Retail single, 6, 12: retail 10-pack × 0.1, 0.6, 1.2.'}/></p>
    </details>
   </section>:<p className="rounded-xl border border-slate-600 p-5"><WorkspaceText text="Select a product or add a new cost row."/></p>}
  </div>}
  <nav aria-label="Worksheet pages" className="flex items-center gap-5"><WorkspaceButton type="button" disabled={page<=1||locked} className="min-h-11 text-cyan-300 disabled:opacity-50" onClick={()=>setPage(p=>p-1)}><WorkspaceText text="Previous page"/></WorkspaceButton>
   <span className="text-sm text-slate-300">{page} / {Math.max(1,Math.ceil(count/12))}</span><WorkspaceButton type="button" disabled={page*12>=count||locked} className="min-h-11 text-cyan-300 disabled:opacity-50" onClick={()=>setPage(p=>p+1)}><WorkspaceText text="Next page"/></WorkspaceButton></nav>
 </div>;
}
