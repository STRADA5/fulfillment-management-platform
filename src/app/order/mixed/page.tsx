import {redirect} from 'next/navigation';
import {createSupabaseServerClient} from '@/lib/supabase/server';
import {readMixedKitCartDiscovery} from '@/lib/customer-portal/mixed-kit-cart';
import {recoverMixedKitOrder} from '@/lib/customer-portal/mixed-kit-orders';
import {checkedMixedKitRequest,type MixedKitRequestRead} from '@/lib/customer-portal/mixed-kit-request-contracts';
import {checkedMixedKitCartPage,mixedKitCartUrl,parseMixedKitCartQuery} from '@/lib/customer-portal/mixed-kit-cart-screen-contracts';
import {MixedKitCart} from '@/components/customer-portal/mixed-kit-cart';
import {MixedKitOrderRequest} from '@/components/customer-portal/mixed-kit-request';
export const dynamic='force-dynamic';
export default async function MixedKitCartPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const q=parseMixedKitCartQuery(await searchParams),client=await createSupabaseServerClient(),{data,error}=await client.auth.getUser();
 if(error||!data.user)redirect(`/login?next=${encodeURIComponent(q?mixedKitCartUrl(q):'/order')}`);
 const scope=q?{account_id:q.account,actor_user_id:data.user.id.toLowerCase()}:null;
 let page=null,document:MixedKitRequestRead|null=null,unavailable=false;
 if(q&&scope)try{
  if('request' in q){const s={...scope,request_id:q.request},result=await recoverMixedKitOrder(s);document=result.status==='verified'?checkedMixedKitRequest(result.document,s):null;unavailable=!document;}
  else{page=checkedMixedKitCartPage(await readMixedKitCartDiscovery({account_id:scope.account_id}),scope);unavailable=!page;}
 }catch{unavailable=true;}
 return <main className="min-h-screen bg-[#031221] px-4 py-8 text-slate-100 sm:px-6"><div className="mx-auto max-w-5xl">
  <header><p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">SolSeal OS · Supplier purchasing</p><h1 className="mt-2 text-3xl font-semibold">Mixed-kit cart</h1></header>
  <p className="mt-4 text-sm text-slate-300">Review approved packages for one account. Saving a review is separate from confirming an order, reserving stock and payment. Opening or reloading this page never writes or creates a request key.</p>
  {!q||!scope?<p role="alert" className="mt-6 rounded-xl border border-amber-500 p-5 text-amber-100">Invalid or duplicate fields. Choose an exact account and explicit start, or its original request; no checkout path was selected.</p>:
   'request' in q?<MixedKitOrderRequest key={JSON.stringify({...scope,request_id:q.request})} scope={{...scope,request_id:q.request}} document={document} unavailable={unavailable}/>:
   <MixedKitCart key={JSON.stringify(scope)} scope={scope} discovery={page} unavailable={unavailable}/>}
 </div></main>;
}
