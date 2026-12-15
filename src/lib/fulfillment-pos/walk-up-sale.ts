import {catalogSearchMatch} from './catalog-search';
import type {PosSellerWorkspace} from './contracts';

export type SalePriceMode='retail'|'wholesale';
export type SaleCatalogItem=PosSellerWorkspace['catalog'][number];
export type ApprovedRetailPrice={variant_id:string;price_cents:number;version:number;approved:boolean};
export type SalePrice={each:number;bundle:number|null;bundleQuantity:number|null};

/** Preview only: the server still rechecks catalog, authority, stock and tax.
 * A missing retail price never becomes zero or a wholesale/base-price fallback. */
export function salePreviewPrice(item:SaleCatalogItem,mode:SalePriceMode,workspace:PosSellerWorkspace,organizationId:string,retailPrices:ApprovedRetailPrice[]=[]):SalePrice|null{
 if(mode==='retail'){
  const matches=retailPrices.filter(p=>p.variant_id===item.variant_id);
  if(matches.length!==1)return null;
  const p=matches[0];
  return p.approved&&Number.isSafeInteger(p.version)&&p.version>0&&Number.isSafeInteger(p.price_cents)&&p.price_cents>0&&p.price_cents<=2000000000?{each:p.price_cents,bundle:null,bundleQuantity:null}:null;
 }
 if(!workspace.requires_organization_pricing)return item.price_cents>0?{each:item.price_cents,bundle:null,bundleQuantity:null}:null;
 const buyer=workspace.organizations.find(o=>o.id===organizationId);
 const each=buyer?.pricing_tier==='tier_2'?item.tier_2_individual_cents:buyer?.pricing_tier==='tier_3'?item.tier_3_individual_cents:null;
 const bundle=buyer?.pricing_tier==='tier_2'?item.tier_2_kit_cents:buyer?.pricing_tier==='tier_3'?item.tier_3_kit_cents:null;
 return each&&bundle&&item.kit_quantity?{each,bundle,bundleQuantity:item.kit_quantity}:null;
}

export function saleLinePreview(price:SalePrice|null,quantity:number):number|null{
 if(!price||!Number.isSafeInteger(quantity)||quantity<1||quantity>1000000)return null;
 const amount=price.bundle!==null&&price.bundleQuantity!==null
  ?Math.floor(quantity/price.bundleQuantity)*price.bundle+(quantity%price.bundleQuantity)*price.each
  :quantity*price.each;
 return Number.isSafeInteger(amount)&&amount<=2000000000?amount:null;
}

export function saleDraftQuantity(value:number){return Number.isFinite(value)?Math.max(0,Math.min(1000000,Math.floor(value))):0;}

export function groupSaleCatalog(catalog:SaleCatalogItem[],search:string,category:string){
 const term=search.trim(),groups=new Map<string,{productId:string;name:string;items:SaleCatalogItem[]}>();
 for(const item of catalog){
  if(category!=='all'&&(item.category_name??'Other')!==category)continue;
  if(term&&!catalogSearchMatch(term,[item.product_name,item.variant_name,item.sku??'',item.category_name??'']))continue;
  const group=groups.get(item.product_id)??{productId:item.product_id,name:item.product_name,items:[]};
  group.items.push(item);groups.set(item.product_id,group);
 }
 return [...groups.values()];
}

export function allocateSaleDraft(item:SaleCatalogItem,locationId:string|undefined,quantity:number){
 if(!locationId||saleDraftQuantity(quantity)!==quantity||quantity<1)return [];
 const stock=item.batches.filter(b=>b.location_id===locationId);
 if(new Set(stock.map(b=>b.batch_id)).size!==stock.length)return [];
 let remaining=quantity;const lines:Array<{variant_id:string;batch_id:string;quantity:number}>=[];
 for(const batch of stock){
  const allocated=Math.min(remaining,batch.quantity_on_hand);
  if(allocated>0)lines.push({variant_id:item.variant_id,batch_id:batch.batch_id,quantity:allocated});
  remaining-=allocated;if(remaining===0)return lines;
 }
 // An incomplete allocation is never submitted as though it fills the order.
 return [];
}
