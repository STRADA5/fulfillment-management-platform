import Link from 'next/link';
import {redirect} from 'next/navigation';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {createSupabaseServerClient} from '@/lib/supabase/server';
import {sharedStockRpc,type SharedStockDocument,type SharedStockOffer} from '@/lib/customer-portal/shared-stock-checkout';
import {AssemblyCheckout} from './checkout';
import {sharedStockPaymentAvailability} from '@/lib/customer-portal/shared-stock-payment';

export const dynamic='force-dynamic';
export default async function AssemblyPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const query=await searchParams,account=z.uuid().safeParse(query.account),request=z.uuid().safeParse(query.request);
 const client=await createSupabaseServerClient(),{data,error}=await client.auth.getUser();
 const url=account.success?`/order/assembly?account=${account.data}${request.success?`&request=${request.data}`:''}`:'/order';
 if(error||!data.user)redirect(`/login?next=${encodeURIComponent(url)}`);
 if(account.success&&query.request===undefined)redirect(`${url}&request=${randomUUID()}`);
 let offers:SharedStockOffer[]|undefined,document:SharedStockDocument|undefined;
 if(account.success&&request.success){
  try{
   const original=await sharedStockRpc(account.data,request.data,'read',null,data.user.id);
   if(original.document)document=original.document;
   else if(original.document===null)offers=(await sharedStockRpc(account.data,null,'list',null,data.user.id)).offers;
  }catch{/* No alternate account or request on failure. */}
 }
 return <main className="min-h-screen bg-[#031221] px-5 py-8 text-slate-100"><div className="mx-auto max-w-3xl">
  <Link href={account.success?`/order?account=${account.data}`:'/order'} className="text-cyan-200 underline">Customer ordering</Link>
  <h1 className="my-5 text-3xl font-semibold">Kits assembled to order</h1>
 {account.success&&request.success?<AssemblyCheckout key={`${account.data}:${request.data}:${data.user.id}`} account={account.data} request={request.data} actor={data.user.id} offers={offers} original={document} payment={sharedStockPaymentAvailability(account.data)}/>:
   <p role="alert">A valid account and original request reference are required.</p>}
 </div></main>;
}
