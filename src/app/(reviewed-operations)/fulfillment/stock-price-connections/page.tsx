import Link from 'next/link';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {StockPriceIdentityReview,StockPriceIdentityResult} from '@/lib/fulfillment-pos/price-identities';
import {approveStockPriceConnections} from './actions';
export const dynamic='force-dynamic';
export default async function StockPriceConnections({searchParams}:{searchParams:Promise<{client?:string;request?:string;check?:string}>}){
 const query=await searchParams,p=z.uuid().safeParse(query.client),request=z.uuid().safeParse(query.request).data??randomUUID();
 const{client,user}=await getFulfillmentAccessSession();
 let review:z.infer<typeof StockPriceIdentityReview>|null=null,receipt:z.infer<typeof StockPriceIdentityResult>|null=null;
 if(p.success){const r=await client.rpc('read_shared_stock_price_identity_review',{p_client:p.data}),v=StockPriceIdentityReview.safeParse(r.data);
  if(!r.error&&v.success&&v.data.client_id===p.data&&v.data.actor_id===user.id)review=v.data;
  if(z.uuid().safeParse(query.request).success){const r=await client.rpc('read_shared_stock_price_identity_result',{p_client:p.data,p_request:request}),v=StockPriceIdentityResult.safeParse(r.data);
   if(!r.error&&v.success&&v.data.client_id===p.data&&v.data.actor_id===user.id&&v.data.request_id===request)receipt=v.data;}}
 const field='min-h-11 min-w-0 rounded border border-slate-600 bg-slate-950 px-3';
 return <main className="mx-auto grid max-w-4xl gap-5 p-4 text-slate-100 sm:p-7"><Link className="min-h-11 text-cyan-200 underline" href={p.success?`/fulfillment/pos?client=${p.data}`:'/fulfillment'}>Point of sale</Link>
  <h1 className="text-3xl font-semibold">Connect saved prices to warehouse stock</h1>
  <p>Review registered products whose existing selling prices use a different internal product code. Prices, ownership and account access stay unchanged.</p>
  {receipt?<p role="status" className="rounded-xl border border-cyan-700 bg-slate-900 p-4">Verified: {receipt.reviewed_rows} existing price rows connected to their reviewed warehouse product.</p>:query.check?<p role="alert" className="text-amber-200">The original review could not be verified. Keep this request before retrying.</p>:null}
  {!review?<p role="alert">This review requires your existing client pricing-management and source-manager access.</p>:!review.items.length?<p>No exact registered price connections need this review. Missing price amounts require the approved pricing workflow.</p>:<>
   <ul className="grid gap-3">{review.items.map((item,index)=><li key={index} className="min-w-0 rounded-xl border border-slate-700 bg-slate-900 p-5">
    <h2 className="break-words text-xl font-semibold">{item.source_name} · {item.source_specification}</h2><p className="mt-2">{item.mode==='retail'?'Retail':'Tier 2'} · Existing approved prices</p>
    <p className="mt-2 break-all text-sm text-slate-300">Selling reference: {item.seller_row.source_code}<br/>Warehouse reference: {item.source_code}</p>
   </li>)}</ul>
   <form action={approveStockPriceConnections} className="grid gap-4 rounded-xl border border-slate-700 bg-slate-900 p-5">
    <input type="hidden" name="client" value={review.client_id}/><input type="hidden" name="request" value={request}/><input type="hidden" name="snapshot" value={JSON.stringify(review)}/>
    <label className="grid gap-2">Review reference<input name="reference" className={field} required maxLength={120}/></label>
    <label className="flex min-h-11 items-start gap-3"><input type="checkbox" name="reviewed" value="yes" required/>I reviewed these exact registered identities. Their saved selling prices belong to the displayed warehouse products.</label>
    <button className="min-h-11 justify-self-start rounded bg-cyan-300 px-4 py-3 font-semibold text-slate-950">Connect reviewed existing prices</button>
   </form></>}
 </main>;
}
