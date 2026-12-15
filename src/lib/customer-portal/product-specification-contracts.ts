import {z} from 'zod';
/** Deliberate customer allowlist. No supplier reference, actor or private source. */
export const CustomerProductSpecificationSchema=z.strictObject({
 text:z.string().min(2).max(4000).regex(/[^ \t\r\n]/).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]*$/),
 publication_event_id:z.uuid(),
});
export type CustomerProductSpecification=z.infer<typeof CustomerProductSpecificationSchema>;
export function customerSpecificationLinesMatch(expected:{variant_id:string;batch_id:string;customer_specification?:CustomerProductSpecification}[],actual:{variant_id:string;batch_id:string;customer_specification?:CustomerProductSpecification}[]){
 return expected.length===actual.length&&expected.every(line=>{const found=actual.find(v=>v.variant_id.toLowerCase()===line.variant_id.toLowerCase()&&v.batch_id.toLowerCase()===line.batch_id.toLowerCase());if(!found)return false;const a=line.customer_specification,b=found.customer_specification;return a?!!b&&a.text===b.text&&a.publication_event_id.toLowerCase()===b.publication_event_id.toLowerCase():b===undefined;});
}
