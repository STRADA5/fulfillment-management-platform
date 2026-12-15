'use server';
import {revalidatePath} from 'next/cache';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {NewCompanyProductInput,NewCompanyProductReceipt,type NewCompanyProductState} from '@/lib/fulfillment-inventory/add-product-contracts';
import {packSku} from '@/lib/fulfillment-inventory/packs';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
export async function addCompanyProduct(input:unknown):Promise<NewCompanyProductState>{
 const parsed=NewCompanyProductInput.safeParse(input);if(!parsed.success)return{status:'invalid'};
 try{
  const {client,user}=await getFulfillmentAccessSession(),v=parsed.data;
  const r=await client.rpc('add_fulfillment_company_product',{p_tenant:v.tenant,p_book:v.expected_book,p_binding_version:v.expected_binding_version,p_request:v.request,p_data:v.product});
  if(r.error)return{status:r.error.code==='42501'?'denied':r.error.code==='40001'?'changed':['22023','23505','23514'].includes(r.error.code??'')?'invalid':'uncertain'};
  const p=NewCompanyProductReceipt.safeParse(r.data);if(!p.success)return{status:'uncertain'};const receipt=p.data;
  if(receipt.tenant_id!==v.tenant||receipt.actor_user_id!==user.id||receipt.request_id!==v.request||receipt.book_id===v.expected_book||receipt.binding_version!==v.expected_binding_version+1||receipt.product_name!==v.product.name||receipt.unit_cost_cents!==v.product.unit_cost_cents||receipt.unit_label!==v.product.unit_label||!equalEvidence(receipt.packs,v.product.packs)||
   (receipt.wholesale_index!==null)!==v.product.packs.some(p=>p.tier_2_cents!==null||p.tier_3_cents!==null)||
   receipt.product.family_code!==v.product.family_code||receipt.product.item_settings?.tenant_id!==v.tenant||receipt.product.item_settings?.product_id!==receipt.product.product_id||receipt.product.item_settings?.category!==v.product.category||receipt.product.variants.length!==v.product.packs.length||
   !v.product.packs.every(pack=>receipt.product.variants.some(item=>item.units_per_pack===pack.units_per_pack&&item.sku===packSku(v.product.family_code,pack.units_per_pack)&&item.price_cents===(pack.retail_cents??pack.tier_2_cents??pack.tier_3_cents))))return{status:'uncertain'};
  for(const path of ['/fulfillment/products','/fulfillment/products/new','/fulfillment/prices','/fulfillment/pos'])revalidatePath(path);
  return{status:'saved',receipt};
 }catch{return{status:'uncertain'};}
}
