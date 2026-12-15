'use client';
import {useState} from 'react';
import type {z} from 'zod';
import {catalogSearchMatch} from '@/lib/fulfillment-pos/catalog-search';
import type {FulfillmentStockWorkspaceSchema} from '@/lib/fulfillment-inventory/contracts';
import {toDisplayLabel} from '@/lib/utils';
type Balance=z.infer<typeof FulfillmentStockWorkspaceSchema>['balances'][number];
export function StockQuantityTable({balances}:{balances:Balance[]}){
 const [search,setSearch]=useState('');
 const rows=[...balances].filter(r=>catalogSearchMatch(search,[r.product_name??'',r.sku??'',r.stock_owner_name??'',r.location_name,r.lot_number])).sort((a,b)=>(a.product_name??'').localeCompare(b.product_name??'')||a.location_name.localeCompare(b.location_name)||a.lot_number.localeCompare(b.lot_number));
 const missingLabels=rows.some(row=>!row.product_name||!row.stock_owner_name||row.units_per_pack===undefined||!row.batch_status);
 return <section aria-label="Current stock quantities" className="mt-7 min-w-0 rounded-xl border border-slate-700 bg-slate-900 p-4 text-slate-100">
  <h2 className="text-xl font-semibold">Current stock quantities</h2>
  <p className="mt-2 text-sm text-slate-300">Each row shows packages physically recorded at one location. Items per package converts those packages into individual vials or ampules. Stock ownership stays with the business shown.</p>
  <p className="mt-2 text-sm text-slate-300">On-hand stock can include reserved or held goods. Customer catalog availability is checked separately; this table does not release, reserve or transfer stock.</p>
  <label className="mt-4 grid gap-2 text-sm">Search warehouse quantities<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Product, SKU, owner, location or lot" className="min-h-11 min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-3"/></label>
  {missingLabels?<p role="alert" className="mt-3 text-amber-200">Some stock labels could not be loaded. Missing package sizes are not treated as single items.</p>:null}
  <div className="mt-4 max-h-[70vh] max-w-full overflow-auto"><table className="w-full min-w-[1050px] text-left text-sm"><thead className="sticky top-0 bg-slate-950"><tr>{['Product / SKU','Stock owner','Location','Items per package','On hand: packages','On hand: items','Lot status','Lot / expiration'].map(label=><th key={label} scope="col" className="p-3">{label}</th>)}</tr></thead>
   <tbody>{rows.map(row=><tr key={row.id} className="border-t border-slate-700">
    <td className="p-3"><span className="font-semibold">{row.product_name??'Product label unavailable'}</span><span className="mt-1 block break-all text-xs text-slate-300">{row.sku??'SKU not registered'}</span></td>
    <td className="p-3">{row.stock_owner_name??'Owner label unavailable'}</td><td className="p-3">{row.location_name}</td>
    <td className="p-3">{row.units_per_pack??'Not registered'}</td><td className="p-3">{row.quantity_on_hand.toLocaleString('en-US')}</td>
    <td className="p-3">{row.units_per_pack?(row.quantity_on_hand*row.units_per_pack).toLocaleString('en-US'):'—'}</td>
    <td className="p-3">{row.batch_status?toDisplayLabel(row.batch_status):'Status unavailable'}</td>
    <td className="p-3"><span className="block break-all">{row.lot_number}</span><span className="mt-1 block text-xs text-slate-300">{row.expires_at===undefined?'Expiration unavailable':row.expires_at?row.expires_at.slice(0,10):'No expiration recorded'}</span></td>
   </tr>)}</tbody></table></div>
  {!rows.length?<p className="mt-4 text-slate-300">{search?'No stock matches this search.':'No stock balances in this authorized view.'}</p>:null}
 </section>;
}
