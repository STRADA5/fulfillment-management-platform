'use client';
import {startTransition,useActionState,useRef} from 'react';
import {useRouter} from 'next/navigation';
import {confirmCustomerCancellationAction,recoverCustomerCancellationAction} from '@/app/order/cancellation-actions';
import {CustomerCancellationSchema,customerCancellationMatches,retainCustomerCancellationUncertainty,type CustomerCancellation,type CustomerCancellationState} from '@/lib/customer-portal/cancellation-contracts';
import {CustomerCancellationReviewSchema,customerCancellationForm,type CustomerCancellationReview} from '@/lib/customer-portal/cancellation-review';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
const primary='min-h-12 rounded bg-cyan-300 px-4 py-3 font-bold text-slate-950 disabled:opacity-40';
const secondary='min-h-12 rounded border border-slate-600 px-4 py-3 text-cyan-100 disabled:opacity-40';
const usd=(v:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v/100);
const destination=(account:string,order:string,request?:string)=>`/order/cancellations?account=${account}&order=${order}${request?`&request=${request}`:''}`;
export function CustomerCancellationSaved({saved}:{saved:CustomerCancellation}){
 return <section role="status" aria-label="Verified cancellation confirmation" className="mt-6 grid min-w-0 gap-4 rounded-xl border border-emerald-500 bg-slate-900 p-5">
  <h2 className="text-xl font-semibold text-emerald-200">Cancellation saved: {saved.order_number}</h2>
  <p>Historical unpaid cancellation · original order total {usd(saved.snapshot.total_cents)}</p>
  <ul className="grid gap-3">{saved.released_lines.map(line=><li key={line.reservation_id} className="min-w-0 break-words">{line.quantity} reserved stock unit(s) released · {line.product_name} · {line.variant_name}<br/><span className="break-all text-sm text-slate-300">{line.sku}<br/>Original lot/batch {line.batch_id}</span></li>)}</ul>
  <p className="text-sm text-amber-100">Saved evidence records the original stock release once. This is not current sellable availability, a refund, a new order, payment confirmation or permission to ship. There were no payment transactions or shipments at cancellation. Lot and quality holds still apply.</p>
  <details className="text-sm"><summary className="min-h-12 cursor-pointer py-3">Original cancellation evidence</summary><p className="break-all">Account {saved.account_id}<br/>Order {saved.order_id}<br/>Original cancellation request {saved.request_id}<br/>Original submission request {saved.submission_request_id}<br/>Recorded {saved.created_at}</p></details>
  <a className="min-h-12 py-3 text-cyan-200 underline" href={destination(saved.account_id,saved.order_id,saved.request_id)}>Read original cancellation</a>
  <a className="min-h-12 py-3 text-cyan-200 underline" href={`/order?account=${saved.account_id}#recent-orders`}>View current recent orders</a>
 </section>;
}
export function CustomerCancellationController({review,actorId,unavailable=false,onKeep}:{review:CustomerCancellationReview;actorId:string;unavailable?:boolean;onKeep?:()=>void}){
 const router=useRouter(),ready=useFormReady(),original=useRef(review),busy=useRef(false),attempted=useRef(false),mode=useRef<'confirm'|'read'>('read');
 const r=original.current,valid=CustomerCancellationReviewSchema.safeParse(r).success&&r.actorId.toLowerCase()===actorId.toLowerCase();
 const [state,dispatch,pending]=useActionState(async(previous:CustomerCancellationState):Promise<CustomerCancellationState>=>{
  if(!valid){busy.current=false;return {uncertain:true,error:'The original customer context changed. Read the original order with the correct login.'};}
  try{const next=mode.current==='confirm'?await confirmCustomerCancellationAction({},customerCancellationForm(r,true)):await recoverCustomerCancellationAction({},customerCancellationForm(r));
   if(!next||(!next.saved&&!next.error&&!next.uncertain))throw Error('Missing result');
   if(next.saved){const p=CustomerCancellationSchema.safeParse(next.saved);if(!p.success||!customerCancellationMatches(p.data,r,actorId))throw Error('Wrong proof');return {saved:p.data,replayed:next.replayed};}
   return retainCustomerCancellationUncertainty(previous,next);
  }catch{return {uncertain:true,error:'Connection interrupted. Keep this original order and cancellation reference. Do not assume stock was released.'};}
  finally{busy.current=false;}
 },{});
 if(state.saved)return <CustomerCancellationSaved saved={state.saved}/>;
 const run=(operation:typeof mode.current)=>{if(!valid||!ready||pending||busy.current)return;busy.current=true;mode.current=operation;if(operation==='confirm')attempted.current=true;startTransition(()=>dispatch());};
 return <section aria-label="Review customer cancellation" className="mt-6 grid min-w-0 gap-4 rounded-xl border border-cyan-600 bg-slate-900 p-5">
  <h2 className="text-xl font-semibold">{state.uncertain?'Cancellation outcome unverified':'Review unpaid cancellation'}</h2>
  <p className="break-words font-semibold">{r.orderNumber} · reviewed order total {usd(r.totalCents)}</p>
  <p className="text-sm text-amber-100">Confirm cancels only this original unpaid order, if the server still permits it. It releases the existing reservation once; it does not refund a payment or cancel a different order. {!attempted.current&&!state.uncertain?'Opening this review has not requested cancellation.':'Keep this original reference until its outcome is verified; do not assume stock was released.'}</p>
  <p className="break-all text-xs text-slate-300">Account {r.accountId}<br/>Order {r.orderId}<br/>Cancellation request {r.requestId}</p>
  {state.error?<p role="alert" className="rounded border border-amber-500 p-4 text-amber-100">{state.error}</p>:null}
  {unavailable?<p className="text-sm text-amber-100">Fresh order history is unavailable. The original cancellation reference stays locked here.</p>:null}
  <div className="flex flex-wrap gap-3"><button type="button" className={primary} disabled={!valid||!ready||pending} onClick={()=>run('confirm')}>{pending?'Verifying…':state.uncertain?'Retry same cancellation':'Confirm cancellation'}</button>
   <button type="button" className={secondary} disabled={!valid||!ready||pending} onClick={()=>run('read')}>Check cancellation evidence</button>
   {!attempted.current&&!state.uncertain&&onKeep?<button type="button" className={secondary} disabled={!ready||pending} onClick={()=>{if(!busy.current)onKeep();}}>Keep order — do not cancel</button>:null}</div>
  <a href={destination(r.accountId,r.orderId,r.requestId)} target="_blank" rel="noopener noreferrer" className="min-h-12 py-3 text-cyan-200 underline">Open original cancellation in another tab</a>
  <button type="button" className={secondary} disabled={!ready||pending} onClick={()=>{if(!busy.current)router.refresh();}}>Refresh current view</button>
 </section>;
}
export function CustomerCancellationRecovery({actorId,accountId,orderId,requestId,incoming,unavailable}:{actorId:string;accountId:string;orderId:string;requestId?:string;incoming:CustomerCancellation|null;unavailable:boolean}){
 const router=useRouter(),saved=useRef<CustomerCancellation|null>(null),p=CustomerCancellationSchema.safeParse(incoming);
 if(!saved.current&&p.success&&customerCancellationMatches(p.data,{accountId,orderId},actorId))saved.current=p.data;
 if(saved.current)return <CustomerCancellationSaved saved={saved.current}/>;
 return <section className="mt-6 grid min-w-0 gap-4 rounded-xl border border-amber-500 bg-slate-900 p-5">
  <p role="alert" className="text-amber-100">{unavailable?'Original cancellation evidence is unavailable or busy. Keep the reference and repeat this read.':'No matching cancellation evidence is visible. It may still be in flight or predate capture. This does not prove failure or stock release.'}</p>
  <p className="break-all text-xs text-slate-300">Account {accountId}<br/>Order {orderId}{requestId?<><br/>Attempt reference {requestId}</>:null}</p>
  <p className="text-sm">This read does not submit cancellation, create a request key or authorize a replacement order.</p>
  <button type="button" className={secondary} onClick={()=>router.refresh()}>Refresh cancellation evidence</button>
 </section>;
}
