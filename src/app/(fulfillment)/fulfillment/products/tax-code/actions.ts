"use server";
import {z} from "zod";
import {getFulfillmentAccessSession} from "@/lib/fulfillment-access/data";
import {TaxCode} from "@/lib/fulfillment-tax/contracts";
import {ProductTaxCode,verifyStripeProductTaxCode} from "@/lib/fulfillment-tax/product-codes";
export type ProductTaxCodeState={saved?:z.infer<typeof ProductTaxCode>;error?:string;uncertain?:boolean};
export async function saveProductTaxCode(_state:ProductTaxCodeState,form:FormData):Promise<ProductTaxCodeState>{
 const keys=["tenant","product","provider","version","code","request"];
 if(keys.some(k=>form.getAll(k).length!==1)||[...form.keys()].some(k=>!keys.includes(k)&&!k.startsWith("$ACTION_")))return {error:"Review this product's tax category."};
 const parsed=z.strictObject({tenant:z.uuid(),product:z.uuid(),provider:z.uuid(),version:z.coerce.number().int().nonnegative().max(2147483645),code:TaxCode,request:z.uuid()}).safeParse(Object.fromEntries(keys.map(k=>[k,form.get(k)])));
 if(!parsed.success)return {error:"Choose a product tax category."};const v=parsed.data;
 const {client}=await getFulfillmentAccessSession();
 // Catalog authority is checked before making any provider request.
 const read=await client.rpc("read_fulfillment_product_tax_code",{p_tenant:v.tenant,p_product:v.product}),current=ProductTaxCode.safeParse(read.data);
 if(read.error||!current.success||current.data.tenant_id!==v.tenant||current.data.product_id!==v.product)return {error:"Active product-management access is required."};
 let code;try{code=await verifyStripeProductTaxCode(v.tenant,v.provider,v.code);}catch{return {error:"Connect this company's Stripe account to verify its product tax categories."};}
 let response;try{response=await client.rpc("save_fulfillment_product_tax_code",{p_tenant:v.tenant,p_product:v.product,p_code:code.id,p_label:code.name,p_expected_version:v.version,p_request:v.request});}catch{return {error:"The save is unconfirmed. Retry this same category.",uncertain:true};}
 if(response.error){if(["40001","23505"].includes(response.error.code??""))return {error:"The product changed. Reload before another update."};if(response.error.code==="42501")return {error:"Active product-management access is required."};return {error:"The save is unconfirmed. Retry this same category.",uncertain:true};}
 const saved=ProductTaxCode.safeParse(response.data);if(!saved.success||saved.data.tenant_id!==v.tenant||saved.data.product_id!==v.product||saved.data.version!==v.version+1||saved.data.tax_code!==v.code||saved.data.label!==code.name||saved.data.request_id!==v.request)return {error:"The saved category could not be verified. Retry this update.",uncertain:true};
 return {saved:saved.data};
}
