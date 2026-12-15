'use client';
import {useEffect,useRef,useState,useTransition} from 'react';
import Link from 'next/link';
import {z} from 'zod';
import {backorderAction} from './actions';
import {BackorderReview,BackorderShippingAddress,approvedBackorderCheckoutUrl,backorderStatus,type BackorderReviewData,type BackorderDocumentData,type BackorderWorkspaceData} from '@/lib/customer-portal/backorder-contracts';
import {useFormReady} from '@/lib/fulfillment-inventory/use-form-ready';
import {CustomerProductSpecificationView} from '@/components/customer-portal/product-specification';
const button='min-h-12 rounded bg-cyan-300 px-4 py-3 font-bold text-slate-950 disabled:opacity-40';
const usd=(v:number)=>(v/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
const originalSchema=z.object({actor:z.uuid(),account:z.uuid(),request:z.uuid(),review:BackorderReview,attempted:z.boolean().default(false)});
export function BackorderForm({actor,account,workspace,initialDocument}:{actor:string;account:string;workspace:BackorderWorkspaceData|null;initialDocument:BackorderDocumentData|null}){
 const [cart,setCart]=useState<Record<string,number>>({}),[original,setOriginal]=useState<z.infer<typeof originalSchema>|null>(null),[document,setDocument]=useState(initialDocument),[error,setError]=useState('');
 const [pending,start]=useTransition(),busy=useRef(false),ready=useFormReady(),[loaded,setLoaded]=useState(false);
 const storageKey=`solseal-backorder:${actor}:${account}`;
 useEffect(()=>{try{const saved=originalSchema.safeParse(JSON.parse(localStorage.getItem(storageKey)??'null'));if(saved.success&&saved.data.actor===actor&&saved.data.account===account&&saved.data.review.account_id===account)setOriginal(saved.data);}catch{setError('Saved review recovery is unavailable in this browser. Keep the original order link.');}setLoaded(true);},[actor,account,storageKey]);
 const run=(operation:'review'|'confirm'|'read'|'pay')=>{
  if(busy.current||!ready||!loaded)return;busy.current=true;setError('');
  start(async()=>{try{
   const request=document?.request_id??original?.request??crypto.randomUUID();
   if(operation==='confirm'&&original){const frozen={...original,attempted:true};localStorage.setItem(storageKey,JSON.stringify(frozen));setOriginal(frozen);}
   const result=await backorderAction({actor,account,request,operation,payload:operation==='review'?Object.fromEntries(Object.entries(cart).filter(([,v])=>v>0)):original?.review});
   if(result.review){const saved={actor,account,request,review:result.review,attempted:false};localStorage.setItem(storageKey,JSON.stringify(saved));setOriginal(saved);}
   if(result.document){setDocument(result.document);history.replaceState(null,'',`/order/backorders?${new URLSearchParams({account,request:result.document.request_id})}`);}
   if(result.checkoutUrl){const url=approvedBackorderCheckoutUrl(result.checkoutUrl);if(url)window.location.assign(url);else setError('Payment destination could not be verified.');}
   if(result.error)setError(result.error);
  }catch{setError('This attempt could not be confirmed. Keep the original review and check its saved status before retrying.');}finally{busy.current=false;}});
 };
 const review:BackorderReviewData|undefined=document?.review??original?.review;
 const address=BackorderShippingAddress.safeParse(review?.shipping_address);
 if(document||original)return <section className="mt-6 grid gap-5 rounded-xl border border-slate-600 bg-slate-900 p-5">
  <h2 className="text-xl font-semibold">{document?document.order_number:'Review backorder'}</h2>
  <p className="font-semibold text-amber-200">{document?backorderStatus(document.status):'Backordered · full payment upfront'}</p>
  <p className="text-sm text-slate-300">These packages are not reserved from current stock. Delivery will be confirmed when stock is available.</p>
  <ul>{review?.lines.map(l=><li className="min-w-0 border-b border-slate-700 py-3" key={l.variant_id}>{l.name} · {l.size} per package · {l.quantity} × {usd(l.unit_price_cents)}<p className="mt-1 break-words text-sm text-slate-300">{l.sku}</p>{l.customer_specification?<CustomerProductSpecificationView specification={l.customer_specification} historical/>:null}</li>)}</ul>
  {review?<dl className="grid grid-cols-2 gap-2"><dt>Items</dt><dd className="text-right">{usd(review.subtotal_cents)}</dd><dt>Shipping</dt><dd className="text-right">{usd(review.shipping_cents)}</dd><dt>Tax</dt><dd className="text-right">{usd(review.tax_cents)}</dd><dt className="font-bold">Pay in full</dt><dd className="text-right font-bold">{usd(review.total_cents)}</dd></dl>:null}
  {address.success?<div className="text-sm"><p className="font-semibold">Deliver to</p><p>{address.data.name}</p><p>{address.data.line1}{address.data.line2?`, ${address.data.line2}`:''}</p><p>{address.data.city}, {address.data.region} {address.data.postal_code}</p></div>:null}
  {document?.status==='paid_awaiting_stock'?<p role="status" className="rounded border border-emerald-500 p-4">Payment received. Your order remains backordered until the warehouse allocates released stock.</p>:null}
  {document?.status==='payment_review'?<p role="status" className="text-amber-200">Payment needs review. Contact your supplier before making another payment.</p>:null}
  {document?.status==='awaiting_payment'?<><p>Payment has not been verified. Returning from Stripe does not mark this order paid.</p><button className={button} disabled={pending||!ready||!loaded} onClick={()=>run('pay')}>Pay in full with Stripe</button><button className="min-h-12 underline" disabled={pending} onClick={()=>run('read')}>Refresh payment status</button></>:null}
  {!document?<>{!workspace?.payment_ready?<p className="text-amber-200">Your supplier’s live payment setup is not ready. Keep this review and contact your supplier.</p>:null}<button className={button} disabled={pending||!ready||!loaded||!workspace?.payment_ready} onClick={()=>run('confirm')}>Confirm backorder</button><button className="min-h-12 underline" disabled={pending} onClick={()=>run('read')}>Check saved order</button></>:null}
  {!document&&original&&!original.attempted?<button className="min-h-12 underline" disabled={pending} onClick={()=>{localStorage.removeItem(storageKey);setOriginal(null);}}>Edit selection</button>:null}
  {document&&['paid_awaiting_stock','stock_allocated','cancelled','refunded'].includes(document.status)?<button className="min-h-12 underline" disabled={pending} onClick={()=>{localStorage.removeItem(storageKey);setOriginal(null);setDocument(null);setCart({});history.replaceState(null,'',`/order/backorders?account=${account}`);}}>Start another backorder</button>:null}
  {error?<p role="alert" className="text-amber-200">{error}</p>:null}
  <Link className="min-h-11 py-3 text-cyan-200 underline" href={`/order?account=${account}`}>Back to supplier catalog</Link>
 </section>;
 return <section className="mt-6 grid gap-5"><p>Backordered packages require payment in full. They stay separate from available stock, with no promised delivery date.</p>
  {!workspace?<p role="alert">Backorders could not be loaded. Check your supplier access.</p>:<>{workspace.offers.map(item=><article key={item.variant_id} className="grid min-w-0 gap-3 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="font-semibold">{item.name} · {item.size} per package</h2><p className="break-words text-sm text-slate-300">{item.sku}</p><p className="text-sm text-amber-200">Backordered · pay in full</p><p>{usd(item.unit_price_cents)} per package</p>{item.customer_specification?<CustomerProductSpecificationView specification={item.customer_specification}/>:null}<label className="grid gap-2">Packages<input type="number" min={0} max={item.maximum_quantity} step={1} value={cart[item.variant_id]??0} onChange={e=>setCart({...cart,[item.variant_id]:Number(e.target.value)})} className="min-h-12 rounded border border-slate-500 bg-slate-950 px-3"/></label></article>)}
   {!workspace.offers.length?<p>No approved packages are currently offered for backorder.</p>:<button className={button} disabled={pending||!ready||!loaded||!Object.values(cart).some(v=>v>0)} onClick={()=>run('review')}>Review backorder</button>}
  </>}{error?<p role="alert" className="text-amber-200">{error}</p>:null}</section>;
}
