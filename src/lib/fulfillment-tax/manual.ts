import {TaxCalculationJob,TaxCalculationResult,taxResultMatches} from "./contracts";
/** Server-owned source only. No engine switching on errors or missing registration. */
export function calculateManualTax(value:unknown,now=Date.now()):TaxCalculationResult{
 const job=TaxCalculationJob.parse(value),s=job.source,p=s.profile;
 if(!p.enabled||p.engine!=="manual"||!p.manual_regions.includes(s.destination.state)||now>=Date.parse(job.expires_at))throw Error("Manual tax collection settings need review.");
 if(s.lines.some(l=>l.tax_treatment==="review"))throw Error("Product tax treatment needs review.");
 const rate=BigInt(p.manual_rate_millionths),round=(n:number)=>Number((BigInt(n)*rate+BigInt(500000))/BigInt(1000000));
 // Round each line once and retain its amount. The same frozen values travel
 // through checkout, invoices and refunds instead of recomputing a global rate.
 const lines=s.lines.map(l=>({reference:l.reference,amount_cents:l.amount_cents,tax_cents:l.tax_treatment==="taxable"?round(l.amount_cents):0,tax_code:l.tax_code,reasons:[l.tax_treatment==="taxable"?"manual_taxable":"reviewed_product_exemption"]}));
 const shippingTax=p.shipping_taxable?round(s.shipping_cents):0,subtotal=lines.reduce((n,l)=>n+l.amount_cents,0),tax=lines.reduce((n,l)=>n+l.tax_cents,0)+shippingTax;
 const result=TaxCalculationResult.parse({engine:"manual",tenant_id:s.tenant_id,job_id:job.job_id,source_hash:job.source_hash,provider_id:null,merchant_account_id:null,environment:null,calculation_id:null,expires_at:job.expires_at,provider_expires_at:null,
 currency:"USD",subtotal_cents:subtotal,shipping_cents:s.shipping_cents,tax_cents:tax,total_cents:subtotal+s.shipping_cents+tax,manual_rate_millionths:p.manual_rate_millionths,lines,shipping_tax_cents:shippingTax,not_collecting:false});
 if(!taxResultMatches(job,result))throw Error("The manual tax result could not be verified.");return result;
}
