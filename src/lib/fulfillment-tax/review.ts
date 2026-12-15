import "server-only";
import type {SupabaseClient} from "@supabase/supabase-js";
import {z} from "zod";
import {TaxCalculationJob} from "./contracts";
import {PublicTaxReview} from "./review-contracts";
import {calculateStripeTax,StripeTaxError} from "./stripe-tax";

type Scope={actor:string;kind:"pos"|"supplier"|"backorder";scope:string;request:string};
function reviewMatches(value:unknown,s:Scope){
 const p=PublicTaxReview.safeParse(value);
 if(!p.success||p.data.actor_id!==s.actor||p.data.scope_kind!==s.kind||p.data.scope_id!==s.scope||p.data.request_id!==s.request)throw new StripeTaxError("unverified");
 return p.data;
}
/** The authenticated client authorizes preparation first. A service credential
 * can attest the external calculation, but cannot prepare a cart for the actor. */
export async function prepareTaxReview(client:SupabaseClient,scope:Scope,input:unknown):Promise<PublicTaxReview>{
 z.uuid().parse(scope.actor);z.uuid().parse(scope.scope);z.uuid().parse(scope.request);
 const prepared=await client.rpc("prepare_fulfillment_tax_review",{p_kind:scope.kind,p_scope:scope.scope,p_input:input,p_request:scope.request});
 if(prepared.error)throw new StripeTaxError(prepared.error.code==="40001"?"expired":"source");
 const view=reviewMatches(prepared.data,scope);
 if(view.status==="legacy"||view.status==="calculated")return view;
 if(view.status==="expired")throw new StripeTaxError("expired");
 if(view.engine!=="stripe_tax")throw new StripeTaxError("unverified");
 const service=(await import("@/lib/integrations/stripe")).settlementClient();
 const read=await service.rpc("read_tax_calculation_job_service",{p_job:view.job_id}),job=TaxCalculationJob.safeParse(read.data);
 if(read.error||!job.success||job.data.job_id!==view.job_id||job.data.source.actor_id!==scope.actor||job.data.source.scope_kind!==scope.kind||job.data.source.scope_id!==scope.scope||job.data.source.request_id!==scope.request||job.data.source.tenant_id!==view.tenant_id)throw new StripeTaxError("unverified");
 const result=await calculateStripeTax(job.data);
 const saved=await service.rpc("seal_stripe_tax_calculation",{p_job:view.job_id,p_receipt:result});
 if(saved.error||saved.data!==true)throw new StripeTaxError("uncertain");
 // Return only the actor-authorized public projection, never the private job.
 const final=await client.rpc("read_fulfillment_tax_review",{p_kind:scope.kind,p_scope:scope.scope,p_request:scope.request});
 if(final.error)throw new StripeTaxError("uncertain");
 const verified=reviewMatches(final.data,scope);
 if(verified.status!=="calculated"||verified.job_id!==view.job_id||verified.tax_cents!==result.tax_cents||verified.total_cents!==result.total_cents)throw new StripeTaxError("unverified");
 return verified;
}
