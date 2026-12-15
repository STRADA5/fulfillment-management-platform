"use server";
import {z} from "zod";
import {getFulfillmentAccessSession} from "@/lib/fulfillment-access/data";
import {TaxEngine,TaxProfile,TaxRegion,parseTaxPercent} from "@/lib/fulfillment-tax/contracts";
export type TaxProfileState={saved?:z.infer<typeof TaxProfile>;error?:string;uncertain?:boolean};
export async function saveTaxProfile(_previous:TaxProfileState,form:FormData):Promise<TaxProfileState>{
 const keys=["tenant","request","version","engine","enabled","rate","regions","shippingTaxable","stripeProvider"];
 if(keys.some(k=>form.getAll(k).length!==1)||[...form.keys()].some(k=>!keys.includes(k)&&!k.startsWith("$ACTION_")))return {error:"Review this business's tax settings."};
 const raw=Object.fromEntries(keys.map(k=>[k,form.get(k)]));
 const p=z.strictObject({tenant:z.uuid(),request:z.uuid(),version:z.string().regex(/^(0|[1-9][0-9]{0,9})$/).transform(Number).pipe(z.number().int().max(2147483645)),engine:TaxEngine,
  enabled:z.enum(["yes","no"]),rate:z.string(),regions:z.string().max(160),shippingTaxable:z.enum(["yes","no"]),stripeProvider:z.union([z.uuid(),z.literal("")])}).safeParse(raw);
 if(!p.success)return {error:"Choose the tax method, rate, collection states and shipping treatment."};
 const v=p.data,rate=parseTaxPercent(v.rate),regions=v.regions.trim()?v.regions.split(",").map(r=>r.trim().toUpperCase()):[];
 if(rate===null||regions.some(r=>!TaxRegion.safeParse(r).success)||new Set(regions).size!==regions.length)return {error:"Enter a percentage such as 7.5 and state codes such as FL, GA."};
 const input={engine:v.engine,enabled:v.enabled==="yes",manual_rate_millionths:rate,manual_regions:regions,shipping_taxable:v.shippingTaxable==="yes",stripe_provider_id:v.stripeProvider||null};
 const {client}=await getFulfillmentAccessSession();let response;
 try{response=await client.rpc("save_fulfillment_tax_profile",{p_tenant:v.tenant,p_input:input,p_expected_version:v.version,p_request:v.request});}catch{return {error:"The save is unconfirmed. Retry these same settings.",uncertain:true};}
 if(response.error){
  if(response.error.code==="42501")return {error:"Business tax-management access or a company-owned Stripe connection is required."};
  if(response.error.code==="40001"||response.error.code==="23505")return {error:"These settings changed. Reload before preparing another update."};
  if(response.error.code==="23514")return {error:"Complete the rate and states for manual tax, or connect this company's Stripe account before enabling automatic tax."};
  if(response.error.code==="22023")return {error:"Review the rate, states and tax method."};
  return {error:"The save is unconfirmed. Retry these same settings.",uncertain:true};
 }
 const saved=TaxProfile.safeParse(response.data);
 if(!saved.success||saved.data.tenant_id!==v.tenant||saved.data.version!==v.version+1||saved.data.engine!==input.engine||saved.data.enabled!==input.enabled||
  saved.data.manual_rate_millionths!==rate||JSON.stringify(saved.data.manual_regions)!==JSON.stringify(regions)||saved.data.shipping_taxable!==input.shipping_taxable||saved.data.stripe_provider_id!==input.stripe_provider_id)return {error:"The saved tax settings could not be verified. Retry the same update.",uncertain:true};
 return {saved:saved.data};
}
