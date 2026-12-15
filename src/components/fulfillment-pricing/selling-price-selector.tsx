"use client";

import {useId,useState,type ReactNode} from 'react';
import {WorkspaceSelect,WorkspaceText} from '@/components/localization/workspace-language';
import {priceModeLabel} from '@/lib/fulfillment-pos/approved-prices';

// Tables are rendered by the server after company access and cost-visibility checks.
// Choosing a view never changes saved prices or the pricing on an existing sale.
export function SellingPriceSelector({retail,tier2,topTier}:{retail:ReactNode;tier2:ReactNode;tier3:ReactNode;topTier?:ReactNode}){
 const [mode,setMode]=useState<'retail'|'tier_2'|'top_tier'>('retail');
 const id=useId();
 const choices: Array<'retail'|'tier_2'|'top_tier'>=['retail','tier_2',...(topTier?['top_tier' as const]:[])];
 const label=(value:'retail'|'tier_2'|'top_tier')=>value==='top_tier'?'Top Tier':priceModeLabel(value);
 return <section className="mt-6 rounded-xl border border-slate-600 bg-slate-900 p-4">
  <label htmlFor={id} className="grid max-w-sm gap-2 text-sm font-medium">
   <WorkspaceText text="Selling price tier"/>
   <WorkspaceSelect id={id} value={mode} aria-controls={`${id}-prices`} onChange={event=>{
    const value=event.target.value;
    if(value==='retail'||value==='tier_2'||(value==='top_tier'&&topTier))setMode(value);
   }} className="min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 text-slate-100">
    {choices.map(value=><option key={value} value={value}><WorkspaceText text={label(value)}/></option>)}
   </WorkspaceSelect>
  </label>
  <div id={`${id}-prices`} role="region" aria-labelledby={`${id}-heading`} className="mt-4 min-w-0">
   <h2 id={`${id}-heading`} className="mb-3 text-xl font-semibold"><WorkspaceText text={label(mode)}/></h2>
   {mode==='retail'?retail:mode==='tier_2'?tier2:topTier}
  </div>
 </section>;
}
