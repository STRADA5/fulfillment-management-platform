import {z} from 'zod';
import {MixedKitCartDiscoverySchema,MixedKitCartContextSchema,MixedKitCartItemSchema,type MixedKitCartDiscovery} from './mixed-kit-cart-contracts';
import {MixedKitOrderReviewSchema,type MixedKitOrderReview} from './mixed-kit-order-contracts';
import {MixedKitRequestedLinesSchema} from './mixed-kit-minimum';
import {MixedKitRequestScopeSchema,type MixedKitRequestScope} from './mixed-kit-request-contracts';
import {CustomerOrderIntentPayloadSchema} from './order-intent-contracts';
import {customerTotals} from './pricing';
import {equalEvidence} from '../fulfillment-inventory/repack-work-contracts';
import {encodeMixedKitOriginalTransport,decodeMixedKitOriginalTransport,type EncodedMixedKitOriginal} from './mixed-kit-original-transport';

type Page=Extract<MixedKitCartDiscovery,{status:'mixed_cart_context'}>;
const uuid=z.uuid().transform(v=>v.toLowerCase());
const draft=z.strictObject({pages:z.array(MixedKitCartDiscoverySchema).min(1),
 selection:z.array(z.strictObject({catalog_id:uuid,quantity:z.number().int().min(1).max(100000)})).min(1).max(50),
 notes:z.string().max(500)});
export type MixedKitCartDraft=z.input<typeof draft>;
export type MixedKitCartReviewState={review?:MixedKitOrderReview;error?:string;transport_unavailable?:true};
type Context=z.infer<typeof MixedKitCartContextSchema>;
const quantity=z.number().int().min(1).max(100000);
const selected=z.strictObject({transport:z.literal('selected_packages_v1'),context:MixedKitCartContextSchema,
 items:z.array(MixedKitCartItemSchema.extend({quantity})).min(1).max(50),notes:z.string().max(500)});
type Selected=z.infer<typeof selected>;
type Prepared={status:'reviewable';read_only:true;order_ready:false;page:Context;
 scope:{account_id:string;actor_user_id:string};input:z.infer<typeof CustomerOrderIntentPayloadSchema>;
 items:(Page['catalog'][number]&{quantity:number})[]};

// Discovery snapshots are displayed evidence, NEVER authorization. A subsequent
// current database review must independently resolve the latest account policy,
// package terms, quality, stock and authority. Pages cannot mix contexts.
function selectedEvidence(value:unknown):Selected|null{
 const p=draft.safeParse(value);if(!p.success)return null;
 const first=p.data.pages[0];if(first.status!=='mixed_cart_context'||first.after!==null)return null;
 const offerings:Page['catalog']=[],ids=new Set<string>(),pairs=new Set<string>();let cursor:string|null=null;
 for(let n=0;n<p.data.pages.length;n++){
  const page=p.data.pages[n];
  if(page.status!=='mixed_cart_context'||page.after!==cursor||n>0&&cursor===null||page.account_id!==first.account_id||page.actor_user_id!==first.actor_user_id||
   !equalEvidence(page.record,first.record)||!equalEvidence(page.portal,first.portal)||!equalEvidence(page.account,first.account))return null;
  for(const item of page.catalog){
   const id=item.id.toLowerCase(),pair=`${item.variant_id.toLowerCase()}/${item.batch_id.toLowerCase()}`;
   if(ids.has(id)||pairs.has(pair))return null;ids.add(id);pairs.add(pair);offerings.push(item);
  }
  cursor=page.next_cursor;
 }
 const items:Prepared['items']=[],chosen=new Set<string>();
 for(const line of p.data.selection){
  const item=offerings.find(it=>it.id.toLowerCase()===line.catalog_id);
  if(!item||chosen.has(line.catalog_id)||line.quantity>Math.min(item.maximum_quantity,item.quantity_available))return null;
  chosen.add(line.catalog_id);items.push({...item,quantity:line.quantity});
 }
 const {account_id,actor_user_id,read_only,order_ready,package_scope,portal,account,record}=first;
 return {transport:'selected_packages_v1',context:{account_id,actor_user_id,read_only,order_ready,package_scope,portal,account,record},items,notes:p.data.notes};
}
function prepareSelectedEvidence(value:unknown):Prepared|{status:'invalid'}|{status:'below_minimum';additional_kits_needed:number}{
 const p=selected.safeParse(value);if(!p.success)return {status:'invalid'};
 const first=p.data.context,items=p.data.items,ids=new Set<string>();
 for(const item of items){
  const id=item.id.toLowerCase();if(ids.has(id)||item.quantity>Math.min(item.maximum_quantity,item.quantity_available))return {status:'invalid'};ids.add(id);
 }
 // Canonical database line ordering; one selected lot per variant, including
 // variants whose separate lot choices arrived on different discovery pages.
 items.sort((a,b)=>a.variant_id.toLowerCase().localeCompare(b.variant_id.toLowerCase())||a.batch_id.toLowerCase().localeCompare(b.batch_id.toLowerCase()));
 const lines=MixedKitRequestedLinesSchema.safeParse(items.map(it=>({variant_id:it.variant_id,batch_id:it.batch_id,quantity:it.quantity})));
 if(!lines.success)return {status:'invalid'};
 const kits=items.reduce((sum,it)=>sum+it.quantity,0);
 const minimum=first.record.policy.minimum_total_kits;
 if(kits<minimum)return {status:'below_minimum',additional_kits_needed:minimum-kits};
 const subtotal=items.reduce((sum,it)=>sum+it.unit_price_cents*it.quantity,0);
 const total=customerTotals(subtotal,first.account.shipping_cents,first.account.tax_basis_points);
 if(!Object.values(total).every(Number.isSafeInteger)||total.total>2000000000)return {status:'invalid'};
 const input=CustomerOrderIntentPayloadSchema.safeParse({lines:lines.data,expected_total:total.total,notes:p.data.notes.trim()||null,portal:first.portal.slug});
 if(!input.success)return {status:'invalid'};
 return {status:'reviewable',read_only:true,order_ready:false,page:first,scope:{account_id:first.account_id,actor_user_id:first.actor_user_id},input:input.data,items};
}
export function prepareMixedKitCartDraft(value:unknown){return prepareSelectedEvidence(selectedEvidence(value));}

