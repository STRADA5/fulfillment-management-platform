import {z} from 'zod';

// A partial rule evaluation, NOT an order authorization. Future trusted callers
// must load the reviewed policy and registered catalog context from the server.
// Nothing in this module selects, activates or defaults a business policy.
const uuid=z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i).transform(v=>v.toLowerCase());
const version=z.string().regex(/^[1-9][0-9]{0,18}$/).refine(v=>/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=BigInt('9223372036854775807'));
export const MixedKitGenerationSchema=z.string().regex(/^(0|[1-9][0-9]{0,18})$/).refine(v=>/^(0|[1-9][0-9]{0,18})$/.test(v)&&BigInt(v)<=BigInt('9223372036854775807'));
const contextFields={owner_tenant_id:uuid,account_id:uuid,source_location_id:uuid,account_version:MixedKitGenerationSchema,source_version:MixedKitGenerationSchema};
export const MixedKitContextSchema=z.strictObject(contextFields);
export const MixedKitPolicySchema=z.strictObject({...contextFields,policy_id:uuid,policy_version:version,
 kind:z.literal('mixed_kit_minimum_v1'),minimum_total_kits:z.literal(1),additional_kit_increment:z.literal(1),
 eligible_pack_sizes:z.tuple([z.literal(6),z.literal(10),z.literal(12)])});
const line=z.strictObject({variant_id:uuid,batch_id:uuid,quantity:z.number().int().min(1).max(100000)});
const catalogItem=z.strictObject({owner_tenant_id:uuid,account_id:uuid,source_location_id:uuid,
 variant_id:uuid,batch_id:uuid,product_id:uuid,units_per_pack:z.union([z.literal(1),z.literal(6),z.literal(10),z.literal(12),z.literal(100)]),pack_price_event_id:uuid});
const lines=z.array(line).min(1).max(50).refine(v=>new Set(v.map(item=>item.variant_id)).size===v.length);
const catalog=z.array(catalogItem).min(1).max(50).refine(v=>new Set(v.map(item=>item.variant_id)).size===v.length);
export const MixedKitRequestedLinesSchema=lines;
export const MixedKitCatalogEvidenceSchema=catalog;
type EvidenceLine=z.infer<typeof line>&Pick<z.infer<typeof catalogItem>,'product_id'|'units_per_pack'|'pack_price_event_id'>;
export type MixedKitMinimumResult={read_only:true;order_ready:false}&(
 {status:'unavailable';reason:'policy_context'|'catalog_context'}|
 {status:'invalid_lines'}|{status:'unsupported_package'}|
 {status:'minimum_met'|'below_minimum';qualifying_kits:number;minimum_total_kits:1;additional_kits_needed:number;
  evidence:{policy:z.infer<typeof MixedKitPolicySchema>;context:z.infer<typeof MixedKitContextSchema>;lines:EvidenceLine[]}});

export function evaluateMixedKitMinimum(policyValue:unknown,contextValue:unknown,catalogValue:unknown,lineValue:unknown):MixedKitMinimumResult {
 const base={read_only:true as const,order_ready:false as const};
 const policy=MixedKitPolicySchema.safeParse(policyValue),context=MixedKitContextSchema.safeParse(contextValue);
 if(!policy.success||!context.success)return {...base,status:'unavailable',reason:'policy_context'};
 for(const key of Object.keys(contextFields) as (keyof typeof contextFields)[]){
  if(policy.data[key]!==context.data[key])return {...base,status:'unavailable',reason:'policy_context'};
 }
 const requested=lines.safeParse(lineValue);if(!requested.success)return {...base,status:'invalid_lines'};
 const registered=catalog.safeParse(catalogValue);
 if(!registered.success||registered.data.length!==requested.data.length)return {...base,status:'unavailable',reason:'catalog_context'};
 const evidence:EvidenceLine[]=[];let total=0;
 for(const entry of requested.data){
  const item=registered.data.find(item=>item.variant_id===entry.variant_id&&item.batch_id===entry.batch_id);
  if(!item||item.owner_tenant_id!==context.data.owner_tenant_id||item.account_id!==context.data.account_id||item.source_location_id!==context.data.source_location_id)
   return {...base,status:'unavailable',reason:'catalog_context'};
  if(!policy.data.eligible_pack_sizes.some(size=>size===item.units_per_pack))return {...base,status:'unsupported_package'};
  total+=entry.quantity;
  evidence.push({...entry,product_id:item.product_id,units_per_pack:item.units_per_pack,pack_price_event_id:item.pack_price_event_id});
 }
 return {...base,status:total>=policy.data.minimum_total_kits?'minimum_met':'below_minimum',qualifying_kits:total,minimum_total_kits:policy.data.minimum_total_kits,additional_kits_needed:Math.max(0,policy.data.minimum_total_kits-total),
  evidence:{policy:policy.data,context:context.data,lines:evidence}};
}
