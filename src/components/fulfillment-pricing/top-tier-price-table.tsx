import {ApprovedPriceTable} from './approved-price-table';
import type {TopTierSheet} from '@/lib/fulfillment-pricing/top-tier-sheet';
import type {z} from 'zod';
export function TopTierPriceTable({sheet}:{sheet:z.infer<typeof TopTierSheet>}){
 const book={configured:true as const,seller_tenant_id:sheet.seller_tenant_id,book_id:sheet.seller_tenant_id,book_version:sheet.version,currency:'USD' as const,can_view_costs:false,retail_rows:sheet.rows,wholesale_rows:[],cost_references:[],reference_cost_is_sellable:false as const,variants:[]};
 return <div><p className="mb-4 text-sm text-slate-300">Strada Vitality’s separate Top Tier selling price sheet. Prices shown are per single or complete kit. Products without an approved Top Tier quote remain unquoted.</p><ApprovedPriceTable book={book} mode="retail"/><p className="mt-4 text-sm text-amber-200">Checkout requires a registered package and available stock. Existing invoices keep their original prices.</p></div>;
}
