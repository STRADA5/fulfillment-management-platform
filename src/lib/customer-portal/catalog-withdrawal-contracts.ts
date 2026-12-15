import {z} from 'zod';
import {PackSizeSchema} from '@/lib/fulfillment-inventory/packs';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
const integer=z.number().int().min(1).max(2147483647),stamp=z.iso.datetime({offset:true}).refine(v=>Number.isFinite(Date.parse(v)));
// These are historical configured terms, NOT a fresh sale-price approval.
const row=z.strictObject({id:z.uuid(),version:integer,active:z.boolean(),unit_price_cents:integer,
 minimum_quantity:integer,quantity_increment:integer,maximum_quantity:integer,price_tiers:z.json(),pack_price_event_id:z.uuid().nullable()});
const terms=row.omit({id:true,version:true,active:true,pack_price_event_id:true});
export function withdrawalTerms(catalog:z.infer<typeof row>) {
 const {unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity,price_tiers}=catalog;
 return {unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity,price_tiers};
}
export const BuyerCatalogWithdrawalReviewSchema=z.strictObject({preview_only:z.literal(true),inventory_changed:z.literal(false),catalog_saved:z.literal(false),owner_tenant_id:z.uuid(),
 account:z.strictObject({id:z.uuid(),name:z.string().min(1),commercial_version:integer,active:z.boolean(),fulfillment_location_id:z.uuid().nullable()}),
 product:z.strictObject({id:z.uuid(),name:z.string().min(1),family_code:z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,31}$/)}),
 pack:z.strictObject({variant_id:z.uuid(),sku:z.string().max(36),units_per_pack:PackSizeSchema,inventory_only:z.boolean()}),
 lot:z.strictObject({batch_id:z.uuid(),lot_number:z.string().min(1)}),existing_catalog:row,
}).refine(v=>v.pack.sku===v.product.family_code+(v.pack.units_per_pack===1?'-S1':'-K'+v.pack.units_per_pack));
export const BuyerCatalogWithdrawalAttestationSchema=z.strictObject({reference:z.string().min(1).max(120).regex(/^[^\x00-\x1f\x7f]+$/).refine(v=>v.trim()===v),
 notes:z.string().min(1).max(2000).refine(v=>v.trim()===v),offering_checked:z.literal(true),effect_checked:z.literal(true)});
export const BuyerCatalogWithdrawalResultSchema=z.strictObject({owner_tenant_id:z.uuid(),account_id:z.uuid(),variant_id:z.uuid(),batch_id:z.uuid(),
 catalog_event_id:z.uuid(),catalog_id:z.uuid(),catalog_version:integer,audit_id:z.uuid(),actor_user_id:z.uuid(),recorded_at:stamp,
 status:z.literal('buyer_catalog_withdrawn'),catalog_saved:z.literal(true),operation:z.literal('withdrawn'),snapshot:BuyerCatalogWithdrawalReviewSchema,
 terms,catalog:row,inventory_changed:z.literal(false),pricing_settings_changed:z.literal(false),source_changed:z.literal(false),payment_changed:z.literal(false),
 orders_changed:z.literal(false),reservations_changed:z.literal(false),replayed:z.boolean()})
 .refine(v=>v.owner_tenant_id===v.snapshot.owner_tenant_id&&v.account_id===v.snapshot.account.id&&v.variant_id===v.snapshot.pack.variant_id&&v.batch_id===v.snapshot.lot.batch_id&&
  v.catalog_id===v.catalog.id&&v.catalog_version===v.catalog.version&&v.snapshot.existing_catalog.active&&
  v.catalog.version===v.snapshot.existing_catalog.version+1&&equalEvidence(v.catalog,{...v.snapshot.existing_catalog,active:false,version:v.catalog.version})&&
  equalEvidence(v.terms,withdrawalTerms(v.snapshot.existing_catalog)));
