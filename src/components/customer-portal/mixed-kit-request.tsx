'use client';
import {startTransition,useActionState,useRef,useState} from 'react';
import {confirmMixedKitRequestAction,inspectMixedKitRequestAction} from '@/app/order/mixed-kit-actions';
import {checkedMixedKitRequest,mixedKitRequestForm,mixedKitRequestUrl,sameMixedKitOriginal,type MixedKitRequestRead,type MixedKitRequestScope,type MixedKitRequestState} from '@/lib/customer-portal/mixed-kit-request-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
import {CustomerProductSpecificationView} from './product-specification';
const button='min-h-12 rounded bg-cyan-300 px-4 py-3 font-bold text-slate-950 disabled:cursor-not-allowed disabled:opacity-40';
const secondary='min-h-12 rounded border border-slate-600 px-4 py-3 text-cyan-100 disabled:opacity-40';
const usd=(cents:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
const uncertain=():MixedKitRequestState=>({uncertain:true,error:'Original outcome remains unverified. Keep this original account, review and key; do not start a replacement order.'});
export function MixedKitOrderRequest({scope,document,unavailable=false}:{scope:MixedKitRequestScope;document:unknown;unavailable?:boolean}){
 const boundary=useRef({...scope}),last=useRef<MixedKitRequestRead|null>(null),frozen=useRef<{document:MixedKitRequestRead;form:FormData}|null>(null);
 const busy=useRef(false),mode=useRef<'read'|'confirm'>('read'),[itemsReviewed,setItemsReviewed]=useState(false),[paymentPending,setPaymentPending]=useState(false),[reviewed,setReviewed]=useState(false);
 const ready=useFormReady();
 const [state,dispatch,pending]=useActionState(async(previous:MixedKitRequestState):Promise<MixedKitRequestState>=>{
  try{
   const result=mode.current==='confirm'&&frozen.current?
    await confirmMixedKitRequestAction({},frozen.current.form):await inspectMixedKitRequestAction({},mixedKitRequestForm(boundary.current));
   const proof=checkedMixedKitRequest(result.document,boundary.current),original=frozen.current?.document??last.current;
   if(!proof||(original&&!sameMixedKitOriginal(proof,original)))return uncertain();
   const submitted=proof.request!.base_intent.state==='submitted';
   return {document:proof,uncertain:!submitted&&(previous.uncertain||mode.current==='confirm'||result.uncertain),error:!submitted&&(previous.uncertain||result.uncertain)?uncertain().error:undefined};
  }catch{return uncertain();}finally{busy.current=false;}
 },{});
 if(!equalEvidence(scope,boundary.current))return <p role="alert" className="mt-8 rounded-xl border border-amber-500 p-5 text-amber-100">Account or sign-in changed. Return to the exact original request; no order controls are available here.</p>;
 for(const value of [document,state.document]){
  const candidate=checkedMixedKitRequest(value,boundary.current),original=frozen.current?.document??last.current;
  if(candidate&&(!original||sameMixedKitOriginal(candidate,original))&&(!last.current||last.current.request!.base_intent.state==='prepared'))last.current=candidate;
 }
 const saved=last.current,request=saved?.request,working=pending||busy.current,url=mixedKitRequestUrl(boundary.current);
 const run=(operation:'read'|'confirm')=>{
  if(!ready||pending||busy.current||operation==='confirm'&&!frozen.current)return;
  busy.current=true;mode.current=operation;startTransition(()=>dispatch());
 };
 const reference=<p className="break-all text-xs text-slate-300">Account {scope.account_id}<br/>Original request {scope.request_id}</p>;
 if(request?.base_intent.state==='submitted'&&request.confirmation)return <section role="status" aria-label="Verified mixed-kit order" className="mt-8 grid gap-4 rounded-xl border border-emerald-500 bg-slate-900 p-5">
  <h2 className="text-xl font-semibold text-emerald-200">Order saved: {request.confirmation.snapshot.order_number}</h2>
  <p>Original reviewed total: {usd(request.confirmation.snapshot.total_cents)}</p>{reference}
  <p className="text-sm text-amber-100">Historical submission confirmation: payment was pending and fulfillment was on payment review. This is not proof of current payment, stock, packing or permission to ship. Retrying did not reserve stock again.</p>
  <a href={url} className="min-h-12 py-3 text-cyan-200 underline">Read this original mixed-kit request</a>
 </section>;
 if(request?.base_intent.state==='abandoned')return <section role="status" className="mt-8 grid gap-4 rounded-xl border border-amber-500 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Original review is closed</h2>{reference}<p>This historical review was abandoned. It is not an order confirmation or permission to replace another uncertain request. No confirmation controls are offered.</p><a href={url} className="min-h-12 py-3 text-cyan-200 underline">Read this closed original request</a></section>;
 return <section aria-label="Original mixed-kit request" className="mt-8 grid min-w-0 gap-4 rounded-xl border border-cyan-700 bg-slate-900 p-5">
  <h2 className="text-xl font-semibold">{state.uncertain?'Original mixed-kit outcome unverified':request?'Saved mixed-kit review — not an order':'Original mixed-kit request unavailable'}</h2>{reference}
  {request?<>
   <p className="text-sm text-cyan-200">Reviewed account policy: minimum {request.review.policy_context.record.policy.minimum_total_kits} physical kit(s) per order across products, strengths and kits of 6, 10 or 12; additional kits one at a time.</p>
   <ul className="grid gap-3">{request.review.items.map(item=><li key={item.variant_id} className="min-w-0 break-words"><p>{item.quantity} × {item.product_name} · {item.variant_name} · Kit of {item.units_per_pack}</p><p className="break-all text-sm text-slate-300">{item.sku}</p><p>{usd(item.unit_price_cents*item.quantity)}</p>{item.customer_specification?<CustomerProductSpecificationView specification={item.customer_specification} historical/>:null}</li>)}</ul>
   <p className="font-semibold">Original reviewed total: {usd(request.review.totals.total_cents)}</p><p className="whitespace-pre-wrap break-words">Note: {request.review.input.notes??'None'}</p>
   <p className="text-sm text-amber-100">Historical review, not current stock or eligibility. Confirmation rechecks policy, prices, quality, available stock and access. Saving the review reserved nothing; confirming reserves once. No payment is collected here.</p>
   <form method="post" aria-label="Review original mixed-kit order" onSubmit={event=>event.preventDefault()} className="grid gap-3">
    <fieldset disabled={!ready||working||reviewed} className="grid gap-3 rounded border border-slate-600 p-4">
     <label className="flex min-h-11 gap-3"><input type="checkbox" checked={itemsReviewed} onChange={event=>setItemsReviewed(event.target.checked)}/>I reviewed these exact packages, quantities, total and original request.</label>
     <label className="flex min-h-11 gap-3"><input type="checkbox" checked={paymentPending} onChange={event=>setPaymentPending(event.target.checked)}/>I understand payment verification is separate and this does not authorize shipping.</label>
    </fieldset>
    {!reviewed?<button type="button" disabled={!ready||working||!itemsReviewed||!paymentPending} className={button} onClick={()=>{
     if(!ready||busy.current||pending||!itemsReviewed||!paymentPending||!last.current||frozen.current)return;
     frozen.current={document:structuredClone(last.current),form:mixedKitRequestForm(boundary.current,true)};setReviewed(true);
    }}>Review original order</button>:<button type="button" disabled={!ready||working} className={button} onClick={()=>run('confirm')}>{state.uncertain?'Retry original order':'Confirm original order'}</button>}
   </form>
  </>:<p role="alert" className="text-amber-100">No complete matching proof is available. It may be missing, in flight, denied or not installed. This does not prove failure or authorize a new key. Keep the original reference.</p>}
  {unavailable?<p className="text-sm text-amber-100">The latest read is unavailable. Any retained original review stays locked.</p>:null}
  {state.error?<p role="alert" className="text-amber-100">{state.error}</p>:null}
  <button type="button" disabled={!ready||working} className={secondary} onClick={()=>run('read')}>Check original request</button>
  <a href={url} target="_blank" rel="noopener noreferrer" className="min-h-12 py-3 text-cyan-200 underline">Open original request in another tab</a>
 </section>;
}
