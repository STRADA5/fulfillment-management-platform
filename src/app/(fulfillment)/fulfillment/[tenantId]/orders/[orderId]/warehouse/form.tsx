'use client';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {bookingReceiptMatches,type BookingReview,type BookingOperation,type BookingReceipt,type BookingActionResult} from '@/lib/fulfillment-inventory/warehouse-booking-contracts';
import {readBookingRequest,persistBookingRequest} from '@/lib/fulfillment-inventory/warehouse-booking-request';
import {saveWarehouseBookingOperation,checkWarehouseBookingOperation,refreshWarehouseBookingReview} from './actions';

const button='min-h-11 rounded-lg bg-cyan-300 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50';
const secondary='min-h-11 rounded-lg border border-slate-600 px-4 py-2 text-slate-100 disabled:opacity-50';
export function WarehouseBookingForm({client,order,review,requestId,unavailable}:{client:string;order:string;review:BookingReview|null;requestId:string;unavailable:string}){
 const[loaded,setLoaded]=useState(false),[blocked,setBlocked]=useState(false),[busy,setBusy]=useState(false),[operation,setOperation]=useState<BookingOperation|null>(null),[receipt,setReceipt]=useState<BookingReceipt|null>(null),[error,setError]=useState(''),[confirmed,setConfirmed]=useState(false),[cancelOpen,setCancelOpen]=useState(false),[reason,setReason]=useState('');
 const running=useRef(false);
 const apply=(op:BookingOperation,result:BookingActionResult)=>{
  if(result.receipt&&bookingReceiptMatches(op,result.receipt)&&(op.kind==='hold'||result.receipt.status==='released')){setReceipt(result.receipt);setError('');}
  else{setReceipt(null);setError(result.error||'The result could not be confirmed. Check this same request.');}
 };
 useEffect(()=>{
  let live=true;
  try{
   const saved=readBookingRequest(sessionStorage,client,order);setOperation(saved);setLoaded(true);
   if(saved){running.current=true;setBusy(true);void checkWarehouseBookingOperation(saved).then(result=>{if(live)apply(saved,result);}).catch(()=>{if(live)setError('The saved request needs checking. Do not start a new request.');}).finally(()=>{if(live){running.current=false;setBusy(false);}});}
  }catch{setBlocked(true);setLoaded(true);setError('This browser cannot recover the saved request. Ask your company manager to check the order before changing stock.');}
  return()=>{live=false;};
 },[client,order]);
 async function run(op:BookingOperation,write:boolean){
  if(running.current||blocked)return;running.current=true;setBusy(true);setError('');
  try{
   if(write){persistBookingRequest(sessionStorage,op);setOperation(op);setConfirmed(false);}
   apply(op,await(write?saveWarehouseBookingOperation(op):checkWarehouseBookingOperation(op)));
  }catch{setReceipt(null);setError('The result could not be confirmed. Keep this page and check the same request before continuing.');}
  finally{running.current=false;setBusy(false);}
 }
 async function refresh(){
  if(!operation||operation.kind!=='hold'||running.current||blocked)return;
  running.current=true;setBusy(true);setError('');
  try{
   const result=await refreshWarehouseBookingReview(operation);
   if(result.operation){persistBookingRequest(sessionStorage,result.operation);setOperation(result.operation);setConfirmed(false);}
   else setError(result.error||'Stock could not be reviewed. Check the saved result.');
  }catch{setError('The review could not be loaded. Your original request is still saved.');}
  finally{running.current=false;setBusy(false);}
 }
 const activeReview=operation?.kind==='hold'?operation.review:review;
 return <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5 sm:p-7" aria-labelledby="booking-heading" aria-busy={busy}>
  <h1 id="booking-heading" className="text-2xl font-semibold text-slate-100">Hold stock for this order</h1>
  {!loaded?<p className="mt-4 text-slate-300" role="status">Checking saved requests…</p>:null}
  {loaded&&receipt?<div className="mt-5" role="status">
   <p className="text-xl font-semibold text-emerald-300">{receipt.status==='released'?'Unpaid order cancelled':'Stock held'}</p>
   <p className="mt-3 text-slate-300">{receipt.status==='released'?'The reserved stock has been returned once.':'The reviewed stock is reserved for this order. Payment and packing approval are still separate.'}</p>
   {receipt.status==='reserved'?<>
    <Link className="mt-4 mr-4 inline-flex min-h-11 items-center text-cyan-200 underline" href={'/fulfillment/packing?'+new URLSearchParams({client,order})}>Open packing</Link>
    <button className={`${secondary} mt-5`} disabled={busy} onClick={()=>setCancelOpen(!cancelOpen)}>Cancel unpaid order</button>
    {cancelOpen?<form className="mt-4 grid gap-4" onSubmit={e=>{e.preventDefault();if(!reason.trim()||running.current)return;void run({kind:'cancel',clientTenantId:client,orderId:order,bookingId:receipt.booking_id,locationId:receipt.location_id,reason:reason.trim(),requestId:crypto.randomUUID()},true);}}>
     <p className="text-sm text-slate-300">Only an unpaid order without payment or shipping activity can be cancelled here.</p>
     <label className="grid gap-2 text-sm">Reason<input required maxLength={500} value={reason} disabled={busy} onChange={e=>setReason(e.target.value)} className="min-h-11 rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100"/></label>
     <button className={button} disabled={busy||!reason.trim()}>Confirm cancellation</button>
    </form>:null}
   </>:null}
  </div>:null}
  {loaded&&!receipt&&!blocked?<>
   {activeReview&&operation?.kind!=='cancel'?<>
    <p className="mt-5 text-sm text-slate-400">Shipping warehouse</p><p className="mt-1 text-xl font-semibold text-cyan-200">{activeReview.warehouse_name}</p>
    <p className="mt-3 text-sm text-slate-300">Hold the complete order at this warehouse. No payment is taken by this step.</p>
    <details className="mt-3 text-sm text-slate-300"><summary className="min-h-11 cursor-pointer py-3">Stock details</summary><ul className="space-y-2">{activeReview.allocations.map(line=><li key={line.order_item_id}>{line.quantity} units · Lot {line.stock.lot_number}{line.stock.expires_at?` · Expiry ${line.stock.expires_at}`:''}</li>)}</ul></details>
    <form className="mt-4 grid gap-4" onSubmit={e=>{e.preventDefault();if(!confirmed)return;void run(operation??{kind:'hold',review:activeReview,requestId},true);}}>
     <label className="flex items-start gap-3 text-sm text-slate-200"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy} className="mt-1 size-5"/>I want to hold this order at the warehouse shown.</label>
     <button className={button} disabled={busy||!confirmed}>{busy?'Checking order…':operation?'Retry this stock hold':'Hold stock'}</button>
    </form>
   </>:!operation?<p className="mt-4 text-slate-300">{unavailable}</p>:null}
   {operation?<div className="mt-4 flex flex-wrap gap-3">
    <button className={secondary} disabled={busy} onClick={()=>void run(operation,false)}>Check saved result</button>
    {operation.kind==='hold'?<button className={secondary} disabled={busy} onClick={()=>void refresh()}>Review stock again</button>:<button className={button} disabled={busy} onClick={()=>void run(operation,true)}>Retry this cancellation</button>}
   </div>:null}
  </>:null}
  {error?<p role="alert" className="mt-4 text-sm text-amber-200">{error}</p>:null}
 </section>;
}
