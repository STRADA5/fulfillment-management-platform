import {z} from 'zod';
import {ProductSpecificationSchema} from './product-setup-contracts';
import {equalEvidence} from './repack-work-contracts';
const uuid=z.uuid(),same=(a:string,b:string)=>a.toLowerCase()===b.toLowerCase();
const stamp=z.iso.datetime({precision:6}).regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/).refine(v=>!v.startsWith('0000-'));
export const DraftSpecificationSnapshotSchema=z.strictObject({
 owner_tenant_id:uuid,product_id:uuid,name:z.string().min(1).max(120),family_code:z.string().regex(/^[A-Z0-9][A-Z0-9._-]{0,31}$/),
 product_updated_at:stamp,version:z.number().int().min(0).max(2147483647),revision_id:uuid.nullable(),specification:ProductSpecificationSchema.nullable(),
}).refine(v=>(v.version===0)===(v.revision_id===null)).refine(v=>v.version===0||v.specification!==null);
export type DraftSpecificationSnapshot=z.infer<typeof DraftSpecificationSnapshotSchema>;
export const SpecificationCorrectionReviewSchema=z.strictObject({
 reference:z.string().trim().min(1).max(120).regex(/^[^\x00-\x1f\x7f]+$/),reason:z.string().trim().min(1).max(2000),
 identity_unchanged:z.literal(true),complete_checked:z.literal(true),
});
export const SpecificationCorrectionResultSchema=z.strictObject({
 status:z.literal('draft_specification_corrected'),owner_tenant_id:uuid,product_id:uuid,revision_id:uuid,revision_number:z.number().int().min(1).max(2147483647),
 previous_revision_id:uuid.nullable(),actor_user_id:uuid,request_id:uuid,audit_id:uuid,recorded_at:stamp,
 before_snapshot:DraftSpecificationSnapshotSchema,specification:ProductSpecificationSchema,review:SpecificationCorrectionReviewSchema,
 inventory_changed:z.literal(false),publication_changed:z.literal(false),pricing_changed:z.literal(false),replayed:z.boolean(),
}).refine(v=>same(v.owner_tenant_id,v.before_snapshot.owner_tenant_id)&&same(v.product_id,v.before_snapshot.product_id)&&
 v.revision_number===v.before_snapshot.version+1&&v.previous_revision_id===v.before_snapshot.revision_id&&!equalEvidence(v.before_snapshot.specification,v.specification));
export const SpecificationCorrectionEventSchema=z.strictObject({
 id:uuid,owner_tenant_id:uuid,product_id:uuid,actor_user_id:uuid,request_id:uuid,revision_number:z.number().int().positive(),previous_revision_id:uuid.nullable(),
 before_snapshot:DraftSpecificationSnapshotSchema,specification:ProductSpecificationSchema,review:SpecificationCorrectionReviewSchema,audit_id:uuid,
 result:SpecificationCorrectionResultSchema,created_at:stamp,
}).refine(v=>{const r=v.result;return !r.replayed&&v.id===r.revision_id&&v.owner_tenant_id===r.owner_tenant_id&&v.product_id===r.product_id&&
 v.actor_user_id===r.actor_user_id&&v.request_id===r.request_id&&v.revision_number===r.revision_number&&v.previous_revision_id===r.previous_revision_id&&
 v.audit_id===r.audit_id&&v.created_at===r.recorded_at&&equalEvidence(v.before_snapshot,r.before_snapshot)&&equalEvidence(v.specification,r.specification)&&equalEvidence(v.review,r.review);});
export const SpecificationCorrectionReadSchema=z.strictObject({owner_tenant_id:uuid,product_id:uuid,actor_user_id:uuid,request_id:uuid,read_only:z.literal(true),event:SpecificationCorrectionEventSchema.nullable()})
 .refine(v=>!v.event||(same(v.owner_tenant_id,v.event.owner_tenant_id)&&same(v.product_id,v.event.product_id)&&same(v.actor_user_id,v.event.actor_user_id)&&same(v.request_id,v.event.request_id)));
