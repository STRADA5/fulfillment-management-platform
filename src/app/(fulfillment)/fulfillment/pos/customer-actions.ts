"use server";
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {SaleCustomerDetailsSchema,SaleCustomerSaveSchema,SaleCustomerSearchSchema,validCustomerContact} from '@/lib/fulfillment-customers/contracts';

function scalar(data:FormData,name:string){const all=data.getAll(name);return all.length===1&&typeof all[0]==='string'?all[0]:undefined;}
export async function searchSaleCustomersAction(data:FormData){
 const parsed=z.object({tenant:z.uuid(),query:z.string().trim().min(2).max(100)}).safeParse({tenant:scalar(data,'tenant'),query:scalar(data,'query')});
 if(!parsed.success)return {state:'invalid' as const};
 const {client}=await getFulfillmentAccessSession();
 try{const {data:result,error}=await client.rpc('search_fulfillment_sale_customers',{p_tenant:parsed.data.tenant,p_query:parsed.data.query,p_after:null});
  const checked=SaleCustomerSearchSchema.safeParse(result);if(error||!checked.success||checked.data.tenant_id!==parsed.data.tenant)return {state:'unavailable' as const};
  return {state:'ready' as const,customers:checked.data.customers};
 }catch{return {state:'unavailable' as const};}
}
export async function saveSaleCustomerAction(data:FormData){
 let details:unknown;try{details=JSON.parse(scalar(data,'details')??'null');}catch{return {state:'invalid' as const};}
 const parsed=z.object({tenant:z.uuid(),request:z.uuid(),details:SaleCustomerDetailsSchema}).safeParse({tenant:scalar(data,'tenant'),request:scalar(data,'request'),details});
 if(!parsed.success||!validCustomerContact(parsed.data.details.phone??'',parsed.data.details.email??''))return {state:'invalid' as const};
 const {client}=await getFulfillmentAccessSession();
 try{const {data:result,error}=await client.rpc('save_fulfillment_sale_customer',{p_tenant:parsed.data.tenant,p_details:parsed.data.details,p_request:parsed.data.request});
  if(error?.message==='customer_identity_conflict')return {state:'conflict' as const};
  if(error?.code==='22023')return {state:'invalid' as const};
  if(error?.code==='42501')return {state:'blocked' as const};
  const checked=SaleCustomerSaveSchema.safeParse(result);
  if(error||!checked.success||checked.data.tenant_id!==parsed.data.tenant||checked.data.request_id!==parsed.data.request||JSON.stringify(checked.data.entered_details)!==JSON.stringify(parsed.data.details))return {state:'uncertain' as const};
  return {state:'saved' as const,customer:checked.data.customer,requestId:checked.data.request_id};
 }catch{return {state:'uncertain' as const};}
}
