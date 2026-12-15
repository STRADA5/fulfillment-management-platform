import "server-only";
import {z} from "zod";
import {getFulfillmentAccessSession} from "@/lib/fulfillment-access/data";
import {TaxProfile,TaxRegion} from "./contracts";
export const TaxSetup=z.strictObject({tenant_id:z.uuid(),actor_id:z.uuid(),profile:TaxProfile,providers:z.array(z.strictObject({
 id:z.uuid(),name:z.string().min(1),environment:z.enum(["live","test"]),status:z.string(),onboarding_status:z.string(),health_status:z.string(),
})).max(200)}).refine(v=>v.tenant_id===v.profile.tenant_id&&new Set(v.providers.map(p=>p.id)).size===v.providers.length);
export async function readTaxSetup(tenant:string){
 z.uuid().parse(tenant);const {client,user}=await getFulfillmentAccessSession();
 const r=await client.rpc("read_fulfillment_tax_setup",{p_tenant:tenant}),p=TaxSetup.safeParse(r.data);
 if(r.error||!p.success||p.data.tenant_id!==tenant||p.data.actor_id!==user.id)throw Error("Tax settings are unavailable for this business.");return p.data;
}
export async function readTaxReporting(tenant:string){
 const {client,user}=await getFulfillmentAccessSession(),response=await client.rpc("read_fulfillment_tax_reporting",{p_tenant:z.uuid().parse(tenant)});
 const schema=z.strictObject({tenant_id:z.uuid(),actor_id:z.uuid(),items:z.array(z.strictObject({job_id:z.uuid(),order_number:z.string(),tax_cents:z.number().int().nonnegative(),state:z.enum(["awaiting_payment","pending","refund_pending","current","review_required"])})).max(50)}),p=schema.safeParse(response.data);
 if(response.error||!p.success||p.data.tenant_id!==tenant||p.data.actor_id!==user.id)throw Error("Tax reporting status is unavailable.");return p.data.items;
}
/** Owner-requested draft values only. They neither enable collection nor select a tax engine. */
export function requestedManualTaxDefault(tenant:string){
 const value=process.env.FULFILLMENT_TAX_MANUAL_DEFAULTS_JSON;if(!value)return null;
 const p=z.array(z.strictObject({tenant_id:z.uuid(),rate_millionths:z.number().int().min(1).max(1000000),regions:z.array(TaxRegion).min(1).max(51)})).max(100).safeParse(JSON.parse(value));
 if(!p.success||new Set(p.data.map(v=>v.tenant_id)).size!==p.data.length)throw Error("The requested tax defaults need review.");
 return p.data.find(v=>v.tenant_id===tenant)??null;
}
