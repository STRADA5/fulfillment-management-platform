import {z} from 'zod';
import {PackSizeSchema,packSku} from './packs';
import {ProductClassificationSchema,ProductSpecificationSchema} from './product-setup-contracts';
import {ApprovedPackPricingSchema} from './pack-tier-price-contracts';
const stamp=z.iso.datetime({offset:true}).refine(v=>Number.isFinite(Date.parse(v)));
const pack=z.strictObject({variant_id:z.uuid(),sku:z.string().max(36),units_per_pack:PackSizeSchema,
 price_cents:z.number().int().min(0).max(100000000),currency:z.literal('USD'),status:z.literal('hidden'),public_visible:z.literal(false),updated_at:stamp,
 inventory_only:z.boolean().optional(),approved_pack_pricing:ApprovedPackPricingSchema.optional(),
 approved_selling_prices:z.strictObject({retail_cents:z.number().int().min(1).max(1000000000).nullable(),tier_2_cents:z.number().int().min(1).max(1000000000).nullable(),tier_3_cents:z.number().int().min(1).max(1000000000).nullable(),link_version:z.number().int().positive()}).refine(p=>p.retail_cents!==null||p.tier_2_cents!==null||p.tier_3_cents!==null).optional()})
 .refine(p=>p.inventory_only===true?p.price_cents===0&&p.approved_pack_pricing===undefined:p.price_cents>0);
export const ProductPublicationSnapshotSchema=z.strictObject({owner_tenant_id:z.uuid(),product_id:z.uuid(),name:z.string().min(1),family_code:z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,31}$/),
 classification:ProductClassificationSchema,requires_age_gate:z.boolean(),compliance_summary:z.string().nullable(),status:z.literal('draft'),public_visible:z.literal(false),
 pricing_mode:z.enum(['standard','organization_tier','approved_book']),price_book:z.strictObject({id:z.uuid(),version:z.number().int().positive(),binding_version:z.number().int().positive()}).optional(),product_updated_at:stamp,packs:z.array(pack).min(1).max(5),specification:ProductSpecificationSchema.optional(),specification_revision_id:z.uuid().optional()})
 .refine(v=>v.specification_revision_id===undefined||v.specification!==undefined)
 .refine(v=>new Set(v.packs.map(p=>p.variant_id)).size===v.packs.length&&new Set(v.packs.map(p=>p.units_per_pack)).size===v.packs.length&&v.packs.every(p=>p.sku===packSku(v.family_code,p.units_per_pack)))
 .refine(v=>v.packs.some(p=>!p.inventory_only)&&(v.packs.some(p=>p.inventory_only)?v.packs.every(p=>typeof p.inventory_only==='boolean'):v.packs.every(p=>p.inventory_only===undefined)))
 .refine(v=>v.pricing_mode==='approved_book'?!!v.price_book&&v.packs.every(p=>!p.inventory_only&&!!p.approved_selling_prices&&!p.approved_pack_pricing):v.price_book===undefined&&v.packs.every(p=>p.approved_selling_prices===undefined))
 .refine(v=>{const sale=v.packs.filter(p=>!p.inventory_only);return v.pricing_mode==='organization_tier'?
  sale.every(p=>!!p.approved_pack_pricing)&&new Set(sale.map(p=>p.approved_pack_pricing!.price_event_id)).size===sale.length:
  v.packs.every(p=>p.approved_pack_pricing===undefined);});
export type ProductPublicationSnapshot=z.infer<typeof ProductPublicationSnapshotSchema>;
const visibility=z.enum(['staff_only','customer']);
export const ProductPublicationReviewSchema=z.strictObject({reference:z.string().trim().min(1).max(120).regex(/^[^\x00-\x1f\x7f]+$/),notes:z.string().trim().min(1).max(2000),
 identity_checked:z.literal(true),prices_checked:z.literal(true),compliance_checked:z.literal(true),specification_checked:z.literal(true).optional(),specification_visibility:visibility.optional()})
 .refine(v=>(v.specification_checked!==undefined)===(v.specification_visibility!==undefined));
export const ProductPublicationResultSchema=z.strictObject({owner_tenant_id:z.uuid(),product_id:z.uuid(),publication_event_id:z.uuid(),actor_user_id:z.uuid(),recorded_at:stamp,
 status:z.literal('product_catalog_ready'),product_status:z.literal('active'),public_visible:z.literal(true),snapshot:ProductPublicationSnapshotSchema,
 inventory_changed:z.literal(false),catalog_assigned:z.literal(false),pricing_settings_changed:z.literal(false),replayed:z.boolean(),specification_visibility:visibility.optional()})
 .refine(v=>v.owner_tenant_id===v.snapshot.owner_tenant_id&&v.product_id===v.snapshot.product_id&&
  (v.snapshot.specification!==undefined)===(v.specification_visibility!==undefined));
export const ProductPublicationEventSchema=z.strictObject({id:z.uuid(),owner_tenant_id:z.uuid(),product_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),
 snapshot:ProductPublicationSnapshotSchema,review:ProductPublicationReviewSchema,result:ProductPublicationResultSchema,created_at:stamp})
 .refine(v=>v.id===v.result.publication_event_id&&v.owner_tenant_id===v.result.owner_tenant_id&&v.product_id===v.result.product_id&&v.actor_user_id===v.result.actor_user_id&&v.created_at===v.result.recorded_at&&!v.result.replayed&&
  (v.snapshot.specification!==undefined)===(v.review.specification_checked===true)&&v.result.specification_visibility===v.review.specification_visibility);
export type ProductPublicationState={error?:string;uncertain?:boolean;stale?:boolean;saved?:z.infer<typeof ProductPublicationResultSchema>};
export function parseProductPublicationForm(form:FormData) {
 const names=['ownerTenantId','productId','requestId','snapshot','reference','notes','identityChecked','pricesChecked','complianceChecked','reviewed'];
 const optional=['specificationChecked','specificationVisibility'];
 if([...form.keys()].some(k=>!names.includes(k)&&!optional.includes(k))||names.some(k=>form.getAll(k).length!==1)||optional.some(k=>form.getAll(k).length>1))return null;
 const scope=z.strictObject({owner:z.uuid(),product:z.uuid(),request:z.uuid()}).safeParse({owner:form.get('ownerTenantId'),product:form.get('productId'),request:form.get('requestId')});
 if(!scope.success||['identityChecked','pricesChecked','complianceChecked','reviewed'].some(k=>form.get(k)!=='yes'))return null;
 let value:unknown;try{const raw=form.get('snapshot');if(typeof raw!=='string'||raw.length>16000)return null;value=JSON.parse(raw);}catch{return null;}
 const snapshot=ProductPublicationSnapshotSchema.safeParse(value);if(!snapshot.success)return null;
 if(snapshot.data.specification?optional.some(k=>form.getAll(k).length!==1)||form.get('specificationChecked')!=='yes':optional.some(k=>form.has(k)))return null;
 const review=ProductPublicationReviewSchema.safeParse({reference:form.get('reference'),notes:form.get('notes'),identity_checked:true,prices_checked:true,compliance_checked:true,
  ...(snapshot.data.specification?{specification_checked:true,specification_visibility:form.get('specificationVisibility')}:{})});
 if(!snapshot.success||!review.success||scope.data.owner!==snapshot.data.owner_tenant_id||scope.data.product!==snapshot.data.product_id)return null;
 return {...scope.data,snapshot:snapshot.data,review:review.data};
}
