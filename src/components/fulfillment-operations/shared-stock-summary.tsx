import Link from 'next/link';
import {readSharedStockView} from '@/lib/fulfillment-inventory/shared-stock-view-data';
export async function SharedStockSummary({tenant}:{tenant:string}){
 const stock=await readSharedStockView(tenant,'all','',1);
 const complete=stock&&stock.rows.length===stock.total;
 const available=complete?stock.rows.reduce((n,r)=>n+r.packages_available*r.units_per_pack,0):null;
 const products=complete?new Set(stock.rows.map(r=>r.product_id)).size:null;
 return <section className="min-w-0 rounded-xl border border-slate-700 bg-slate-900 p-5 text-slate-100"><h2 className="text-xl font-semibold">Available warehouse inventory</h2>
  {!stock?<p role="alert" className="mt-3">Current shared availability could not be verified.</p>:<p className="mt-3">{available===null?`${stock.total} stock lots. Open Stock to see all availability.`:`${available.toLocaleString('en-US')} individual items available across ${products} products.`} Held and expired stock is excluded.</p>}
  <Link href={`/fulfillment/${tenant}/inventory`} className="mt-3 inline-flex min-h-11 items-center text-cyan-200 underline">Open shared Stock</Link>
 </section>;
}
