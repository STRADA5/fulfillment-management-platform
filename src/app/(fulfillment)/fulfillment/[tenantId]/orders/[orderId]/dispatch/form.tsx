'use client';
import Link from 'next/link';
import {useActionState,useState} from 'react';
import type {DispatchView,DispatchResult} from '@/lib/fulfillment-inventory/warehouse-dispatch-contracts';
import {recordWarehouseDispatchAction} from './actions';
const field='min-h-11 rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100';
export function WarehouseDispatchForm({data,reviewer,request}:{data:Extract<DispatchView,{state:'review'}>;reviewer:string;request:string}){
 const[original]=useState({client:data.client_tenant_id,order:data.order_id,booking:data.booking_id,reviewer,request,review:JSON.stringify(data.review)}),[carrier,setCarrier]=useState(''),[tracking,setTracking]=useState(''),[confirmed,setConfirmed]=useState(false),[frozen,setFrozen]=useState(false);
 const[state,submit,pending]=useActionState(recordWarehouseDispatchAction,{} as DispatchResult),url=`/fulfillment/${data.client_tenant_id}/orders/${data.order_id}/dispatch`;
 if(state.saved)return <section role="status" className="mt-5 rounded-xl border border-emerald-600 p-5"><h2 className="text-xl font-semibold">Dispatch recorded</h2><p className="mt-3 break-words">{state.saved.carrier} · {state.saved.tracking_number}</p><p className="mt-3 text-sm text-slate-300">Tracking is saved. Label purchase is separate.</p><Link className="mt-3 inline-block min-h-11 py-3 text-cyan-200 underline" href={url}>View recorded tracking</Link></section>;
 return <section className="mt-5 rounded-xl border border-slate-700 bg-slate-900 p-5"><h2 className="text-xl font-semibold">{data.order_number}</h2><p className="mt-2 text-slate-300">{data.warehouse_name} · All packages checked</p>
  <form action={submit} onSubmit={()=>setFrozen(true)} className="mt-5 grid gap-4">
   {Object.entries(original).map(([name,value])=><input key={name} type="hidden" name={name} value={value}/>)}<input type="hidden" name="dispatched" value={confirmed?'yes':'no'}/>
   <label className="grid gap-2 text-sm">Carrier<input name="carrier" value={carrier} onChange={e=>setCarrier(e.target.value)} minLength={2} maxLength={80} required readOnly={frozen||pending} className={field}/></label>
   <label className="grid gap-2 text-sm">Tracking number<input name="tracking" value={tracking} onChange={e=>setTracking(e.target.value)} minLength={4} maxLength={120} required readOnly={frozen||pending} className={field}/></label>
   <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={frozen||pending} className="mt-1 size-5"/>I handed all packages in this order to the carrier.</label>
   <p className="text-sm text-slate-300">This records your tracking number. It does not purchase a shipping label.</p>
   {state.error?<p role="alert" className="text-sm text-amber-200">{state.error}</p>:null}
   <button disabled={pending||!confirmed||!carrier.trim()||!tracking.trim()} className="min-h-11 w-fit rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50">{pending?'Recording…':frozen?'Retry this dispatch':'Record dispatch'}</button>
   {state.error?<Link className="inline-flex min-h-11 items-center text-cyan-200 underline" href={url}>Reload order status</Link>:null}
  </form>
 </section>;
}
