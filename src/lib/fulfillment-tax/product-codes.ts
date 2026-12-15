import "server-only";
import {z} from "zod";
import {TaxCode} from "./contracts";
import {verifiedProvider} from "@/lib/integrations/stripe";
export const ProductTaxCode=z.strictObject({tenant_id:z.uuid(),product_id:z.uuid(),version:z.number().int().nonnegative(),tax_code:TaxCode.nullable(),label:z.string().nullable(),request_id:z.uuid().optional()});
export const StripeProductTaxCode=z.object({id:TaxCode,name:z.string().min(1).max(200),description:z.string().max(10000)});
export async function readStripeProductTaxCodes(tenant:string,provider:string){
 const c=await verifiedProvider(provider);if(c.binding.tenantId!==tenant)throw Error("This company needs its own Stripe connection.");
 const options=c.binding.providerType==="stripe_connect"?{stripeAccount:c.binding.accountId}:{};
 const codes:z.infer<typeof StripeProductTaxCode>[]=[];let cursor:string|undefined;
 for(let page=0;page<20;page++){
  const r=await c.stripe.taxCodes.list({limit:100,...(cursor?{starting_after:cursor}:{})},options);
  codes.push(...z.array(StripeProductTaxCode).max(100).parse(r.data));
  if(!r.has_more){if(new Set(codes.map(c=>c.id)).size!==codes.length)throw Error("Tax categories need review.");return codes;}
  cursor=r.data.at(-1)?.id;if(!cursor)break;
 }
 throw Error("The tax category list is incomplete. Try again.");
}
export async function verifyStripeProductTaxCode(tenant:string,provider:string,code:string){
 const c=await verifiedProvider(provider);if(c.binding.tenantId!==tenant)throw Error("This company needs its own Stripe connection.");
 const r=StripeProductTaxCode.parse(await c.stripe.taxCodes.retrieve(TaxCode.parse(code),{},c.binding.providerType==="stripe_connect"?{stripeAccount:c.binding.accountId}:{}));
 if(r.id!==code)throw Error("The tax category could not be verified.");return r;
}
