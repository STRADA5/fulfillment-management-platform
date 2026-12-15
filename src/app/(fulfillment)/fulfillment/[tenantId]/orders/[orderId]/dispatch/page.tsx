import Link from 'next/link';
import {notFound} from 'next/navigation';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {readWarehouseDispatch} from '@/lib/fulfillment-inventory/warehouse-dispatch';
import {WarehouseDispatchForm} from './form';
export const dynamic='force-dynamic';
export default async function WarehouseDispatchPage({params}:{params:Promise<{tenantId:string;orderId:string}>}){
 const{tenantId,orderId}=await params;if(![tenantId,orderId].every(v=>z.uuid().safeParse(v).success))notFound();
 const result=await readWarehouseDispatch(tenantId,orderId),data=result.data;
 return <main className="mx-auto max-w-3xl p-4 text-slate-100 sm:p-6"><Link className="mb-5 inline-flex min-h-11 items-center text-cyan-200 underline" href={`/fulfillment/${tenantId}/orders`}>Back to orders</Link>
  <h1 className="text-2xl font-semibold">{data?.state==='recorded'?'Recorded dispatch':'Record dispatch'}</h1>
  {!data?<p role="alert" className="mt-5 rounded-xl border border-amber-500 p-5 text-amber-200">{result.error}</p>:data.state==='recorded'?<section role="status" className="mt-5 rounded-xl border border-emerald-600 p-5"><p className="break-words text-lg">{data.shipment.carrier} · {data.shipment.tracking_number}</p><p className="mt-3 text-sm text-slate-300">Original dispatch record. Label purchase and live carrier updates are separate.</p></section>:<WarehouseDispatchForm key={`${tenantId}:${orderId}`} data={data} reviewer={result.reviewer!} request={randomUUID()}/>}
 </main>;
}
