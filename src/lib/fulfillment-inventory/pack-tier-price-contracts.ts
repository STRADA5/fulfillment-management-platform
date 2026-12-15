import {z} from 'zod';
import {PackSizeSchema,packSku} from './packs';
import {ProductClassificationSchema} from './product-setup-contracts';
import {equalEvidence} from './repack-work-contracts';
const stamp=z.iso.datetime({offset:true}).refine(v=>Number.isFinite(Date.parse(v)));
const count=z.number().int().min(1).max(100000);
export const PackTierPolicySchema=z.strictObject({unit_price_cents:z.number().int().min(1).max(100000000),
 minimum_quantity:count,quantity_increment:count,maximum_quantity:count}).refine(v=>v.minimum_quantity<=v.maximum_quantity);
export const PackTierTermsSchema=z.strictObject({tier_2:PackTierPolicySchema,tier_3:PackTierPolicySchema.nullable()});
export const ModernPackTermsSchema=z.strictObject({retail:PackTierPolicySchema.optional(),tier_2:PackTierPolicySchema.optional(),top_tier:PackTierPolicySchema.optional()})
 .refine(v=>!!v.retail||!!v.tier_2||!!v.top_tier);
export const ApprovedPackPricingSchema=z.union([PackTierTermsSchema.extend({price_event_id:z.uuid()}),ModernPackTermsSchema.safeExtend({price_event_id:z.uuid()})]);
export type PackTierTerms=z.infer<typeof PackTierTermsSchema>;
export const PackTierPriceSnapshotSchema=z.strictObject({owner_tenant_id:z.uuid(),product_id:z.uuid(),variant_id:z.uuid(),
 family_code:z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,31}$/),product_name:z.string().min(1).max(120),variant_name:z.string().min(1).max(200),
 sku:z.string().min(1).max(36),units_per_pack:PackSizeSchema,currency:z.literal('USD'),classification:ProductClassificationSchema,
 requires_age_gate:z.boolean(),compliance_summary:z.string().nullable(),product_status:z.enum(['draft','active']),variant_status:z.enum(['hidden','active']),
 product_visible:z.boolean(),variant_visible:z.boolean(),base_price_cents:z.number().int().min(0).max(2147483647),
 product_updated_at:stamp,variant_updated_at:stamp,pricing_mode:z.literal('organization_tier'),pricing_approved_by:z.uuid(),
 pricing_approval_reference:z.string().min(1),pricing_created_at:stamp}).refine(v=>v.sku===packSku(v.family_code,v.units_per_pack));
export type PackTierPriceSnapshot=z.infer<typeof PackTierPriceSnapshotSchema>;
export const PackTierPriceReviewSchema=z.strictObject({reference:z.string().trim().min(1).max(120).regex(/^[^\x00-\x1f\x7f]+$/),
 notes:z.string().trim().min(1).max(2000),identity_checked:z.literal(true),prices_checked:z.literal(true),package_rules_checked:z.literal(true)});
export const PackTierPriceResultSchema=z.strictObject({owner_tenant_id:z.uuid(),variant_id:z.uuid(),price_event_id:z.uuid(),actor_user_id:z.uuid(),recorded_at:stamp,
 status:z.literal('pack_tier_price_recorded'),snapshot:PackTierPriceSnapshotSchema,terms:PackTierTermsSchema,inventory_changed:z.literal(false),
 catalog_assigned:z.literal(false),pricing_settings_changed:z.literal(false),customer_consumption_supported:z.literal(false),replayed:z.boolean()})
 .refine(v=>v.owner_tenant_id===v.snapshot.owner_tenant_id&&v.variant_id===v.snapshot.variant_id);
export const PackTierPriceEventSchema=z.strictObject({id:z.uuid(),owner_tenant_id:z.uuid(),variant_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),
 snapshot:PackTierPriceSnapshotSchema,terms:PackTierTermsSchema,review:PackTierPriceReviewSchema,result:PackTierPriceResultSchema,created_at:stamp})
 .refine(v=>v.id===v.result.price_event_id&&v.owner_tenant_id===v.result.owner_tenant_id&&v.variant_id===v.result.variant_id&&
  v.actor_user_id===v.result.actor_user_id&&v.created_at===v.result.recorded_at&&!v.result.replayed&&
  equalEvidence(v.snapshot,v.result.snapshot)&&equalEvidence(v.terms,v.result.terms));
export type PackTierPriceState={error?:string;uncertain?:boolean;stale?:boolean;saved?:z.infer<typeof PackTierPriceResultSchema>};
const countText=z.string().regex(/^[1-9]\d{0,5}$/).refine(v=>v.trim()===v).transform(Number).pipe(count);
const priceText=z.string().regex(/^(0|[1-9]\d{0,6})(\.\d{1,2})?$/).refine(v=>v.trim()===v).transform(v=>{
 const [whole,fraction='']=v.split('.');return Number(whole)*100+Number(fraction.padEnd(2,'0'));
}).pipe(z.number().int().min(1).max(100000000));
export function parsePackTierPriceForm(form:FormData) {
 const fields=['ownerTenantId','variantId','requestId','snapshot','tier3Mode','price2','minimum2','increment2','maximum2',
  'price3','minimum3','increment3','maximum3','reference','notes','identityChecked','pricesChecked','packageRulesChecked','reviewed'];
 if([...form.keys()].some(k=>!fields.includes(k)&&!k.startsWith('$ACTION_'))||fields.some(k=>form.getAll(k).length!==1))return null;
 const scope=z.strictObject({owner:z.uuid(),variant:z.uuid(),request:z.uuid()}).safeParse({owner:form.get('ownerTenantId'),variant:form.get('variantId'),request:form.get('requestId')});
 if(!scope.success||['identityChecked','pricesChecked','packageRulesChecked','reviewed'].some(k=>form.get(k)!=='yes'))return null;
 let value:unknown;try{const raw=form.get('snapshot');if(typeof raw!=='string'||raw.length>20000)return null;value=JSON.parse(raw);}catch{return null;}
 const snapshot=PackTierPriceSnapshotSchema.safeParse(value),review=PackTierPriceReviewSchema.safeParse({reference:form.get('reference'),notes:form.get('notes'),identity_checked:true,prices_checked:true,package_rules_checked:true});
 if(!snapshot.success||!review.success||snapshot.data.owner_tenant_id!==scope.data.owner||snapshot.data.variant_id!==scope.data.variant)return null;
 const policy=(tier:string)=>{
  const price=priceText.safeParse(form.get(`price${tier}`)),min=countText.safeParse(form.get(`minimum${tier}`)),inc=countText.safeParse(form.get(`increment${tier}`)),max=countText.safeParse(form.get(`maximum${tier}`));
  return price.success&&min.success&&inc.success&&max.success?{unit_price_cents:price.data,minimum_quantity:min.data,quantity_increment:inc.data,maximum_quantity:max.data}:null;
 };
 const mode=form.get('tier3Mode');if(mode!=='unavailable'&&mode!=='priced')return null;
 if(mode==='unavailable'&&['price3','minimum3','increment3','maximum3'].some(k=>form.get(k)!==''))return null;
 const third=mode==='priced'?policy('3'):null;if(mode==='priced'&&third===null)return null;
 const terms=PackTierTermsSchema.safeParse({tier_2:policy('2'),tier_3:third});
 if(!terms.success)return null;
 return {...scope.data,snapshot:snapshot.data,terms:terms.data,review:review.data};
}