export const BuyerCatalogWithdrawalEventSchema=z.strictObject({id:z.uuid(),owner_tenant_id:z.uuid(),account_id:z.uuid(),variant_id:z.uuid(),batch_id:z.uuid(),
 catalog_id:z.uuid(),catalog_version:integer,audit_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),snapshot:BuyerCatalogWithdrawalReviewSchema,
 terms,review:BuyerCatalogWithdrawalAttestationSchema,result:BuyerCatalogWithdrawalResultSchema,created_at:stamp})
 .refine(v=>v.id===v.result.catalog_event_id&&v.owner_tenant_id===v.result.owner_tenant_id&&v.account_id===v.result.account_id&&v.variant_id===v.result.variant_id&&
  v.batch_id===v.result.batch_id&&v.catalog_id===v.result.catalog_id&&v.catalog_version===v.result.catalog_version&&v.audit_id===v.result.audit_id&&
  v.actor_user_id===v.result.actor_user_id&&v.created_at===v.result.recorded_at&&!v.result.replayed&&equalEvidence(v.snapshot,v.result.snapshot)&&equalEvidence(v.terms,v.result.terms));
export type BuyerCatalogWithdrawalReview=z.infer<typeof BuyerCatalogWithdrawalReviewSchema>;
export type BuyerCatalogWithdrawalResult=z.infer<typeof BuyerCatalogWithdrawalResultSchema>;
export type BuyerCatalogWithdrawalState={error?:string;uncertain?:boolean;stale?:boolean;saved?:BuyerCatalogWithdrawalResult};
export const BuyerCatalogOfferingIndexSchema=z.strictObject({owner_tenant_id:z.uuid(),preview_only:z.literal(true),inventory_changed:z.literal(false),catalog_saved:z.literal(false),
 items:z.array(z.strictObject({catalog_id:z.uuid(),account_id:z.uuid(),account_name:z.string().min(1),account_active:z.boolean(),variant_id:z.uuid(),product_name:z.string().min(1),
  sku:z.string().min(1).max(36),units_per_pack:PackSizeSchema,batch_id:z.uuid(),lot_number:z.string().min(1),active:z.boolean(),version:integer})).max(50),next_cursor:z.uuid().nullable()})
 .refine(v=>v.items.every((item,i)=>i===0||v.items[i-1].catalog_id.toLowerCase()<item.catalog_id.toLowerCase())&&
  (v.next_cursor===null||(v.items.length===50&&v.next_cursor===v.items[49].catalog_id)));
export function retainCatalogWithdrawalUncertainty(previous:BuyerCatalogWithdrawalState,next:BuyerCatalogWithdrawalState):BuyerCatalogWithdrawalState {
 return previous.uncertain&&!next.saved?{...next,uncertain:true,stale:false,...(next.stale?{error:'The latest retry found changed or busy details, but the original withdrawal is still unverified. Keep the original review and retry key; do not reload or start another withdrawal.'}:{})}:next;
}
export function parseBuyerCatalogWithdrawalForm(form:FormData) {
 const names=['ownerTenantId','accountId','variantId','batchId','requestId','snapshot','reference','notes','offeringChecked','effectChecked','reviewed'];
 if([...form.keys()].some(n=>!names.includes(n)&&!n.startsWith('$ACTION_'))||names.some(n=>form.getAll(n).length!==1))return null;
 const scope=z.strictObject({owner:z.uuid(),account:z.uuid(),variant:z.uuid(),batch:z.uuid(),request:z.uuid()}).safeParse({owner:form.get('ownerTenantId'),account:form.get('accountId'),variant:form.get('variantId'),batch:form.get('batchId'),request:form.get('requestId')});
 const raw=form.get('snapshot');if(!scope.success||typeof raw!=='string'||raw.length>30000||['offeringChecked','effectChecked','reviewed'].some(n=>form.get(n)!=='yes'))return null;
 let value:unknown;try{value=JSON.parse(raw);}catch{return null;}
 const text=(n:string)=>{const v=form.get(n);return typeof v==='string'?v.trim():v;};
 const snapshot=BuyerCatalogWithdrawalReviewSchema.safeParse(value),review=BuyerCatalogWithdrawalAttestationSchema.safeParse({reference:text('reference'),notes:text('notes'),offering_checked:true,effect_checked:true});
 if(!snapshot.success||!review.success||!snapshot.data.existing_catalog.active||scope.data.owner!==snapshot.data.owner_tenant_id||scope.data.account!==snapshot.data.account.id||
  scope.data.variant!==snapshot.data.pack.variant_id||scope.data.batch!==snapshot.data.lot.batch_id)return null;
 return {...scope.data,snapshot:snapshot.data,review:review.data};
}