export function checkedMixedKitCartReview(value:unknown,prepared:Prepared):MixedKitOrderReview|null{
 const p=MixedKitOrderReviewSchema.safeParse(value);if(!p.success)return null;const v=p.data,c=v.policy_context.current_context;
 const sameInput=v.tax_review?equalEvidence({...v.input,expected_total:prepared.input.expected_total},prepared.input):equalEvidence(v.input,prepared.input);
 if(c.account_id!==prepared.scope.account_id||c.actor_user_id!==prepared.scope.actor_user_id||!sameInput||
  !equalEvidence(v.policy_context.record,prepared.page.record)||!equalEvidence(c.context,prepared.page.record.binding.context)||
  !equalEvidence(c.dependencies,prepared.page.record.binding.dependencies))return null;
 const expected=prepared.items.map(({id,catalog_version,variant_id,batch_id,quantity,product_id,units_per_pack,pack_price_event_id,unit_price_cents,
  minimum_quantity,quantity_increment,maximum_quantity,product_name,variant_name,sku,customer_specification})=>({catalog_id:id,catalog_version,variant_id,batch_id,quantity,
   product_id,units_per_pack,pack_price_event_id,unit_price_cents,minimum_quantity,quantity_increment,maximum_quantity,product_name,variant_name,sku,
   ...(customer_specification?{customer_specification}:{})}));
 const totals=customerTotals(v.totals.subtotal_cents,prepared.page.account.shipping_cents,prepared.page.account.tax_basis_points);
 return equalEvidence(v.items,expected)&&v.totals.shipping_cents===totals.shipping&&
  (v.tax_review?v.totals.total_cents===v.totals.subtotal_cents+v.totals.shipping_cents+v.totals.tax_cents:v.totals.tax_cents===totals.tax&&v.totals.total_cents===totals.total)?v:null;
}