export type SpecificationCorrectionResult=z.infer<typeof SpecificationCorrectionResultSchema>;
export type SpecificationCorrectionState={error?:string;uncertain?:boolean;stale?:boolean;saved?:SpecificationCorrectionResult};
export function parseSpecificationCorrectionForm(form:FormData){
 const required=['ownerTenantId','productId','actorId','requestId','snapshot','specificationText','specificationReference','reference','reason','identityUnchanged','completeChecked','reviewed'];
 if([...form.keys()].some(k=>!required.includes(k))||required.some(k=>form.getAll(k).length!==1||typeof form.get(k)!=='string')||
  ['identityUnchanged','completeChecked','reviewed'].some(k=>form.get(k)!=='yes'))return null;
 const scope=z.strictObject({owner:uuid,product:uuid,actor:uuid,request:uuid}).safeParse({owner:form.get('ownerTenantId'),product:form.get('productId'),actor:form.get('actorId'),request:form.get('requestId')});
 let value:unknown;try{const raw=form.get('snapshot');if(typeof raw!=='string'||raw.length>12000)return null;value=JSON.parse(raw);}catch{return null;}
 const snapshot=DraftSpecificationSnapshotSchema.safeParse(value),source=form.get('specificationReference'),specification=ProductSpecificationSchema.safeParse({text:form.get('specificationText'),...(source!==''?{source_reference:source}:{})});
 const review=SpecificationCorrectionReviewSchema.safeParse({reference:form.get('reference'),reason:form.get('reason'),identity_unchanged:true,complete_checked:true});
 if(!scope.success||!snapshot.success||!specification.success||!review.success||!same(scope.data.owner,snapshot.data.owner_tenant_id)||!same(scope.data.product,snapshot.data.product_id)||
  snapshot.data.version===2147483647||equalEvidence(snapshot.data.specification,specification.data))return null;
 return {...scope.data,snapshot:snapshot.data,specification:specification.data,review:review.data};
}
export function parseSpecificationCorrectionLookup(value:unknown){return z.strictObject({owner:uuid,product:uuid,actor:uuid,request:uuid}).safeParse(value);}
const summary=z.strictObject({revision_id:uuid,request_id:uuid,revision_number:z.number().int().min(1).max(2147483647),recorded_at:stamp,reference:z.string().min(1).max(120)});
export const SpecificationCorrectionIndexSchema=z.strictObject({owner_tenant_id:uuid,product_id:uuid,actor_user_id:uuid,read_only:z.literal(true),items:z.array(summary).max(50),next_cursor:z.number().int().min(1).max(2147483647).nullable()})
 .refine(v=>new Set(v.items.map(i=>i.request_id.toLowerCase())).size===v.items.length&&new Set(v.items.map(i=>i.revision_id.toLowerCase())).size===v.items.length&&
  v.items.every((i,n)=>n===0||i.revision_number<v.items[n-1].revision_number)&&(v.next_cursor===null||(v.items.length===50&&v.next_cursor===v.items[49].revision_number)));
export function parseSpecificationCorrectionQuery(value:unknown){
 const p=z.strictObject({client:uuid,product:uuid,request:uuid.optional(),history:z.literal('yes').optional(),beforeVersion:z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().int().min(1).max(2147483647)).optional()}).safeParse(value);
 return p.success&&!(p.data.request!==undefined&&(p.data.beforeVersion!==undefined||p.data.history!==undefined))?p.data:null;
}
export const specificationCorrectionUrl=(owner:string,product:string,request?:string)=>`/fulfillment/products/specification?${new URLSearchParams({client:owner,product,...(request?{request}:{})})}`;
export function retainSpecificationCorrectionUncertainty(previous:SpecificationCorrectionState,next:SpecificationCorrectionState):SpecificationCorrectionState{return previous.uncertain&&!next.saved?{...next,uncertain:true,stale:false}:next;}
