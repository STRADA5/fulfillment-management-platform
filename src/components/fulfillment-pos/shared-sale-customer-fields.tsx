'use client';
import {useEffect,useState} from 'react';
import {searchSaleCustomersAction} from '@/app/(fulfillment)/fulfillment/pos/customer-actions';
import type {SaleCustomerCard} from '@/lib/fulfillment-customers/contracts';
const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100';
export function SharedSaleCustomerFields({tenant,name,email,onName,onEmail}:{tenant:string;name:string;email:string;onName:(value:string)=>void;onEmail:(value:string)=>void}){
 const[active,setActive]=useState<'name'|'email'|null>(null),[matches,setMatches]=useState<SaleCustomerCard[]>([]),[status,setStatus]=useState<'idle'|'searching'|'ready'|'unavailable'>('idle');
 const query=active==='email'?email:name;
 useEffect(()=>{let current=true;setMatches([]);if(!active||query.trim().length<2){setStatus('idle');return;}setStatus('searching');
  const timer=setTimeout(async()=>{const input=new FormData();input.set('tenant',tenant);input.set('query',query.trim());
   try{const result=await searchSaleCustomersAction(input);if(!current)return;if(result.state==='ready'){setMatches(result.customers);setStatus('ready');}else setStatus('unavailable');}catch{if(current)setStatus('unavailable');}
  },300);return()=>{current=false;clearTimeout(timer);};
 },[tenant,active,query]);
 function choose(customer:SaleCustomerCard){if(customer.tenant_id!==tenant)return;onName(customer.name??'');onEmail(customer.email??'');setActive(null);setMatches([]);setStatus('idle');}
 return <div className="grid min-w-0 gap-3" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setActive(null);}}><div className="grid min-w-0 gap-4 sm:grid-cols-2"><label className="grid gap-2 text-sm">Customer name<input className={field} required minLength={2} maxLength={120} autoComplete="off" value={name} onFocus={()=>setActive('name')} onChange={e=>{onName(e.target.value);setActive('name');}}/></label><label className="grid gap-2 text-sm">Customer email (optional)<input className={field} type="email" maxLength={254} autoComplete="off" value={email} onFocus={()=>setActive('email')} onChange={e=>{onEmail(e.target.value);setActive('email');}}/></label></div>
  {active&&matches.length?<ul aria-label="Matching saved sale customers" className="grid max-h-60 gap-2 overflow-y-auto rounded-lg border border-slate-600 bg-slate-950 p-2">{matches.map(customer=><li key={customer.customer_id}><button type="button" className="min-h-12 w-full break-words rounded-lg px-3 py-3 text-left hover:bg-slate-800" onMouseDown={e=>e.preventDefault()} onClick={()=>choose(customer)}><span className="block font-semibold">{customer.name}</span><span className="block break-all text-sm text-slate-300">{customer.email??customer.phone}</span></button></li>)}</ul>:null}
  {status==='searching'?<p role="status" className="text-sm text-slate-300">Finding saved customers…</p>:status==='unavailable'?<p role="status" className="text-sm text-amber-200">Saved customers could not be loaded. You can enter invoice details manually.</p>:active&&status==='ready'&&!matches.length?<p role="status" className="text-sm text-slate-300">No saved customers match these letters. You can enter invoice details manually.</p>:null}
 </div>;
}
