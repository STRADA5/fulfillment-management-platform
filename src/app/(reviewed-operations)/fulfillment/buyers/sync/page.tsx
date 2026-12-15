import Link from 'next/link';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {BuyerCatalogSyncReview,BuyerCatalogSyncResult} from '@/lib/fulfillment-inventory/buyer-catalog-sync';
import {synchronizeBuyerCatalog} from './actions';
export const dynamic='force-dynamic';
export default async function BuyerCatalogSync({searchParams}:{searchParams:Promise<{owner?:string;account?:string;request?:string;check?:string}>}){
 const query=await searchParams,p=z.object({owner:z.uuid(),account:z.uuid()}).safeParse(query),request=z.uuid().safeParse(query.request).data??randomUUID();
 const{client,user}=await getFulfillmentAccessSession();let review:z.infer<typeof BuyerCatalogSyncReview>|null=null,receipt:z.infer<typeof BuyerCatalogSyncResult>|null=null;
 if(p.success){const r=await client.rpc('read_fulfillment_buyer_catalog_sync',{p_owner:p.data.owner,p_account:p.data.account}),v=BuyerCatalogSyncReview.safeParse(r.data);
  if(!r.error&&v.success&&v.data.actor_id===user.id&&v.data.owner_id===p.data.owner&&v.data.account_id===p.data.account)review=v.data;
  if(z.uuid().safeParse(query.request).success){const r=await client.rpc('read_fulfillment_buyer_catalog_sync_result',{p_owner:p.data.owner,p_account:p.data.account,p_request:request}),v=BuyerCatalogSyncResult.safeParse(r.data);
   if(!r.error&&v.success&&v.data.actor_id===user.id&&v.data.owner_id===p.data.owner&&v.data.account_id===p.data.account&&v.data.request_id===request)receipt=v.data;}}
 const money=(c:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100);
 return <main className="mx-auto grid max-w-5xl gap-5 p-4 text-slate-100 sm:p-7"><Link href={p.success?`/fulfillment/buyers?owner=${p.data.owner}`:'/fulfillment/buyers'} className="min-h-11 text-cyan-200 underline">Buyer accounts</Link>
  <h1 className="text-3xl font-semibold">Publish approved warehouse stock</h1>
  <p>Review current released lots and the existing account’s approved package prices together. This creates catalog offers without changing stock, accounts or payment records.</p>
  {receipt?<p role="status" className="rounded-xl border border-cyan-700 p-4">Verified: {receipt.saved_count} warehouse offers saved for this account.</p>:query.check?<p role="alert">The original save could not be verified. Keep this request before retrying.</p>:null}
  {!review?<p role="alert">This account’s current catalog review could not be verified using your existing publication access.</p>:<><h2 className="text-xl font-semibold">{review.account_name} · {review.pricing_tier.replaceAll('_',' ')}</h2>
   {review.blocked.length?<div role="alert" className="rounded-xl border border-amber-500 p-4">{review.blocked.length} lots still require a package, price or source review. Nothing will be published by this form.<ul>{review.blocked.map(b=><li key={b.batch_id}>{b.product_name}</li>)}</ul></div>:null}
   <div className="grid gap-3 sm:grid-cols-2">{review.items.map((item,index)=><article key={index} className="min-w-0 rounded-xl border border-slate-700 bg-slate-900 p-4"><h3 className="break-words font-semibold">{item.product.name}</h3><p>{item.pack.units_per_pack} items per package · {money(item.pricing.approved_pack_terms.unit_price_cents)}</p><p className="break-all text-xs text-slate-300">{item.pack.sku}</p></article>)}</div>
   {!review.blocked.length&&review.items.length?<form action={synchronizeBuyerCatalog} className="grid gap-4 rounded-xl border border-slate-700 bg-slate-900 p-5">
    <input type="hidden" name="snapshot" value={JSON.stringify(review)}/><input type="hidden" name="request" value={request}/>
    <label className="grid gap-2">Review reference<input name="reference" required maxLength={120} className="min-h-11 rounded border border-slate-600 bg-slate-950 px-3"/></label>
    <label className="flex min-h-11 items-start gap-3"><input type="checkbox" name="reviewed" value="yes" required/>I reviewed this account, its approved prices and the displayed released stock lots.</label>
    <button className="min-h-11 justify-self-start rounded bg-cyan-300 px-4 py-3 font-semibold text-slate-950">Publish reviewed warehouse offers</button>
   </form>:null}</>}
 </main>;
}
