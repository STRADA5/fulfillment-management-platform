"use server";
import {createHash} from 'node:crypto';
import {revalidatePath} from 'next/cache';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {PricedProductInput,PricedProductReceipt,pricedPackValues,type PricedProductState} from '@/lib/fulfillment-inventory/priced-product-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
export async function registerPricedProduct(input:unknown):Promise<PricedProductState>{
 const parsed=PricedProductInput.safeParse(input);if(!parsed.success)return{status:'invalid'};const v=parsed.data;
 if(v.product.packs.some(n=>!Object.values(pricedPackValues(v.reviewed_sources,n)).some(x=>x!==null)))return{status:'invalid'};
 try{
  const {client,user}=await getFulfillmentAccessSession(),r=await client.rpc('register_priced_company_product',{p_tenant:v.tenant,p_book:v.book,p_version:v.version,p_request:v.request,p_data:v.product});
  if(r.error)return{status:r.error.code==='42501'?'denied':['40001','23505'].includes(r.error.code??'')?'changed':['22023','23514'].includes(r.error.code??'')?'invalid':'uncertain'};
  const saved=PricedProductReceipt.safeParse(r.data);if(!saved.success)return{status:'uncertain'};const p=saved.data,family='C-'+createHash('md5').update(v.tenant+':'+(v.product.retail_index??'-')+':'+(v.product.wholesale_index??'-')).digest('hex').slice(0,20).toUpperCase();
  if(p.tenant_id!==v.tenant||p.actor_user_id!==user.id||p.request_id!==v.request||p.book_id!==v.book||p.binding_version!==v.version||p.retail_index!==v.product.retail_index||p.wholesale_index!==v.product.wholesale_index||p.unit_label!==v.product.unit_label||p.product.family_code!==family||p.product.item_settings?.tenant_id!==v.tenant||p.product.item_settings?.category!==v.product.category||p.product.item_settings?.product_id!==p.product.product_id||!equalEvidence(p.source_snapshot,v.reviewed_sources)||p.product.variants.length!==v.product.packs.length||!v.product.packs.every(n=>{const prices=pricedPackValues(v.reviewed_sources,n);return p.product.variants.some(x=>x.units_per_pack===n&&x.price_cents===(prices.retail??prices.tier_2??prices.tier_3));}))return{status:'uncertain'};
  for(const path of ['/fulfillment/products','/fulfillment/products/register','/fulfillment/pos'])revalidatePath(path);return{status:'saved',receipt:p};
 }catch{return{status:'uncertain'};}
}
