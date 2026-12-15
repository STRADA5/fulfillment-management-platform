'use client';
import {useState,useTransition} from 'react';
import {useFormStatus} from 'react-dom';
import {verifySavedLiveStripe,type LiveStripeReadiness} from './actions';
export function SquareConnectSubmit(){const{pending}=useFormStatus();return <button disabled={pending} className="min-h-12 rounded bg-cyan-300 px-4 font-bold text-slate-950 disabled:opacity-40">{pending?'Opening Square…':'Connect Square'}</button>;}
export function LiveStripeCheck({owner}:{owner:string}){
 const [result,setResult]=useState<LiveStripeReadiness|null>(null),[pending,start]=useTransition();
 return <section className="mt-6 grid gap-4 rounded-xl border border-slate-600 bg-slate-900 p-5"><h2 className="text-xl font-semibold">Live Stripe connection</h2><p className="text-sm text-slate-300">Check the saved server credential against the company’s Stripe account. This check creates no payment and enables no buyer account.</p>
  <button disabled={pending} className="min-h-12 rounded bg-cyan-300 px-4 font-bold text-slate-950 disabled:opacity-40" onClick={()=>start(async()=>{try{setResult(await verifySavedLiveStripe(owner));}catch{setResult({configured:false,accountVerified:false,chargesEnabled:false,registered:false,error:'The connection check could not finish. Try again after signing in.'});}})}>{pending?'Verifying connection…':'Verify saved Stripe connection'}</button>
  {result?<div role="status" className="grid gap-2"><p>Merchant identity: {result.accountVerified?'verified':'not verified'}</p><p>Stripe can accept charges: {result.chargesEnabled?'yes':'not confirmed'}</p><p>Live provider registered: {result.registered?'yes':'not yet'}</p>{result.accountId?<p className="break-all text-sm">Merchant account: {result.accountId}</p>:null}{result.error?<p className="text-amber-200">{result.error}</p>:null}{result.accountVerified&&!result.registered?<p className="text-amber-200">The saved credential is verified. This company’s live provider registration and approved buyer enrollment are still required before checkout.</p>:null}</div>:null}
 </section>;
}
