import {z} from 'zod';
import {BuyerCatalogReviewSchema,BuyerCatalogRowSchema,type BuyerCatalogReview} from './catalog-review-contracts';
import {PackTierPolicySchema} from '@/lib/fulfillment-inventory/pack-tier-price-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
const stamp=z.iso.datetime({offset:true}).refine(value=>Number.isFinite(Date.parse(value)));
const count=z.number().int().min(1).max(100000),price=z.number().int().min(1).max(100000000);
export const BuyerCatalogTermsSchema=PackTierPolicySchema.safeExtend({price_tiers:z.array(z.strictObject({minimum_quantity:count,unit_price_cents:price})).max(20)})
 .refine(value=>{
  let threshold=0,amount=value.unit_price_cents;
  for(const tier of value.price_tiers){const first=value.minimum_quantity+Math.max(0,Math.ceil((tier.minimum_quantity-value.minimum_quantity)/value.quantity_increment))*value.quantity_increment;
   if(tier.minimum_quantity<=threshold||tier.unit_price_cents>amount||first>value.maximum_quantity)return false;
   threshold=tier.minimum_quantity;amount=tier.unit_price_cents;
  }return true;
 });
export type BuyerCatalogTerms=z.infer<typeof BuyerCatalogTermsSchema>;
export function catalogTermsMatchReview(snapshot:BuyerCatalogReview,terms:BuyerCatalogTerms) {
 if(snapshot.pricing.mode==='standard')return true;
 const approved=snapshot.pricing.approved_pack_terms;
 return !!approved&&terms.price_tiers.length===0&&terms.unit_price_cents===approved.unit_price_cents&&
  terms.minimum_quantity===approved.minimum_quantity&&terms.quantity_increment===approved.quantity_increment&&terms.maximum_quantity===approved.maximum_quantity;
}
export const BuyerCatalogConfirmationReviewSchema=z.strictObject({reference:z.string().min(1).max(120).regex(/^[^\x00-\x1f\x7f]+$/).refine(value=>value.trim()===value),notes:z.string().min(1).max(2000).refine(value=>value.trim()===value),
 account_source_checked:z.literal(true),pack_lot_checked:z.literal(true),prices_checked:z.literal(true)});
export const BuyerCatalogConfirmationResultSchema=z.strictObject({owner_tenant_id:z.uuid(),account_id:z.uuid(),variant_id:z.uuid(),batch_id:z.uuid(),
 catalog_event_id:z.uuid(),catalog_id:z.uuid(),catalog_version:z.number().int().min(1).max(2147483647),audit_id:z.uuid(),actor_user_id:z.uuid(),recorded_at:stamp,
 status:z.literal('buyer_catalog_saved'),catalog_saved:z.literal(true),operation:z.enum(['created','updated']),snapshot:BuyerCatalogReviewSchema,
 terms:BuyerCatalogTermsSchema,catalog:BuyerCatalogRowSchema,inventory_changed:z.literal(false),pricing_settings_changed:z.literal(false),
 source_changed:z.literal(false),payment_changed:z.literal(false),replayed:z.boolean()})
 .refine(value=>value.owner_tenant_id===value.snapshot.owner_tenant_id&&value.account_id===value.snapshot.account.id&&
  value.variant_id===value.snapshot.pack.variant_id&&value.batch_id===value.snapshot.lot.batch_id&&value.catalog_id===value.catalog.id&&
  value.catalog_version===value.catalog.version&&value.catalog.version===(value.snapshot.existing_catalog?.version??0)+1&&value.catalog.active&&
  value.operation===(value.snapshot.existing_catalog?'updated':'created')&&(!value.snapshot.existing_catalog||value.catalog.id===value.snapshot.existing_catalog.id)&&
  equalEvidence(value.terms,{unit_price_cents:value.catalog.unit_price_cents,minimum_quantity:value.catalog.minimum_quantity,quantity_increment:value.catalog.quantity_increment,
   maximum_quantity:value.catalog.maximum_quantity,price_tiers:value.catalog.price_tiers})&&catalogTermsMatchReview(value.snapshot,value.terms)&&
  value.catalog.pack_price_event_id===(value.snapshot.pricing.mode==='organization_tier'?value.snapshot.pricing.approved_pack_terms?.price_event_id:null));
