import "server-only";
import {z} from "zod";
import type Stripe from "stripe";
import type {StripeBinding} from "@/lib/integrations/stripe-core";
import {TaxAddress,TaxCalculationJob,TaxCalculationResult,taxResultMatches} from "./contracts";

type Connection={binding:StripeBinding;stripe:Stripe};
type Dependencies={verify:(provider:string)=>Promise<Connection>;now:()=>number};
export class StripeTaxError extends Error{
 constructor(readonly reason:"connection"|"setup"|"source"|"expired"|"unverified"|"uncertain"){
  super(reason==="setup"?"Complete this company's Stripe Tax settings and registrations.":reason==="source"?"Review the delivery address and product tax categories.":reason==="expired"?"This tax review expired. Start a new review before ordering.":reason==="uncertain"?"The tax calculation is unconfirmed. Retry this same review.":"The Stripe Tax connection or response could not be verified.");
 }
}
const defaultDependencies:Dependencies={verify:async provider=>(await import("@/lib/integrations/stripe")).verifiedProvider(provider),now:()=>Date.now()};
function options(binding:StripeBinding){return binding.providerType==="stripe_connect"?{stripeAccount:binding.accountId}:{};}
function assertConnection(c:Connection,tenant:string,provider:string,environment:"live"|"test"){
 if(c.binding.providerId!==provider||c.binding.tenantId!==tenant||c.binding.environment!==environment||!/^acct_[A-Za-z0-9]+$/.test(c.binding.accountId)||
 !new RegExp(`^(?:rk|sk)_${environment}_[A-Za-z0-9]+$`).test(c.binding.apiKey))throw new StripeTaxError("connection");
}
const address=(a:z.infer<typeof TaxAddress>)=>({...a});
function addressMatches(expected:z.infer<typeof TaxAddress>,actual:unknown){
 const p=z.object({line1:z.string(),line2:z.string().nullable().optional(),city:z.string(),state:z.string(),postal_code:z.string(),country:z.string()}).safeParse(actual);
 const normalize=(s:string)=>s.toLowerCase().replace(/[\s.,#-]/g,"");
 return p.success&&p.data.country===expected.country&&p.data.state===expected.state&&p.data.postal_code.slice(0,5)===expected.postal_code.slice(0,5)&&normalize(p.data.line1)===normalize(expected.line1)&&normalize(p.data.line2??"")===normalize(expected.line2)&&normalize(p.data.city)===normalize(expected.city);
}
/** No writes: this does not activate Tax, add registrations or subscribe to a plan. */
export async function readStripeTaxReadiness(tenant:string,provider:string,environment:"live"|"test",deps=defaultDependencies){
 const c=await deps.verify(provider);assertConnection(c,tenant,provider,environment);const opt=options(c.binding);
 const settings=await c.stripe.tax.settings.retrieve({},opt);
 if(settings.livemode!==(environment==="live")||settings.defaults.provider!=="stripe"||settings.status!=="active"||!settings.head_office)throw new StripeTaxError("setup");
 const regions:string[]=[];let cursor:string|undefined;
 for(let page=0;page<6;page++){
  const registrations=await c.stripe.tax.registrations.list({status:"active",limit:100,...(cursor?{starting_after:cursor}:{})},opt);
  for(const r of registrations.data){if(r.livemode!==(environment==="live"))throw new StripeTaxError("unverified");
   if(r.country==="US"&&r.status==="active"&&r.active_from*1000<=deps.now()&&(r.expires_at===null||r.expires_at*1000>deps.now())){
    const state=r.country_options.us?.state;if(state&&/^[A-Z]{2}$/.test(state))regions.push(state);
   }
  }
  if(!registrations.has_more){if(!regions.length)throw new StripeTaxError("setup");return {...c,regions:[...new Set(regions)]};}
  cursor=registrations.data.at(-1)?.id;if(!cursor)break;
 }
 throw new StripeTaxError("unverified");
}
const remoteLine=z.object({reference:z.string(),amount:z.number().int().nonnegative(),amount_tax:z.number().int().nonnegative(),quantity:z.number().int().positive(),tax_code:z.string(),tax_behavior:z.literal("exclusive"),livemode:z.boolean(),
 tax_breakdown:z.array(z.object({amount:z.number().int().nonnegative(),taxability_reason:z.string().min(1).max(100)})).max(30)});
/** Call only for an actor-authorized persisted job, never a browser-priced cart. */
export async function calculateStripeTax(value:unknown,deps=defaultDependencies):Promise<TaxCalculationResult>{
 const p=TaxCalculationJob.safeParse(value);if(!p.success)throw new StripeTaxError("source");const job=p.data,s=job.source;
 if(!s.profile.enabled||s.profile.engine!=="stripe_tax"||!s.profile.stripe_provider_id||!s.profile.stripe_environment||s.lines.some(l=>!l.tax_code))throw new StripeTaxError("source");
 if(deps.now()>=Date.parse(job.expires_at)||deps.now()<Date.parse(job.created_at))throw new StripeTaxError("expired");
 const c=await readStripeTaxReadiness(s.tenant_id,s.profile.stripe_provider_id,s.profile.stripe_environment,deps),opt=options(c.binding);
 let calculation;
 try{calculation=await c.stripe.tax.calculations.create({currency:"usd",customer_details:{address:address(s.destination),address_source:"shipping"},ship_from_details:{address:address(s.origin)},
  line_items:s.lines.map(l=>({reference:l.reference,amount:l.amount_cents,quantity:l.quantity,tax_code:l.tax_code!,tax_behavior:"exclusive"})),
  shipping_cost:{amount:s.shipping_cents,tax_code:s.shipping_tax_code,tax_behavior:"exclusive"},expand:["line_items.data.tax_breakdown","shipping_cost.tax_breakdown"]},
  {...opt,idempotencyKey:`solseal-tax-calc-${job.job_id}`});}
 catch(error){
  const type=error&&typeof error==="object"&&"type" in error?error.type:null;
  if(type==="StripeAuthenticationError"||type==="StripePermissionError")throw new StripeTaxError("connection");
  if(type==="StripeInvalidRequestError")throw new StripeTaxError("source");
  throw new StripeTaxError("uncertain");
 }
 if(!calculation.id||!/^taxcalc_[A-Za-z0-9]+$/.test(calculation.id)||calculation.currency!=="usd"||calculation.livemode!==(c.binding.environment==="live")||
 calculation.tax_amount_inclusive!==0||!calculation.expires_at||calculation.expires_at*1000<=deps.now()||!addressMatches(s.destination,calculation.customer_details.address)||
 calculation.customer_details.address_source!=="shipping"||calculation.customer_details.taxability_override!=="none"||!addressMatches(s.origin,calculation.ship_from_details?.address))throw new StripeTaxError("unverified");
 let data=calculation.line_items;
 if(!data||data.has_more||data.data.some(l=>!l.tax_breakdown)){
  try{data=await c.stripe.tax.calculations.listLineItems(calculation.id,{limit:100,expand:["data.tax_breakdown"]},opt);}catch{throw new StripeTaxError("uncertain");}
 }
 if(!data||data.has_more||data.data.length!==s.lines.length)throw new StripeTaxError("unverified");
 const lines=data.data.map(raw=>{
  const parsed=remoteLine.safeParse(raw);if(!parsed.success)throw new StripeTaxError("unverified");const l=parsed.data,source=s.lines.find(i=>i.reference===l.reference);
  if(!source||source.amount_cents!==l.amount||source.quantity!==l.quantity||source.tax_code!==l.tax_code||l.livemode!==(c.binding.environment==="live")||
   l.tax_breakdown.reduce((n,t)=>n+t.amount,0)!==l.amount_tax||!l.tax_breakdown.length||l.tax_breakdown.some(t=>t.taxability_reason==="not_supported"))throw new StripeTaxError("unverified");
  return {reference:l.reference,amount_cents:l.amount,tax_cents:l.amount_tax,tax_code:l.tax_code,reasons:[...new Set(l.tax_breakdown.map(t=>t.taxability_reason))]};
 });
 const shipping=calculation.shipping_cost;
 if(!shipping||shipping.amount!==s.shipping_cents||shipping.tax_behavior!=="exclusive"||shipping.tax_code!==s.shipping_tax_code)throw new StripeTaxError("unverified");
 if(shipping.tax_breakdown&&(shipping.tax_breakdown.reduce((n,t)=>n+t.amount,0)!==shipping.amount_tax||shipping.tax_breakdown.some(t=>t.taxability_reason==="not_supported")))throw new StripeTaxError("unverified");
 if(s.shipping_cents>0&&!shipping.tax_breakdown?.length)throw new StripeTaxError("unverified");
 const parsed=TaxCalculationResult.safeParse({engine:"stripe_tax",tenant_id:s.tenant_id,job_id:job.job_id,source_hash:job.source_hash,provider_id:c.binding.providerId,merchant_account_id:c.binding.accountId,environment:c.binding.environment,
  calculation_id:calculation.id,expires_at:new Date(Math.min(Date.parse(job.expires_at),calculation.expires_at*1000)).toISOString(),provider_expires_at:new Date(calculation.expires_at*1000).toISOString(),currency:"USD",
  subtotal_cents:s.lines.reduce((n,l)=>n+l.amount_cents,0),shipping_cents:s.shipping_cents,tax_cents:calculation.tax_amount_exclusive,total_cents:calculation.amount_total,manual_rate_millionths:null,
  lines,shipping_tax_cents:shipping.amount_tax,not_collecting:lines.some(l=>l.reasons.includes("not_collecting"))||(shipping.tax_breakdown??[]).some(t=>t.taxability_reason==="not_collecting")});
 if(!parsed.success||!taxResultMatches(job,parsed.data)||deps.now()>=Date.parse(parsed.data.expires_at))throw new StripeTaxError("unverified");
 return parsed.data;
}
