'use client';
import Link from 'next/link';
import {useActionState,useState} from 'react';
import type {WarehousePackingSetup,WarehousePackingResult} from '@/lib/fulfillment-inventory/warehouse-packing';
import {prepareWarehousePackingAction} from './warehouse-actions';
export function WarehousePackingPreparation({setup,request}:{setup:WarehousePackingSetup;request:string}){
 const[original]=useState({client:setup.client_tenant_id,order:setup.order_id,booking:setup.booking_id,provider:setup.provider_id,location:setup.location_id,relationship:setup.relationship_id,request});
 const[state,submit,pending]=useActionState(prepareWarehousePackingAction,{} as WarehousePackingResult),url='/fulfillment/packing?'+new URLSearchParams({client:setup.client_tenant_id,order:setup.order_id});
 return <section className="mt-5 rounded-xl border border-slate-600 bg-slate-900 p-5" aria-label="Prepare reserved order for packing">
  <h2 className="text-xl font-semibold">{setup.order_number} · {setup.warehouse_name}</h2>
  {setup.prepared||state.saved?<><p role="status" className="mt-3 text-emerald-300">Packing setup saved.</p><Link className="mt-3 inline-block min-h-11 py-3 text-cyan-200 underline" href={url}>Open package checks</Link></>:<>
   <p className="mt-3 text-sm text-slate-300">Payment is verified. Connect the reserved stock to package checks. This step does not deduct stock again, confirm a physical package or dispatch the order.</p>
   <form action={submit} className="mt-4">{Object.entries(original).map(([name,value])=><input key={name} type="hidden" name={name} value={value}/>)}
    {state.error?<p role="alert" className="mb-3 text-sm text-amber-200">{state.error}</p>:null}
    <button disabled={pending} className="min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50">{pending?'Checking order…':'Prepare packing'}</button>
   </form>
  </>}
 </section>;
}
