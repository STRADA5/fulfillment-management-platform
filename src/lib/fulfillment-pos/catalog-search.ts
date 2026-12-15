import type {ApprovedPosPrices,SellingPriceMode} from './approved-prices';
import {blendDisplayName} from '../fulfillment-inventory/blend-display';
import type {SharedPosCatalog} from './shared-sales';
import {quotePriceRows} from '../fulfillment-quotes/price-plans';
const compact=(value:string)=>value.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
/** Search presentation only; never creates a variant, stock allocation or price approval. */
export function catalogSearchMatch(query:string,values:readonly string[]){
 const terms=query.trim().split(/\s+/).map(compact).filter(Boolean),hay=values.map(compact).join('');
 return terms.every(term=>hay.includes(term));
}
/** Keep original book indices and approved presales, while excluding old
 * price references that do not identify a registered warehouse product. */
export function linkedSharedPriceRows(catalog:SharedPosCatalog,mode:'retail'|'tier_2'|'top_tier'){
 const linked=new Set(catalog.price_stock_links.filter(l=>l.mode===mode).map(l=>l.source_index));
 return quotePriceRows(catalog.setup,mode).filter(r=>linked.has(r.index)&&Object.values(r.row.prices).some(v=>typeof v==='number'&&v>0));
}
export function priceSheetSearch(book:ApprovedPosPrices|undefined,query:string,mode:SellingPriceMode,limit=20){
 if(!book?.configured||!query.trim()||!compact(query))return {total:0,rows:[]};
 const rows=(mode==='top_tier'?(book.top_tier?.rows??[]).map(row=>({...row,prices:row.prices})):mode==='retail'?book.retail_rows.map(row=>({...row,prices:row.prices})):book.wholesale_rows.map(row=>({...row,prices:row[mode]})))
 .filter(row=>row.catalog_status!=='removed'&&catalogSearchMatch(query,[blendDisplayName(row.name,row.source_code),row.specification,row.source_code,row.source_code+row.specification]));
 return {total:rows.length,rows:rows.slice(0,Math.max(0,Math.min(50,limit)))};
}
export function unpricedSharedStock(catalog:SharedPosCatalog,mode:'retail'|'tier_2'|'top_tier',query:string){
 if(query.trim().length<2)return[];
 const priced=new Set(catalog.price_stock_links.filter(link=>{
  if(link.mode!==mode)return false;
  const index=link.source_index,prices=mode==='retail'?catalog.setup.retail_rows[index]?.prices:mode==='tier_2'?catalog.setup.wholesale_rows[index]?.tier_2:catalog.setup.top_tier?.rows[index]?.prices;
  return Object.values(prices??{}).some(value=>typeof value==='number'&&value>0);
 }).map(link=>`${link.owner_id}:${link.product_id}`));
 const rows=new Map<string,{product_id:string;owner_id:string;name:string;specification:string;available_units:number}>();
 for(const row of catalog.stock.rows){const key=`${row.owner_id}:${row.product_id}`;
  if(priced.has(key)||!catalogSearchMatch(query,[row.product_name,row.specification,row.sku??'']))continue;
  const item=rows.get(key);if(item)item.available_units+=row.packages_available*row.units_per_pack;
  else rows.set(key,{product_id:row.product_id,owner_id:row.owner_id,name:row.product_name,specification:row.specification,available_units:row.packages_available*row.units_per_pack});
 }
 return[...rows.values()].slice(0,15);
}
