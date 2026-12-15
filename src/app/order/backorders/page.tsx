import Link from 'next/link';
import {redirect} from 'next/navigation';
import {z} from 'zod';
import {getCustomerPortalSession} from '@/lib/customer-portal/data';
import {backorderRpc} from '@/lib/customer-portal/backorders';
import {backorderStatus} from '@/lib/customer-portal/backorder-contracts';
import {BackorderForm} from './forms';
import {ProductPurchaseNotice} from '@/components/customer-portal/order-purpose';
export default async function BackordersPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const q=await searchParams,account=z.uuid().safeParse(q.account),request=z.uuid().safeParse(q.request);
 const {user}=await getCustomerPortalSession();if(!user)redirect('/login?next='+encodeURIComponent('/order/backorders'+(account.success?'?account='+account.data:'')));
 if(!account.success)return <main className="min-h-screen bg-[#031221] p-6 text-slate-100"><h1>Choose your supplier account</h1><Link href="/order">Open supplier catalog</Link></main>;
 const workspace=await backorderRpc(account.data,null,'list',null,user.id).catch(()=>null);
 const document=request.success?await backorderRpc(account.data,request.data,'read',null,user.id).then(r=>r.document,()=>null):null;
 return <main className="min-h-screen bg-[#031221] px-4 py-8 text-slate-100"><div className="mx-auto max-w-2xl"><Link className="text-cyan-200 underline" href={`/order?account=${account.data}`}>← Supplier catalog</Link><h1 className="mt-6 text-3xl font-semibold">Backorders</h1>
  <ProductPurchaseNotice/>
  {q.request&&!document?<p role="alert" className="mt-5 text-amber-200">The original backorder could not be verified. Keep its link and check with your supplier before creating another order.</p>:<BackorderForm key={`${user.id}:${account.data}:${document?.request_id??'new'}`} actor={user.id} account={account.data} workspace={workspace} initialDocument={document}/>}
  {workspace?.orders.length?<section className="mt-10"><h2 className="text-xl font-semibold">Your backorders</h2><ul>{workspace.orders.map(o=><li key={o.request_id} className="border-b border-slate-600 py-4"><Link className="text-cyan-200 underline" href={`/order/backorders?account=${account.data}&request=${o.request_id}`}>{o.order_number}</Link><p className="mt-2">{backorderStatus(o.status)} · {(o.total_cents/100).toLocaleString('en-US',{style:'currency',currency:'USD'})}</p></li>)}</ul></section>:null}
 </div></main>;
}
