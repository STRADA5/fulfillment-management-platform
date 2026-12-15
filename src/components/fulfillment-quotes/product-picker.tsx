"use client";
import {useEffect,useId,useMemo,useState}from'react';
import type{quotePriceRows}from'@/lib/fulfillment-quotes/price-plans';
import {catalogSearchMatch}from'@/lib/fulfillment-pos/catalog-search';
import {blendDisplayName}from'@/lib/fulfillment-inventory/blend-display';
type Rows=ReturnType<typeof quotePriceRows>;
export function QuoteProductPicker({rows,value,onChange,onSearchChange}:{rows:Rows;value:string;onChange:(value:string)=>void;onSearchChange?:(value:string)=>void}){
 const id=useId(),[query,setQuery]=useState(''),[open,setOpen]=useState(false),[active,setActive]=useState(0);
 const label=(x:Rows[number])=>`${blendDisplayName(x.row.name,x.row.source_code)} · ${x.row.specification} · ${x.row.source_code}`;
 const selected=rows.find(x=>String(x.index)===value);
 useEffect(()=>{if(selected){setQuery(label(selected));setOpen(false);}},[value,selected?.row.name,selected?.row.specification,selected?.row.source_code]);
 const matches=useMemo(()=>rows.filter(x=>catalogSearchMatch(query,[blendDisplayName(x.row.name,x.row.source_code),x.row.specification,x.row.source_code])).slice(0,30),[rows,query]);
 function choose(x:Rows[number]){onChange(String(x.index));onSearchChange?.('');setQuery(label(x));setOpen(false);setActive(0);}
 return <div className="relative grid min-w-0 gap-2 text-sm" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false);}}><label htmlFor={id}>Product</label><input id={id} aria-label="Quote product" role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={id+'-options'} aria-activedescendant={open&&matches[active]?id+'-'+matches[active].index:undefined} autoComplete="off" placeholder="Type product name, code or strength" value={query} onFocus={()=>setOpen(true)} onChange={e=>{setQuery(e.target.value);onSearchChange?.(e.target.value);setActive(0);setOpen(true);if(value)onChange('');}} onKeyDown={e=>{if(e.key==='ArrowDown'){e.preventDefault();setOpen(true);setActive(n=>Math.min(n+1,Math.max(0,matches.length-1)));}else if(e.key==='ArrowUp'){e.preventDefault();setOpen(true);setActive(n=>Math.max(0,n-1));}else if(e.key==='Escape')setOpen(false);else if(e.key==='Enter'&&open){e.preventDefault();if(matches[active])choose(matches[active]);}}} className="min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100"/>
 {open?<div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-80 overflow-y-auto rounded-lg border border-slate-500 bg-slate-950 shadow-xl"><ul id={id+'-options'} role="listbox" aria-label="Matching quote products">{matches.map((x,i)=><li key={x.index}><button id={id+'-'+x.index} type="button" role="option" aria-selected={i===active} onMouseDown={e=>e.preventDefault()} onClick={()=>choose(x)} className={`min-h-12 w-full break-words px-3 py-3 text-left text-sm ${i===active?'bg-cyan-950 text-cyan-100':'text-slate-100 hover:bg-slate-800'}`}>{label(x)}</button></li>)}</ul>{!matches.length?<p className="p-3 text-slate-300">No products match this price plan and search.</p>:null}</div>:null}</div>;
}
