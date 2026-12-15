import Link from 'next/link';
import type {ApprovedPosPrices,SellingPriceMode} from '@/lib/fulfillment-pos/approved-prices';
import {priceSheetSearch} from '@/lib/fulfillment-pos/catalog-search';
import {blendDisplayName} from '@/lib/fulfillment-inventory/blend-display';
export function PriceSheetSearchResults({book,query,mode,tenant}:{book:ApprovedPosPrices|undefined;query:string;mode:SellingPriceMode;tenant:string}){
 const result=priceSheetSearch(book,query,mode);if(!result.total)return null;
 const money=(v:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v/100);
 return <section aria-label="Price sheet matches requiring inventory setup" className="mt-5 rounded-lg border border-amber-700 bg-slate-950 p-4">
 <h4 className="font-semibold text-amber-200">Found in selling prices · inventory setup needed</h4>
 <p className="mt-2 text-sm text-slate-300">These price references cannot be added to this sale yet. Each package needs its inventory and price connection reviewed, with eligible stock at your selling location.</p>
 <ul className="mt-4 grid gap-3">{result.rows.map((row,n)=><li key={`${row.source_code}:${row.specification}:${n}`} className="rounded border border-slate-700 p-3 text-sm"><p className="break-words font-semibold">{blendDisplayName(row.name,row.source_code)} · {row.specification}</p><p className="mt-1 text-xs text-slate-400">{row.source_code}</p><dl className="mt-2 flex flex-wrap gap-4">{(['single','six','ten','twelve',...(row.prices.hundred!==undefined?['hundred']:[])] as ('single'|'six'|'ten'|'twelve'|'hundred')[]).map(pack=><div key={pack}><dt>{pack==='hundred'?'Box of 100':pack==='single'?'Single':`Kit of ${pack==='six'?6:pack==='ten'?10:12}`}</dt><dd>{row.prices[pack]==null?'Not quoted':money(row.prices[pack]!)}</dd></div>)}</dl></li>)}</ul>
 {result.total>result.rows.length?<p className="mt-3 text-sm">Showing {result.rows.length} of {result.total} matches. Add a strength or product code to narrow the search.</p>:null}
 <Link className="mt-3 inline-flex min-h-11 items-center text-cyan-200 underline" href={`/fulfillment/products?client=${tenant}`}>Open product setup</Link>
 </section>;
}