export type BuyerCatalogConfirmationResult=z.infer<typeof BuyerCatalogConfirmationResultSchema>;
export const BuyerCatalogConfirmationEventSchema=z.strictObject({id:z.uuid(),owner_tenant_id:z.uuid(),account_id:z.uuid(),variant_id:z.uuid(),batch_id:z.uuid(),
 catalog_id:z.uuid(),catalog_version:z.number().int().min(1).max(2147483647),audit_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),
 snapshot:BuyerCatalogReviewSchema,terms:BuyerCatalogTermsSchema,review:BuyerCatalogConfirmationReviewSchema,result:BuyerCatalogConfirmationResultSchema,created_at:stamp})
 .refine(value=>value.id===value.result.catalog_event_id&&value.owner_tenant_id===value.result.owner_tenant_id&&value.account_id===value.result.account_id&&
  value.variant_id===value.result.variant_id&&value.batch_id===value.result.batch_id&&value.catalog_id===value.result.catalog_id&&value.catalog_version===value.result.catalog_version&&
  value.audit_id===value.result.audit_id&&value.actor_user_id===value.result.actor_user_id&&value.created_at===value.result.recorded_at&&!value.result.replayed&&
  equalEvidence(value.snapshot,value.result.snapshot)&&equalEvidence(value.terms,value.result.terms));
export type BuyerCatalogConfirmationState={error?:string;uncertain?:boolean;stale?:boolean;saved?:BuyerCatalogConfirmationResult};
export function retainCatalogConfirmationUncertainty(previous:BuyerCatalogConfirmationState,next:BuyerCatalogConfirmationState):BuyerCatalogConfirmationState {
 // A later stale/denied retry does not prove the original request rolled back.
 // Never offer a fresh-key reload while its saved outcome is still unknown.
 return previous.uncertain&&!next.saved?{...next,uncertain:true,stale:false,...(next.stale?{
  error:'The latest retry found changed or busy details, but the original save is still unverified. Keep the original review and retry key; do not reload or start another save.'
 }:{} )}:next;
}
export function parseBuyerCatalogConfirmationForm(form:FormData) {
 const names=['ownerTenantId','accountId','variantId','batchId','requestId','snapshot','terms','reference','notes','accountSourceChecked','packLotChecked','pricesChecked','reviewed'];
 if([...form.keys()].some(name=>!names.includes(name)&&!name.startsWith('$ACTION_'))||names.some(name=>form.getAll(name).length!==1))return null;
 const scope=z.strictObject({owner:z.uuid(),account:z.uuid(),variant:z.uuid(),batch:z.uuid(),request:z.uuid()}).safeParse({owner:form.get('ownerTenantId'),account:form.get('accountId'),variant:form.get('variantId'),batch:form.get('batchId'),request:form.get('requestId')});
 if(!scope.success||['accountSourceChecked','packLotChecked','pricesChecked','reviewed'].some(name=>form.get(name)!=='yes'))return null;
 const rawSnapshot=form.get('snapshot'),rawTerms=form.get('terms');
 if(typeof rawSnapshot!=='string'||rawSnapshot.length>30000||typeof rawTerms!=='string'||rawTerms.length>8000)return null;
 let snapshotValue:unknown,termsValue:unknown;try{snapshotValue=JSON.parse(rawSnapshot);termsValue=JSON.parse(rawTerms);}catch{return null;}
 const text=(name:string)=>{const value=form.get(name);return typeof value==='string'?value.trim():value;};
 const snapshot=BuyerCatalogReviewSchema.safeParse(snapshotValue),terms=BuyerCatalogTermsSchema.safeParse(termsValue),
  review=BuyerCatalogConfirmationReviewSchema.safeParse({reference:text('reference'),notes:text('notes'),account_source_checked:true,pack_lot_checked:true,prices_checked:true});
 if(!snapshot.success||!terms.success||!review.success||scope.data.owner!==snapshot.data.owner_tenant_id||scope.data.account!==snapshot.data.account.id||
  scope.data.variant!==snapshot.data.pack.variant_id||scope.data.batch!==snapshot.data.lot.batch_id||!catalogTermsMatchReview(snapshot.data,terms.data))return null;
 return {...scope.data,snapshot:snapshot.data,terms:terms.data,review:review.data};
}
