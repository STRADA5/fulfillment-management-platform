import {z} from 'zod';
import {MixedKitContextSchema,MixedKitGenerationSchema as generation,MixedKitRequestedLinesSchema,MixedKitCatalogEvidenceSchema} from './mixed-kit-minimum';
const uuid=MixedKitContextSchema.shape.account_id;
const source=z.strictObject({id:uuid,name:z.string(),provider_id:uuid.nullable(),operator_tenant_id:uuid.nullable(),relationship_id:uuid.nullable(),
 versions:z.strictObject({location:generation,provider:generation.nullable(),operator:generation.nullable(),provider_service:generation.nullable(),relationship:generation.nullable(),service:generation.nullable()})})
 .refine(v=>v.provider_id===null?
  v.operator_tenant_id===null&&v.relationship_id===null&&Object.entries(v.versions).filter(([key])=>key!=='location').every(([,value])=>value===null):
  v.operator_tenant_id!==null&&v.versions.provider!==null&&v.versions.operator!==null&&v.versions.provider_service!==null&&
   (v.relationship_id===null?v.versions.relationship===null&&v.versions.service===null:v.versions.relationship!==null&&v.versions.service!==null));

// No network reader or public RPC exists yet. This accepts only an exact private
// transaction projection, never labels supplied by the shopper as authority.
export const MixedKitAccountContextSchema=z.strictObject({status:z.literal('context_resolved'),read_only:z.literal(true),order_ready:z.literal(false),
 actor_user_id:uuid,account_id:uuid,context:MixedKitContextSchema,
 dependencies:z.strictObject({owner_version:generation,portal_version:generation,pricing_version:generation,source_context:source}),
 lines:MixedKitRequestedLinesSchema,catalog:MixedKitCatalogEvidenceSchema})
 .refine(v=>v.account_id===v.context.account_id&&v.dependencies.source_context.id===v.context.source_location_id&&
  v.dependencies.source_context.versions.location===v.context.source_version&&v.catalog.length===v.lines.length&&v.lines.every(line=>
   v.catalog.some(item=>item.variant_id===line.variant_id&&item.batch_id===line.batch_id&&item.owner_tenant_id===v.context.owner_tenant_id&&
    item.account_id===v.account_id&&item.source_location_id===v.context.source_location_id&&item.units_per_pack!==1)));
export type MixedKitAccountContext=z.infer<typeof MixedKitAccountContextSchema>;
