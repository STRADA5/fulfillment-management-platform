import {z} from "zod";
import {TaxEngine} from "./contracts";
const cents=z.number().int().min(0).max(2000000000);
const identity={tenant_id:z.uuid(),actor_id:z.uuid(),scope_kind:z.enum(["pos","supplier","backorder"]),scope_id:z.uuid(),request_id:z.uuid()};
export const PublicTaxReview=z.discriminatedUnion("status",[
 z.strictObject({...identity,status:z.literal("legacy")}),
 z.strictObject({...identity,status:z.enum(["prepared","calculated","expired"]),job_id:z.uuid(),engine:TaxEngine,
  source_hash:z.string().regex(/^[a-f0-9]{64}$/),expires_at:z.iso.datetime({offset:true}),currency:z.literal("USD"),
  lines:z.array(z.strictObject({reference:z.string(),name:z.string(),sku:z.string().nullable(),quantity:z.number().int().positive(),amount_cents:cents,tax_cents:cents.nullable()})).min(1).max(100),
  subtotal_cents:cents,shipping_cents:cents,tax_cents:cents.nullable(),total_cents:cents.nullable(),not_collecting:z.boolean(),
 }).refine(v=>v.status!=="calculated"||(v.tax_cents!==null&&v.total_cents===v.subtotal_cents+v.shipping_cents+v.tax_cents)),
]);
export type PublicTaxReview=z.infer<typeof PublicTaxReview>;
