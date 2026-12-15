'use client';
import {useEffect,useRef,useState,useTransition} from 'react';
import {z} from 'zod';
import type {ManagedBackorder} from '@/lib/customer-portal/backorder-management';
import {allocateBackorderAction} from './actions';
const stored=z.object({request:z.uuid(),selection:z.record(z.uuid(),z.uuid())});
export function BackorderAllocationForm({actor,owner,order}:{actor:string;owner:string;order:ManagedBackorder}){
 const [selection,setSelection]=useState<Record<string,string>>({}),[original,setOriginal]=useState<z.infer<typeof stored>|null>(null),[loaded,setLoaded]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(order.allocated),[pending,start]=useTransition(),busy=useRef(false);
 const key=`solseal-backorder-allocation:${actor}:${owner}:${order.order_id}`;
 useEffect(()=>{try{const p=stored.safeParse(JSON.parse(localStorage.getItem(key)??'null'));if(p.success){setOriginal(p.data);setSelection(p.data.selection);}}catch{setError('Original allocation recovery is unavailable. Keep the order reference.');}setLoaded(true);},[key]);
 if(saved)return <p role="status" className="mt-4 text-emerald-200">Released stock allocated. Continue with packing.</p>;
 if(order.payment_review)return <p className="mt-4 text-amber-200">Payment needs review before stock can be allocated.</p>;
 if(order.payment_status!=='paid')return <p className="mt-4 text-amber-200">Awaiting verified payment in full.</p>;
 return <div className="mt-4 grid gap-4">{order.lines.map(line=><label key={line.id} className="grid gap-2">{line.product_name} · {line.sku} · {line.quantity} packages<select disabled={!loaded||!!original||pending} value={selection[line.id]??''} onChange={e=>setSelection({...selection,[line.id]:e.target.value})} className="min-h-12 max-w-full rounded border border-slate-500 bg-slate-950 px-3"><option value="">Choose a released lot</option>{line.batches.map(b=><option key={b.id} value={b.id}>{b.lot} · {b.quantity} available · expires {b.expires_at}</option>)}</select>{!line.batches.length?<span className="text-sm text-amber-200">Awaiting released stock at this order’s warehouse.</span>:null}</label>)}
  <p className="text-sm text-slate-300">The saved price stays unchanged. Every package must have released stock before packing can begin.</p>
  <button disabled={!loaded||pending||order.lines.some(l=>!selection[l.id])} className="min-h-12 rounded bg-cyan-300 px-4 font-bold text-slate-950 disabled:opacity-40" onClick={()=>{
   if(busy.current)return;busy.current=true;start(async()=>{try{
    const prepared=original??{request:crypto.randomUUID(),selection};localStorage.setItem(key,JSON.stringify(prepared));setOriginal(prepared);
    const result=await allocateBackorderAction({actor,owner,order:order.order_id,...prepared});if(result.saved)setSaved(true);if(result.error)setError(result.error);
   }catch{setError('Allocation outcome is unconfirmed. Keep and retry this original request.');}finally{busy.current=false;}});
  }}>{original?'Retry original allocation':'Allocate stock for packing'}</button>
  {error?<p role="alert" className="text-amber-200">{error}</p>:null}
 </div>;
}
