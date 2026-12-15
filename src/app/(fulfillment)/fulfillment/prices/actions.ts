'use server';
import {revalidatePath} from 'next/cache';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {CatalogEditInput,CatalogEditReceipt,type CatalogEditState} from '@/lib/fulfillment-pricing/catalog-editor';
import {CompanyEditInput,CompanyEditReceipt,type CompanyEditState} from '@/lib/fulfillment-pricing/company-editor';

export async function saveCompanyPriceRevision(input:unknown):Promise<CompanyEditState>{
 const parsed=CompanyEditInput.safeParse(input);if(!parsed.success)return{status:'invalid'};
 try{
  const {client,user}=await getFulfillmentAccessSession(),v=parsed.data;
  const result=await client.rpc('save_company_price_revision',{p_seller:v.seller,p_book:v.book,p_binding_version:v.bindingVersion,p_request:v.request,p_change:v.change});
  if(result.error)return{status:result.error.code==='40001'?'changed':result.error.code==='42501'?'denied':['22023','23514','23505'].includes(result.error.code??'')?'invalid':'uncertain'};
  const receipt=CompanyEditReceipt.safeParse(result.data);
  if(!receipt.success||receipt.data.seller_tenant_id!==v.seller||receipt.data.actor_user_id!==user.id||receipt.data.request_id!==v.request||receipt.data.previous_book_id!==v.book||receipt.data.cost_version!==v.change.cost_version+1||
   ![v.bindingVersion,v.bindingVersion+1].includes(receipt.data.binding_version)||JSON.stringify(receipt.data.change)!==JSON.stringify(CompanyEditInput.parse(input).change))return{status:'uncertain'};
  revalidatePath('/fulfillment/prices');revalidatePath('/fulfillment/pos');revalidatePath('/fulfillment/clients');
  return{status:'saved',receipt:receipt.data};
 }catch{return{status:'uncertain'};}
}

export async function saveCompanyCatalogRevision(input:unknown):Promise<CatalogEditState>{
 const parsed=CatalogEditInput.safeParse(input);if(!parsed.success)return{status:'invalid'};
 try{
  const {client,user}=await getFulfillmentAccessSession(),v=parsed.data;
  const result=await client.rpc('save_company_catalog_revision',{p_seller:v.seller,p_book:v.book,p_binding_version:v.bindingVersion,p_request:v.request,p_change:v.change});
  if(result.error)return{status:result.error.code==='40001'?'changed':result.error.code==='42501'?'denied':result.error.message==='catalog_registered_identity_locked'?'linked':['22023','23514','23505'].includes(result.error.code??'')?'invalid':'uncertain'};
  const receipt=CatalogEditReceipt.safeParse(result.data);
  if(!receipt.success||receipt.data.seller_tenant_id!==v.seller||receipt.data.actor_user_id!==user.id||receipt.data.request_id!==v.request||receipt.data.previous_book_id!==v.book||
   ![v.bindingVersion,v.bindingVersion+1].includes(receipt.data.binding_version)||JSON.stringify(receipt.data.change)!==JSON.stringify(v.change))return{status:'uncertain'};
  for(const path of ['/fulfillment/prices','/fulfillment/products','/fulfillment/pos','/fulfillment/purchasing'])revalidatePath(path);
  return{status:'saved',receipt:receipt.data};
 }catch{return{status:'uncertain'};}
}
