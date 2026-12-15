'use client';
import {useActionState,useState} from 'react';
import {saveClientPriceAssignment,type AssignmentResult} from './price-actions';
import {ClientSupplierPriceMode,clientSupplierPriceLabel as priceModeLabel} from '@/lib/fulfillment-access/client-pricing';
export function ClientPriceForm({provider,client,actor,request,mode,version,topTierAvailable=false,pricingUnavailable=false}:{provider:string;client:string;actor:string;request:string;mode:ClientSupplierPriceMode|null;version:number;topTierAvailable?:boolean;pricingUnavailable?:boolean}){
 const [result,submit,pending]=useActionState(saveClientPriceAssignment,{status:'idle'} as AssignmentResult);
 const [requestKey]=useState(request),[reviewedVersion]=useState(version);
 const [selection,setSelection]=useState<ClientSupplierPriceMode|''>(mode==='tier_3'?'':mode??'');
 const locked=pricingUnavailable||pending||result.status==='saved'||result.status==='unavailable'||result.status==='changed';
 return <form action={submit} className="mt-4 grid max-w-md gap-3"><input type="hidden" name="provider" value={provider}/><input type="hidden" name="client" value={client}/><input type="hidden" name="actor" value={actor}/><input type="hidden" name="request" value={requestKey}/><input type="hidden" name="version" value={reviewedVersion}/><input type="hidden" name="mode" value={selection}/>
  {pricingUnavailable?<p role="alert">Current supplier pricing plans could not be verified. Refresh before changing this assignment.</p>:null}
  <label className="grid gap-2 text-sm">Prices this client pays the supplier<select required value={selection} disabled={locked} onChange={e=>setSelection(e.target.value as ClientSupplierPriceMode)} className="min-h-11 rounded-lg border border-slate-600 bg-slate-950 px-3"><option value="" disabled>Choose pricing</option>{(['retail','tier_2',...(topTierAvailable?['top_tier' as const]:[])] as const).map(p=><option key={p} value={p}>{priceModeLabel(p)}</option>)}</select></label>
  {mode==='tier_3'?<p className="text-sm text-amber-200">The saved Tier 3 assignment is retired. Choose a current plan to replace it; it has not been changed automatically.</p>:null}
  <p className="text-xs text-slate-300">The client sees this price list only. Its own resale prices stay separate.</p>
  {result.status==='saved'?<p role="status" className="text-emerald-200">{priceModeLabel(result.mode)} saved. Refresh before another change.</p>:<button disabled={pricingUnavailable||pending||!selection||result.status==='changed'} className="min-h-11 w-fit rounded-lg bg-cyan-300 px-4 font-semibold text-slate-950 disabled:opacity-50">{pending?'Saving…':result.status==='unavailable'?'Check or finish this save':'Save supplier pricing'}</button>}
  {result.status==='unavailable'?<p role="alert">The save could not be confirmed. Keep this selection and check the same request.</p>:result.status==='changed'?<p role="alert">Pricing changed. Refresh before saving again.</p>:result.status==='denied'?<p role="alert">Active supplier management access is required.</p>:result.status==='invalid'?<p role="alert">Choose Retail, Tier 2 or Top Tier.</p>:null}
 </form>;
}
