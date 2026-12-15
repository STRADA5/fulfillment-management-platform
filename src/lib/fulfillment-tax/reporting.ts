import "server-only";
import {z} from "zod";
import type Stripe from "stripe";
import type {StripeBinding} from "@/lib/integrations/stripe-core";
import {TaxSource,TaxCalculationResult} from "./contracts";
import {StripeTaxError} from "./stripe-tax";
export const TaxReportClaim=z.strictObject({status:z.literal("claimed"),job_id:z.uuid(),tenant_id:z.uuid(),order_id:z.uuid(),lease_token:z.uuid(),
 reference:z.string().regex(/^solseal-tax-[0-9a-f-]{36}-(?:sale|refund-[0-9]+)$/),kind:z.enum(["sale","refund"]),original_transaction:z.string().regex(/^tax_[A-Za-z0-9]+$/).nullable(),
 refund_cents:z.number().int().nonnegative().max(2000000000),cumulative_refunded_cents:z.number().int().nonnegative().max(2000000000),calculation:TaxCalculationResult,source:TaxSource,
}).refine(v=>v.tenant_id===v.source.tenant_id&&v.tenant_id===v.calculation.tenant_id&&v.job_id===v.calculation.job_id&&v.calculation.engine==="stripe_tax"&&v.source.profile.engine==="stripe_tax"&&
 (v.kind==="sale"?v.original_transaction===null&&v.refund_cents===0:v.original_transaction!==null&&v.refund_cents>0&&v.cumulative_refunded_cents>=v.refund_cents&&v.cumulative_refunded_cents<=v.calculation.total_cents));
export type TaxReportClaim=z.infer<typeof TaxReportClaim>;
type Dependencies={verify:(provider:string)=>Promise<{binding:StripeBinding;stripe:Stripe}>;now:()=>number};
const defaults:Dependencies={verify:async id=>(await import("@/lib/integrations/stripe")).verifiedProvider(id),now:()=>Date.now()};
/** Only a leased database job backed by immutable verified payment/refund proof
 * reaches this adapter. It does not charge or refund the payment processor. */
export async function reportStripeTax(value:unknown,deps=defaults){
 const c=TaxReportClaim.safeParse(value);if(!c.success)throw new StripeTaxError("source");const job=c.data,calc=job.calculation;
 const {binding,stripe}=await deps.verify(calc.provider_id!);
 if(binding.tenantId!==job.tenant_id||binding.providerId!==calc.provider_id||binding.accountId!==calc.merchant_account_id||binding.environment!==calc.environment)throw new StripeTaxError("connection");
 if(job.kind==="sale"&&(!calc.provider_expires_at||Date.parse(calc.provider_expires_at)<=deps.now()))throw new StripeTaxError("expired");
 const options={...(binding.providerType==="stripe_connect"?{stripeAccount:binding.accountId}:{}),idempotencyKey:job.reference};
 const metadata={solseal_tax_job:job.job_id,solseal_order:job.order_id};let transaction:Stripe.Tax.Transaction;
 try{transaction=job.kind==="sale"?await stripe.tax.transactions.createFromCalculation({calculation:calc.calculation_id!,reference:job.reference,metadata,expand:["line_items"]},options):
  await stripe.tax.transactions.createReversal({mode:"partial",original_transaction:job.original_transaction!,reference:job.reference,flat_amount:-job.refund_cents,metadata,expand:["line_items"]},options);}
 catch{throw new StripeTaxError("uncertain");}
 if(!/^tax_[A-Za-z0-9]+$/.test(transaction.id)||transaction.currency!=="usd"||transaction.livemode!==(binding.environment==="live")||transaction.reference!==job.reference||transaction.type!==(job.kind==="sale"?"transaction":"reversal")||
 transaction.metadata?.solseal_tax_job!==job.job_id||transaction.metadata?.solseal_order!==job.order_id||
 (job.kind==="sale"?transaction.reversal!==null:transaction.reversal?.original_transaction!==job.original_transaction))throw new StripeTaxError("unverified");
 let lines=transaction.line_items;
 if(!lines||lines.has_more){try{lines=await stripe.tax.transactions.listLineItems(transaction.id,{limit:100},binding.providerType==="stripe_connect"?{stripeAccount:binding.accountId}:{});}catch{throw new StripeTaxError("uncertain");}}
 if(!lines||lines.has_more||!lines.data.length||lines.data.length>100||new Set(lines.data.map(l=>l.reference)).size!==lines.data.length)throw new StripeTaxError("unverified");
 let amount=0;
 for(const line of lines.data){
  if(!Number.isSafeInteger(line.amount)||!Number.isSafeInteger(line.amount_tax)||line.tax_behavior!=="exclusive"||line.livemode!==transaction.livemode||
   (job.kind==="sale"?(line.amount<0||line.amount_tax<0):(line.amount>0||line.amount_tax>0)))throw new StripeTaxError("unverified");
  if(job.kind==="sale"){
   const expected=calc.lines.find(l=>l.reference===line.reference),source=job.source.lines.find(l=>l.reference===line.reference);
   if(!expected||!source||line.amount!==expected.amount_cents||line.amount_tax!==expected.tax_cents||line.quantity!==source.quantity||line.tax_code!==source.tax_code)throw new StripeTaxError("unverified");
  }
  amount+=line.amount+line.amount_tax;
 }
 const shipping=transaction.shipping_cost;
 if(shipping){if(!Number.isSafeInteger(shipping.amount)||!Number.isSafeInteger(shipping.amount_tax)||shipping.tax_behavior!=="exclusive"||
  (job.kind==="sale"?(shipping.amount!==calc.shipping_cents||shipping.amount_tax!==calc.shipping_tax_cents):(shipping.amount>0||shipping.amount_tax>0)))throw new StripeTaxError("unverified");amount+=shipping.amount+shipping.amount_tax;}
 if(job.kind==="sale"&&(lines.data.length!==calc.lines.length||(!shipping&&(calc.shipping_cents!==0||calc.shipping_tax_cents!==0))))throw new StripeTaxError("unverified");
 if(amount!==(job.kind==="sale"?calc.total_cents:-job.refund_cents))throw new StripeTaxError("unverified");
 return {transaction_id:transaction.id,reference:job.reference,environment:binding.environment,merchant_account_id:binding.accountId,currency:"USD",kind:job.kind,original_transaction:job.original_transaction,total_cents:amount};
}

export async function drainTaxReports(){
 const client=(await import("@/lib/integrations/stripe")).settlementClient(),pending=await client.rpc("list_pending_tax_reports_service");
 const ids=z.array(z.uuid()).max(25).safeParse(pending.data);if(pending.error||!ids.success)throw Error("Tax reporting queue unavailable.");
 let completed=0,remaining=0;
 for(const id of ids.data){try{
  const leased=await client.rpc("claim_tax_report_service",{p_job:id});if(leased.error)throw Error("Tax report needs review.");
  if(leased.data?.status!=="claimed")continue;
  const job=TaxReportClaim.parse(leased.data),receipt=await reportStripeTax(job);
  const saved=await client.rpc("complete_tax_report_service",{p_job:id,p_lease:job.lease_token,p_receipt:receipt});if(saved.error||saved.data!==true)throw Error("Tax report save unconfirmed.");completed++;
 }catch{remaining++;}}
 return {completed,remaining};
}
