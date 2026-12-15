import {redirect} from 'next/navigation';
import {createSupabaseServerClient} from '@/lib/supabase/server';
import {recoverMixedKitOrder} from '@/lib/customer-portal/mixed-kit-orders';
import {checkedMixedKitRequest,mixedKitRequestUrl,parseMixedKitRequestQuery,type MixedKitRequestRead} from '@/lib/customer-portal/mixed-kit-request-contracts';
import {MixedKitOrderRequest} from '@/components/customer-portal/mixed-kit-request';
export const dynamic='force-dynamic';
export default async function MixedKitRequestPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const query=parseMixedKitRequestQuery(await searchParams),client=await createSupabaseServerClient(),{data,error}=await client.auth.getUser();
 const path=query?mixedKitRequestUrl({account_id:query.account,request_id:query.request}):'/order';
 if(error||!data.user)redirect(`/login?next=${encodeURIComponent(path)}`);
 const scope=query?{account_id:query.account,request_id:query.request,actor_user_id:data.user.id}:null;
 let document:MixedKitRequestRead|null=null,unavailable=false;
 if(scope)try{const result=await recoverMixedKitOrder(scope);document=result.status==='verified'?checkedMixedKitRequest(result.document,scope):null;unavailable=!document;}catch{unavailable=true;}
 return <main className="min-h-screen bg-[#031221] px-4 py-8 text-slate-100 sm:px-6"><div className="mx-auto max-w-3xl">
  <header><p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">Strada customer ordering</p><h1 className="mt-2 text-3xl font-semibold">Original mixed-kit request</h1></header>
  <p className="mt-4 text-sm text-slate-300">Read or confirm only your own registered original request. Opening this page never submits, reserves, collects payment or creates a replacement key.</p>
  {scope?<MixedKitOrderRequest key={JSON.stringify(scope)} scope={scope} document={document} unavailable={unavailable}/>:<p role="alert" className="mt-6 rounded-xl border border-amber-500 p-5 text-amber-100">Invalid or duplicate fields. Both original account and request IDs are required; no alternate history was selected.</p>}
 </div></main>;
}