// Reject duplicate fields even inside JSON (including escaped aliases), files,
// extras and oversized payloads before parsing rich reviewed evidence. This is
// an action transport bound, not a maximum order value/quantity/catalog size.
const formCharacterLimit=250000;
function json(form:unknown,names:string[],key:string):unknown{
 if(!(form instanceof FormData)||[...form.keys()].some(k=>!names.includes(k)&&!k.startsWith('$ACTION_'))||
  names.some(k=>form.getAll(k).length!==1||typeof form.get(k)!=='string'))throw Error('Invalid form');
 const raw=form.get(key) as string;if(raw.length>formCharacterLimit)throw Error('Oversized form');
 const value:unknown=JSON.parse(raw),stack:{object:boolean;key:boolean;keys:Set<string>}[]=[];
 for(const [token]of raw.matchAll(/"(?:\\[\s\S]|[^"\\])*"|[{}\[\]:,]/g)){
  if(token==='{'||token==='[')stack.push({object:token==='{',key:token==='{',keys:new Set()});
  else if(token==='}'||token===']')stack.pop();
  else if(token===','){if(stack.at(-1)?.object)stack.at(-1)!.key=true;}
  else if(token.startsWith('"')&&stack.at(-1)?.object&&stack.at(-1)!.key){const frame=stack.at(-1)!,name=JSON.parse(token) as string;
   if(frame.keys.has(name))throw Error('Duplicate field');frame.keys.add(name);frame.key=false;}
 }
 return value;
}
export function parseMixedKitCartReviewForm(form:unknown){
 try{
  const value=json(form,['draft'],'draft');
  // An explicitly tagged transport is never retried as a different shape.
  return value&&typeof value==='object'&&'transport' in value?prepareSelectedEvidence(value):prepareMixedKitCartDraft(value);
 }catch{return {status:'invalid' as const};}
}
export function mixedKitCartReviewForm(value:MixedKitCartDraft,taxReviewId?:string){
 // Validate ALL loaded pages before pruning display evidence. The complete
 // reviewed model is never pruned; fresh lock chooses its lossless wire once.
 // Already-frozen original forms are never rebuilt here.
 const form=new FormData();form.set('draft',JSON.stringify(selectedEvidence(value)));if(taxReviewId!==undefined)form.set('taxReviewId',z.uuid().parse(taxReviewId));return form;
}
// Pure preflight BEFORE generating/pinning a new request UUID. This checks
// transport only, not current authority or permission to register an order.
// Never call it to rewrite, replace or reconstruct an already frozen original.
export function preflightMixedKitRegistration(scope:unknown,value:unknown):EncodedMixedKitOriginal{
 try{
  const s=MixedKitRequestScopeSchema.omit({request_id:true}).safeParse(scope),r=MixedKitOrderReviewSchema.safeParse(value);
  if(!s.success||!r.success||r.data.policy_context.current_context.account_id!==s.data.account_id||
   r.data.policy_context.current_context.actor_user_id!==s.data.actor_user_id)return {status:'invalid'};
  return encodeMixedKitOriginalTransport(value);
 }catch{return {status:'invalid'};}
}
export function parseMixedKitRegistrationForm(form:unknown):{scope:MixedKitRequestScope;review:MixedKitOrderReview}|null{
 try{
  json(form,['accountId','actorId','requestId','review','originalReviewed','paymentPending','save'],'review');const f=form as FormData;
  if(['originalReviewed','paymentPending','save'].some(k=>f.get(k)!=='yes'))return null;
  const scope=MixedKitRequestScopeSchema.safeParse({account_id:f.get('accountId'),actor_user_id:f.get('actorId'),request_id:f.get('requestId')}),decoded=decodeMixedKitOriginalTransport(f.get('review'));
  if(!scope.success||decoded.status!=='ready'||decoded.review.policy_context.current_context.account_id!==scope.data.account_id||
   decoded.review.policy_context.current_context.actor_user_id!==scope.data.actor_user_id)return null;
  return {scope:scope.data,review:decoded.review};
 }catch{return null;}
}
export function mixedKitRegistrationForm(scope:MixedKitRequestScope,review:MixedKitOrderReview){
 const form=new FormData();form.set('accountId',scope.account_id);form.set('actorId',scope.actor_user_id);form.set('requestId',scope.request_id);form.set('review',JSON.stringify(review));
 for(const key of ['originalReviewed','paymentPending','save'])form.set(key,'yes');return form;
}
// Fresh lock only: use the already-preflighted exact wire, never encode again.
// The old builder above remains byte-for-byte legacy; existing frozen forms
// are sent as-is and never pass through this preparation path on retry/reload.
export function mixedKitFreshRegistrationForm(scope:MixedKitRequestScope,review:MixedKitOrderReview,serializedTransport:string){
 const decoded=decodeMixedKitOriginalTransport(serializedTransport);
 if(decoded.status!=='ready'||decoded.serialized_review!==JSON.stringify(review))throw Error('Exact complete original transport required');
 const form=mixedKitRegistrationForm(scope,review);form.set('review',serializedTransport);
 if(!parseMixedKitRegistrationForm(form))throw Error('Exact original scope required');return form;
}
