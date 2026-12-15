import {z} from 'zod';
import {MixedKitAccountContextSchema} from './mixed-kit-context-contracts';
import {MixedKitContextSchema,MixedKitPolicySchema,evaluateMixedKitMinimum,type MixedKitMinimumResult} from './mixed-kit-minimum';

// An exact private-server projection, not shopper-supplied policy authority.
// The database must select the latest reviewed event; this module has no IO,
// activation, fallback or checkout submission. All outcomes stay order_ready:false.
export const MixedKitPolicyBindingSchema=z.strictObject({context:MixedKitContextSchema,
 dependencies:MixedKitAccountContextSchema.shape.dependencies});
export const MixedKitBoundPolicySchema=z.strictObject({policy:MixedKitPolicySchema,binding:MixedKitPolicyBindingSchema})
 .refine(v=>Object.entries(v.binding.context).every(([key,value])=>v.policy[key as keyof typeof v.policy]===value)&&
  v.binding.dependencies.source_context.id===v.binding.context.source_location_id&&
  v.binding.dependencies.source_context.versions.location===v.binding.context.source_version);
export type MixedKitBoundPolicy=z.infer<typeof MixedKitBoundPolicySchema>;

export function evaluateBoundMixedKitPolicy(recordValue:unknown,currentValue:unknown):MixedKitMinimumResult {
 const record=MixedKitBoundPolicySchema.safeParse(recordValue),current=MixedKitAccountContextSchema.safeParse(currentValue);
 const unavailable={status:'unavailable' as const,reason:'policy_context' as const,read_only:true as const,order_ready:false as const};
 if(!record.success||!current.success)return unavailable;
 // Zod reconstructs each strict object's declared key order. No unsafe number
 // coercion or stringification of unvalidated caller objects is involved.
 const binding=MixedKitPolicyBindingSchema.parse({context:current.data.context,dependencies:current.data.dependencies});
 if(JSON.stringify(record.data.binding)!==JSON.stringify(binding))return unavailable;
 return evaluateMixedKitMinimum(record.data.policy,current.data.context,current.data.catalog,current.data.lines);
}
