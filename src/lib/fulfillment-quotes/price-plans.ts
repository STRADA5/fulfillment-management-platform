import type {z} from 'zod';
import type {ClientQuoteSetup,QuotePriceMode} from './contracts';
import type {PackSize} from '@/lib/fulfillment-inventory/packs';
export const quotePricePlanLabel=(mode:QuotePriceMode)=>mode==='top_tier'?'Top Tier':mode==='tier_2'?'Tier 2':'Retail';
export function quotePriceRows(setup:z.infer<typeof ClientQuoteSetup>,mode:QuotePriceMode){const rows=mode==='top_tier'?setup.top_tier?.rows??[]:mode==='retail'?setup.retail_rows:setup.wholesale_rows.map(row=>({...row,prices:row.tier_2}));return rows.map((row,index)=>({row,index})).filter(x=>x.row.catalog_status!=='removed');}
export function quoteApprovedPrice(setup:z.infer<typeof ClientQuoteSetup>,mode:QuotePriceMode,index:number,n:PackSize){const key=({1:'single',6:'six',10:'ten',12:'twelve',100:'hundred'} as const)[n],r=quotePriceRows(setup,mode).find(x=>x.index===index);return r?.row.prices[key]??null;}
