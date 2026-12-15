import Link from 'next/link';
import {redirect} from 'next/navigation';
import {createSupabaseServerClient} from '@/lib/supabase/server';
import {parseCustomerOrderIntentQuery} from '@/lib/customer-portal/order-intent-contracts';
import {listCustomerOrderIntents} from '@/lib/customer-portal/order-intents';
import {readCheckoutOriginal} from '@/lib/customer-portal/checkout-original';
import {CheckoutOriginalRequest} from '@/components/customer-portal/checkout-original';
export const dynamic='force-dynamic';
const link='inline-block min-h-12 py-3 text-cyan-200 underline';
const usd=(v:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v/100);
export default async function CustomerRequestsPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const raw=await searchParams,q=parseCustomerOrderIntentQuery(raw),client=await createSupabaseServerClient(),{data,error}=await client.auth.getUser();
 const base=q?`/order/requests?account=${q.account}`:'/order';
 const destination=q?.request?`${base}&request=${q.request}`:q?.before?`${base}&beforeAt=${encodeURIComponent(q.before.registered_at)}&beforeRequest=${q.before.request_id}`:base;
 if(error||!data.user)redirect(`/login?next=${encodeURIComponent(destination)}`);
 let detail:Awaited<ReturnType<typeof readCheckoutOriginal>>|undefined,index:Awaited<ReturnType<typeof listCustomerOrderIntents>>|undefined,unavailable=false;
 if(q)try{if(q.request)detail=await readCheckoutOriginal({account_id:q.account,actor_user_id:data.user.id,request_id:q.request});else{index=await listCustomerOrderIntents(q.account,q.before);if(index.actor_user_id.toLowerCase()!==data.user.id.toLowerCase()||index.account_id.toLowerCase()!==q.account.toLowerCase())throw Error('History identity changed');}}catch{unavailable=true;index=undefined;}
 return <main className="min-h-screen bg-[#031221] px-4 py-8 text-slate-100 sm:px-6"><div className="mx-auto max-w-4xl">
  <header><p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">Strada customer ordering</p><h1 className="mt-2 text-3xl font-semibold">Your saved checkout requests</h1><p className="mt-3 break-all text-sm text-slate-300">Signed in as {data.user.email}</p></header>
  <p className="mt-5 text-sm text-amber-100">Find your original review or order after closing a tab. History is limited to your current approved account and login. A missing or busy result does not mean an order failed. Do not replace an unknown order on that basis.</p>
  <Link className={link} href={q?`/order?account=${q.account}`:'/order'}>Customer catalog and recent orders</Link>
  {!q?<p role="alert" className="mt-5 rounded-xl border border-amber-500 p-5 text-amber-100">Choose an explicit customer account from the ordering page. Invalid, duplicated or mixed request/cursor fields cannot become a different history lookup.</p>:<>
   <p className="break-all text-xs text-slate-400">Account {q.account}</p>
   <form method="get" aria-label="Find original checkout request" className="mt-6 grid min-w-0 gap-3 rounded-xl border border-slate-700 bg-slate-900 p-5"><input type="hidden" name="account" value={q.account}/><label className="grid gap-2 text-sm">Original request ID<input name="request" required minLength={36} maxLength={36} defaultValue={q.request??''} className="min-h-12 min-w-0 rounded border border-slate-600 bg-slate-950 px-3"/></label><button className="min-h-12 rounded border border-cyan-300 px-4 font-semibold text-cyan-100">Read original request</button></form>
   {q.request?<CheckoutOriginalRequest key={JSON.stringify([data.user.id,q.account,q.request])} scope={{actor_user_id:data.user.id,account_id:q.account,request_id:q.request}} incoming={detail??null} unavailable={unavailable}/>:<>
    {unavailable?<p role="alert" className="mt-6 rounded-xl border border-amber-500 p-5 text-amber-100">Saved requests are unavailable or busy. Keep your original reference and repeat this read; no empty history or failure verdict is being substituted.</p>:<section aria-label="Saved checkout history" className="mt-6 grid gap-4">
     {index?.items.map(item=><article key={item.request_id} className="min-w-0 rounded-xl border border-slate-700 bg-slate-900 p-5"><h2 className="break-words text-lg font-semibold">{item.first_label.product_name} · {item.first_label.variant_name}</h2><p className="mt-2 break-all text-sm text-slate-300">{item.first_label.sku} · {item.first_label.quantity} package(s){item.line_count>1?` · ${item.line_count} product lines`:''}</p><p className="mt-2 font-semibold">{item.state==='submitted'?'Original order submitted':item.state==='abandoned'?'Review abandoned':'Review saved — check original request'}</p><p className="mt-2 text-sm">Original reviewed total: {usd(item.expected_total)}</p><p className="mt-2 break-all text-xs text-slate-400">{item.registered_at}<br/>Request {item.request_id}</p><Link href={`${base}&request=${item.request_id}`} className={link}>Open original request</Link></article>)}
     {index?.items.length===0?<p className="rounded-xl border border-slate-700 p-5 text-sm text-amber-100">No matching registrations are visible in this page. Unregistered or in-flight requests are not ruled out. Check an original reference when available; this is not permission to replace an unknown order.</p>:null}
    </section>}
    {index?.next_cursor?<Link href={`${base}&beforeAt=${encodeURIComponent(index.next_cursor.registered_at)}&beforeRequest=${index.next_cursor.request_id}`} className={link}>Older saved requests</Link>:null}
   </>}
   <Link href={base} className={link}>Newest saved requests</Link>
  </>}
 </div></main>;
}
