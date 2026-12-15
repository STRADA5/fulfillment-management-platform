'use client';
import {useState,useRef} from 'react';
import {useRouter} from 'next/navigation';
import {acceptQuoteOffer} from '@/app/quote/[token]/actions';
import type {QuoteAcceptanceResult} from '@/lib/fulfillment-quotes/acceptance-contracts';
export function AcceptQuoteOffer({token}:{token:string}){const router=useRouter();const [result,setResult]=useState<QuoteAcceptanceResult|null>(null),[pending,setPending]=useState(false),[checked,setChecked]=useState(false),busy=useRef(false);
 async function accept(){if(busy.current||!checked)return;busy.current=true;setPending(true);try{const accepted=await acceptQuoteOffer(token);setResult(accepted);if(accepted.state==='accepted')router.refresh();}catch{setResult({state:'uncertain'});}finally{busy.current=false;setPending(false);}}
 if(result?.state==='accepted')return <p role="status" className="rounded-lg border border-emerald-600 p-4 text-emerald-200">Quote accepted. Refreshing your invoice details. No payment has been taken.</p>;
 return <div className="grid gap-4"><p>Accepting confirms this quote only. Stock is not reserved and payment is not collected here.</p><label className="flex min-h-11 items-start gap-3"><input type="checkbox" className="mt-1" checked={checked} onChange={e=>setChecked(e.target.checked)}/>I have reviewed this quote and want to accept it.</label><button className="min-h-11 justify-self-start rounded-lg bg-cyan-300 px-5 py-3 font-semibold text-slate-950 disabled:opacity-50" disabled={!checked||pending||result?.state==='unavailable'} onClick={()=>void accept()}>{pending?'Confirming acceptance…':'Accept quote'}</button>{result?<p role="alert">{result.state==='unavailable'?'This quote is no longer available. Ask your supplier for the current quote.':'Acceptance could not be confirmed. Retry this same button or refresh to check; your acceptance will only be recorded once.'}</p>:null}</div>;
}
