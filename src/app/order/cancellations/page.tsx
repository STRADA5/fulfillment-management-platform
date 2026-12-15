import Link from 'next/link';
import {redirect} from 'next/navigation';
import {createSupabaseServerClient} from '@/lib/supabase/server';
import {readCustomerCancellation} from '@/lib/customer-portal/cancellation';
import {parseCustomerCancellationQuery} from '@/lib/customer-portal/cancellation-review';
import {CustomerCancellationRecovery} from '@/components/customer-portal/cancellation';
export const dynamic='force-dynamic';
export default async function CustomerCancellationsPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const q=parseCustomerCancellationQuery(await searchParams),client=await createSupabaseServerClient(),{data}=await client.auth.getUser();
 const base=q?`/order/cancellations?account=${q.account}`:'/order',path=q?.order?`${base}&order=${q.order}${q.request?`&request=${q.request}`:''}`:base;
 if(!data.user)redirect(`/login?next=${encodeURIComponent(path)}`);
 let saved:Awaited<ReturnType<typeof readCustomerCancellation>>|undefined,unavailable=false;
 if(q?.order)try{saved=await readCustomerCancellation(q.account,q.order);}catch{unavailable=true;}
 return <main className="min-h-screen bg-[#031221] px-4 py-8 text-slate-100 sm:px-6"><div className="mx-auto max-w-4xl">
  <header><p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">Strada customer ordering</p><h1 className="mt-2 text-3xl font-semibold">Original cancellation evidence</h1><p className="mt-3 break-all text-sm text-slate-300">Signed in as {data.user.email}</p></header>
  <p className="mt-5 text-sm text-amber-100">Read the saved cancellation for your original order. Missing or busy evidence cannot prove stock was released. No cancellation or new order is submitted by this page.</p>
  <Link href={q?`/order?account=${q.account}#recent-orders`:'/order'} className="inline-block min-h-12 py-3 text-cyan-200 underline">Current catalog and recent orders</Link>
  {!q?<p role="alert" className="mt-5 rounded border border-amber-500 p-5">Choose an explicit account from recent orders. Invalid or duplicate fields cannot become a different lookup.</p>:<>
   <form method="get" aria-label="Find original cancellation" className="mt-5 grid min-w-0 gap-3 rounded-xl border border-slate-700 bg-slate-900 p-5"><input type="hidden" name="account" value={q.account}/><label className="grid gap-2 text-sm">Original order ID<input required name="order" minLength={36} maxLength={36} defaultValue={q.order??''} className="min-h-12 min-w-0 rounded border border-slate-600 bg-slate-950 px-3"/></label><button className="min-h-12 rounded border border-cyan-300 px-4 font-semibold text-cyan-100">Read original cancellation</button></form>
   {q.order?<CustomerCancellationRecovery key={JSON.stringify([data.user.id,q.account,q.order,q.request??null])} actorId={data.user.id} accountId={q.account} orderId={q.order} requestId={q.request} incoming={saved?.cancellation??null} unavailable={unavailable}/>:null}
  </>}
 </div></main>;
}
