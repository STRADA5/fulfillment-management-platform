import {z} from "zod";
export const TaxEngine=z.enum(["manual","stripe_tax"]);
export const TaxCode=z.string().regex(/^txcd_[0-9]{8}$/);
export const TAX_REGIONS=["AL","AK","AZ","AR","CA","CO","CT","DE","DC","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY"] as const;
export const TaxRegion=z.enum(TAX_REGIONS);
export const TaxAddress=z.strictObject({
 line1:z.string().trim().min(1).max(200),line2:z.string().trim().max(200),city:z.string().trim().min(1).max(120),
 state:TaxRegion,postal_code:z.string().regex(/^[0-9]{5}(?:-[0-9]{4})?$/),country:z.literal("US"),
});
const cents=z.number().int().min(0).max(2000000000),version=z.number().int().min(0).max(2147483646);
export const TaxProfile=z.strictObject({
 tenant_id:z.uuid(),version,engine:TaxEngine,enabled:z.boolean(),manual_rate_millionths:z.number().int().min(0).max(1000000),
 manual_regions:z.array(TaxRegion).max(51).refine(v=>new Set(v).size===v.length),
 shipping_taxable:z.boolean(),stripe_provider_id:z.uuid().nullable(),stripe_environment:z.enum(["live","test"]).nullable(),
}).refine(v=>!v.enabled||(v.engine==="manual"?v.manual_rate_millionths>0&&v.manual_regions.length>0:v.stripe_provider_id!==null&&v.stripe_environment!==null));
export type TaxProfile=z.infer<typeof TaxProfile>;
export const TaxLine=z.strictObject({
 reference:z.string().regex(/^[A-Za-z0-9:_-]{1,150}$/),product_id:z.uuid(),variant_id:z.uuid(),quantity:z.number().int().min(1).max(1000000),
 name:z.string().min(1).max(1024),sku:z.string().max(100).nullable(),
 amount_cents:cents,tax_treatment:z.enum(["taxable","exempt","review"]),exemption_reference:z.string().min(1).max(200).nullable(),
 tax_code:TaxCode.nullable(),settings_version:version,tax_code_version:version,
}).refine(v=>v.tax_treatment==="exempt"?v.exemption_reference!==null:v.exemption_reference===null);
export const TaxSource=z.strictObject({
 schema_version:z.literal(1),tenant_id:z.uuid(),actor_id:z.uuid(),request_id:z.uuid(),scope_kind:z.enum(["pos","supplier","backorder","warehouse"]),scope_id:z.uuid(),
 profile:TaxProfile,currency:z.literal("USD"),destination:TaxAddress,origin:TaxAddress,
 lines:z.array(TaxLine).min(1).max(100),shipping_cents:cents,shipping_tax_code:TaxCode,
 commerce_context:z.record(z.string(),z.json()).refine(v=>JSON.stringify(v).length<=524288),
}).refine(v=>v.profile.tenant_id===v.tenant_id&&new Set(v.lines.map(l=>l.reference)).size===v.lines.length&&
 v.lines.reduce((n,l)=>n+l.amount_cents,0)+v.shipping_cents<=2000000000);
export type TaxSource=z.infer<typeof TaxSource>;
export const TaxCalculationJob=z.strictObject({
 job_id:z.uuid(),source_hash:z.string().regex(/^[a-f0-9]{64}$/),source:TaxSource,
 created_at:z.iso.datetime({offset:true}),expires_at:z.iso.datetime({offset:true}),
}).refine(v=>Date.parse(v.expires_at)>Date.parse(v.created_at)&&Date.parse(v.expires_at)-Date.parse(v.created_at)<=30*60*1000);
export type TaxCalculationJob=z.infer<typeof TaxCalculationJob>;
export const TaxCalculationResult=z.strictObject({
 engine:TaxEngine,tenant_id:z.uuid(),job_id:z.uuid(),source_hash:z.string().regex(/^[a-f0-9]{64}$/),
 provider_id:z.uuid().nullable(),merchant_account_id:z.string().regex(/^acct_[A-Za-z0-9]+$/).nullable(),environment:z.enum(["live","test"]).nullable(),
 calculation_id:z.string().regex(/^taxcalc_[A-Za-z0-9]+$/).nullable(),expires_at:z.iso.datetime({offset:true}),provider_expires_at:z.iso.datetime({offset:true}).nullable(),
 currency:z.literal("USD"),subtotal_cents:cents,shipping_cents:cents,tax_cents:cents,total_cents:cents,
 manual_rate_millionths:z.number().int().min(1).max(1000000).nullable(),
 lines:z.array(z.strictObject({reference:TaxLine.shape.reference,amount_cents:cents,tax_cents:cents,tax_code:TaxCode.nullable(),reasons:z.array(z.string().min(1).max(100)).max(30)})).min(1).max(100),
 shipping_tax_cents:cents,not_collecting:z.boolean(),
}).refine(v=>v.subtotal_cents===v.lines.reduce((n,l)=>n+l.amount_cents,0)&&v.tax_cents===v.lines.reduce((n,l)=>n+l.tax_cents,0)+v.shipping_tax_cents&&
 v.total_cents===v.subtotal_cents+v.shipping_cents+v.tax_cents&&new Set(v.lines.map(l=>l.reference)).size===v.lines.length&&
 (v.engine==="manual"?v.manual_rate_millionths!==null&&v.provider_id===null&&v.merchant_account_id===null&&v.environment===null&&v.calculation_id===null&&v.provider_expires_at===null:
 v.manual_rate_millionths===null&&v.provider_id!==null&&v.merchant_account_id!==null&&v.environment!==null&&v.calculation_id!==null&&v.provider_expires_at!==null));
export type TaxCalculationResult=z.infer<typeof TaxCalculationResult>;
export function taxResultMatches(job:TaxCalculationJob,result:TaxCalculationResult){
 const s=job.source;
 return result.job_id===job.job_id&&result.source_hash===job.source_hash&&result.tenant_id===s.tenant_id&&result.engine===s.profile.engine&&
 result.provider_id===(s.profile.engine==="stripe_tax"?s.profile.stripe_provider_id:null)&&result.environment===(s.profile.engine==="stripe_tax"?s.profile.stripe_environment:null)&&Date.parse(result.expires_at)<=Date.parse(job.expires_at)&&
 result.shipping_cents===s.shipping_cents&&result.lines.length===s.lines.length&&s.lines.every(l=>result.lines.some(r=>r.reference===l.reference&&r.amount_cents===l.amount_cents&&
 (result.engine==="manual"||r.tax_code===l.tax_code)));
}
export function parseTaxPercent(value:unknown):number|null{
 if(typeof value!=="string"||!/^(0|[1-9][0-9]?|100)(?:\.[0-9]{1,4})?$/.test(value))return null;
 const [whole,fraction=""]=value.split(".");const rate=Number(whole)*10000+Number(fraction.padEnd(4,"0"));return rate<=1000000?rate:null;
}
