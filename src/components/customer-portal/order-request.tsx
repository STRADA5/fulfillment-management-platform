'use client';
import {startTransition,useActionState,useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {confirmCustomerOrderAction} from '@/app/order/confirmation-actions';
import {registerCustomerOrderIntentAction,inspectCustomerOrderIntentAction,abandonCustomerOrderIntentAction} from '@/app/order/intent-actions';
import {CustomerOrderIntentSchema,customerOrderIntentMatches,type CustomerOrderIntent,type CustomerOrderIntentState} from '@/lib/customer-portal/order-intent-contracts';
import {CustomerOrderConfirmationSchema,customerOrderConfirmationMatches,type CustomerOrderConfirmationState} from '@/lib/customer-portal/order-confirmation-contracts';
import {customerOrderForm,customerReviewFromIntent,customerReviewSpecificationMatches,type CustomerOrderReview} from '@/lib/customer-portal/order-review';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
import {CustomerOrderSavedView} from './order-saved';
import {CustomerProductSpecificationView} from './product-specification';
const button='min-h-12 rounded bg-cyan-300 px-4 py-3 font-bold text-slate-950 disabled:opacity-40';
const secondary='min-h-12 rounded border border-slate-600 px-4 py-3 text-cyan-100 disabled:opacity-40';
const usd=(v:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v/100);
type Outcome=CustomerOrderIntentState&CustomerOrderConfirmationState;
export function CustomerOrderRequest({actorId,accountId,requestId,original,incoming,registration,pendingRegistration=false,unavailable=false}:{actorId:string;accountId:string;requestId:string;original?:CustomerOrderReview;incoming?:CustomerOrderIntent|null;registration?:CustomerOrderIntentState;pendingRegistration?:boolean;unavailable?:boolean}){
 const router=useRouter(),ready=useFormReady(),frozen=useRef<CustomerOrderReview|null>(null),last=useRef<CustomerOrderIntent|null>(null),busy=useRef(false),mode=useRef<'register'|'read'|'submit'|'abandon'>('read');
 const [abandonReview,setAbandonReview]=useState(false);
 const valid=(candidate:unknown)=>{const p=CustomerOrderIntentSchema.safeParse(candidate);return p.success&&p.data.actor_user_id.toLowerCase()===actorId.toLowerCase()&&p.data.account_id.toLowerCase()===accountId.toLowerCase()&&p.data.request_id.toLowerCase()===requestId.toLowerCase()&&(!frozen.current||customerReviewSpecificationMatches(frozen.current,p.data.labels))?p.data:null;};
 if(!frozen.current){if(original?.input.actorId?.toLowerCase()===actorId.toLowerCase()&&original.input.accountId.toLowerCase()===accountId.toLowerCase()&&original.input.requestId.toLowerCase()===requestId.toLowerCase())frozen.current=original;else{const doc=valid(incoming);if(doc)frozen.current=customerReviewFromIntent(doc);}}
 const [state,dispatch,pending]=useActionState(async(previous:Outcome):Promise<Outcome>=>{
  const r=frozen.current;if(!r){busy.current=false;return {uncertain:true,error:'Original request is unavailable.'};}
  try{
   let next:Outcome;
   if(mode.current==='submit')next=await confirmCustomerOrderAction({},customerOrderForm(r.input));
   else if(mode.current==='register')next=await registerCustomerOrderIntentAction({},customerOrderForm(r.input));
   else if(mode.current==='read')next=await inspectCustomerOrderIntentAction({},customerOrderForm(r.input));
   else{const form=new FormData();for(const[k,v]of Object.entries({actorId,accountId,requestId,abandon:'yes'}))form.set(k,v);next=await abandonCustomerOrderIntentAction({},form);}
   if(!next||(!next.saved&&!next.intent&&!next.error&&!next.uncertain))throw Error('Unverifiable result');
   if(next.saved){const p=CustomerOrderConfirmationSchema.safeParse(next.saved);if(!p.success||!customerOrderConfirmationMatches(p.data,r.input,actorId,p.data.order_id)||!customerReviewSpecificationMatches(r,p.data.payload.lines))throw Error('Wrong proof');return {saved:p.data};}
   if(next.intent){const p=valid(next.intent);if(!p||!customerOrderIntentMatches(p,r.input,actorId))throw Error('Wrong intent');return {intent:p,uncertain:previous.uncertain&&p.state==='prepared',error:previous.uncertain&&p.state==='prepared'?'The original outcome is still unverified. Use this same request, or explicitly abandon it with verified proof.':undefined};}
   return {...next,stale:previous.uncertain?false:next.stale,uncertain:previous.uncertain||next.uncertain||mode.current==='abandon'||mode.current==='read'};
  }catch{return {uncertain:true,error:'Connection interrupted. Keep this original request; do not create a replacement. Check saved requests after reopening this page.'};}
  finally{busy.current=false;}
 },{});
 const r=frozen.current;
 for(const candidate of [incoming,registration?.intent,state.intent]){const doc=valid(candidate);if(r&&doc&&customerOrderIntentMatches(doc,r.input,actorId)&&(!last.current||last.current.state==='prepared'))last.current=doc;}
 const doc=last.current;
 if(state.saved)return <CustomerOrderSavedView saved={state.saved}/>;
 if(doc?.state==='submitted'&&doc.confirmation)return <CustomerOrderSavedView saved={doc.confirmation}/>;
 const index=`/order/requests?account=${accountId}`,detail=`${index}&request=${requestId}`;
 if(doc?.state==='abandoned')return <section role="status" aria-label="Abandoned checkout request" className="mt-8 grid gap-4 rounded-xl border border-emerald-500 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Original review abandoned</h2><p>No order was created for this registered request. Its key is permanently closed; delayed submissions with it are rejected. This did not cancel a submitted order or release stock.</p><p className="break-all text-xs">Original request {requestId}</p><a href={`/order?account=${accountId}&portal=${encodeURIComponent(doc.payload.portal)}`} className="min-h-12 py-3 text-cyan-200 underline">Start a new review</a><a className="min-h-12 py-3 text-cyan-200 underline" href={detail}>Read this closed request</a></section>;
 if(!r)return <section className="mt-8 grid gap-3 rounded-xl border border-amber-600 p-5"><p role="alert" className="text-amber-100">{unavailable?'Original checkout request is unavailable. Keep its reference and try this read again.':'No matching registered request is visible. It may still be in flight or predate registration. This is not proof of failure or permission to replace an unknown order.'}</p><a href={index} className="min-h-12 py-3 text-cyan-200 underline">Your saved checkout requests</a><button type="button" className={secondary} onClick={()=>router.refresh()}>Refresh current view</button></section>;
 const sourceMismatch=!!registration?.intent&&!valid(registration.intent);
 const working=pending||pendingRegistration,uncertain=state.uncertain||sourceMismatch||(registration?.uncertain&&!doc),error=state.error||(sourceMismatch?'Specification evidence did not match the original review. Keep this original request locked.':!doc?registration?.error:undefined);
 const run=(operation:typeof mode.current)=>{if(!ready||working||busy.current)return;busy.current=true;mode.current=operation;startTransition(()=>dispatch());};
 return <section aria-label="Confirm customer order" className="mt-8 grid min-w-0 max-w-3xl gap-4 rounded-xl border border-cyan-600 bg-slate-900 p-5">
  <h2 className="text-xl font-semibold">{uncertain?'Order outcome unverified':doc?'Review saved — not an order':'Saving original checkout review'}</h2>
  <p>Product purchase · {r.accountName}</p>
  <ul className="grid gap-3">{r.items.map(item=><li key={item.id} className="flex flex-wrap justify-between gap-2"><span className="min-w-0 break-words">{item.quantity} × {item.label}<br/><span className="break-all text-sm text-slate-300">{item.sku}</span></span>{item.total!==null?<span>{usd(item.total)}</span>:null}{item.specification?<CustomerProductSpecificationView specification={item.specification} historical/>:null}</li>)}</ul>
  {r.totals?<dl className="grid grid-cols-2 gap-2 border-y border-slate-600 py-4"><dt>Subtotal</dt><dd className="text-right">{usd(r.totals.subtotal)}</dd><dt>Shipping</dt><dd className="text-right">{usd(r.totals.shipping)}</dd><dt>Tax</dt><dd className="text-right">{usd(r.totals.tax)}</dd></dl>:<p className="text-sm text-amber-100">Recovered historical package labels and reviewed total, not a refreshed price quote or proof of available stock.</p>}
  <p className="font-semibold">Original reviewed total: {usd(r.input.expectedTotal)}</p><p className="whitespace-pre-wrap break-words text-sm">Note: {r.input.notes??'None'}</p>
  <p className="break-all text-xs text-slate-300">Account {accountId}<br/>Original request {requestId}</p>
  <p className="text-sm text-amber-100">Saving a review does not create an order, reserve stock or collect payment. Confirm uses only this original key and rechecks current prices, stock and access. Unpaid orders remain on payment review. A prepared or missing read cannot authorize a replacement.</p>
  {error?<p role="alert" className="rounded-lg border border-amber-500 p-4 text-amber-100">{error}</p>:null}
  {unavailable?<p className="text-sm text-amber-100">The fresh read is unavailable. Your original review remains locked.</p>:null}
  {abandonReview?<section aria-label="Review abandonment" className="grid gap-3 rounded-lg border border-amber-500 p-4"><h3 className="font-semibold">Close this original review without ordering?</h3><p className="text-sm">The server will close it only if no order has committed, and permanently reject delayed submissions with this key. A busy or unverified result will not unlock a new review.</p><button type="button" className={button} disabled={!ready||working} onClick={()=>run('abandon')}>Confirm abandon request</button><button type="button" className={secondary} disabled={working} onClick={()=>setAbandonReview(false)}>Keep original request</button></section>:<div className="flex flex-wrap gap-3">
   {doc?<button type="button" className={button} disabled={!ready||working||state.stale} onClick={()=>run('submit')}>{working?'Verifying…':uncertain?'Retry same order':'Confirm order'}</button>:<button type="button" className={button} disabled={!ready||working} onClick={()=>run('register')}>{working?'Saving review…':'Retry same review save'}</button>}
   <button type="button" className={secondary} disabled={!ready||working} onClick={()=>run('read')}>Check saved request</button>
   {doc?<button type="button" className={secondary} disabled={!ready||working} onClick={()=>{if(!working&&!busy.current)setAbandonReview(true);}}>Abandon this review</button>:null}
  </div>}
  <a href={detail} target="_blank" rel="noopener noreferrer" className="min-h-12 py-3 text-cyan-200 underline">Open original request in another tab</a>
  <a href={index} target="_blank" rel="noopener noreferrer" className="min-h-12 py-3 text-cyan-200 underline">Your saved checkout requests</a>
  <button type="button" className={secondary} disabled={!ready||working} onClick={()=>{if(!working&&!busy.current)router.refresh();}}>Refresh current view</button>
 </section>;
}
