import 'server-only';
import {z} from 'zod';
import {getCustomerPortalSession} from './data';
import {CustomerOrderIntentPayloadSchema} from './order-intent-contracts';
import {MixedKitOrderReviewSchema,MixedKitOrderRequestReadSchema} from './mixed-kit-order-contracts';
import {equalEvidence} from '../fulfillment-inventory/repack-work-contracts';
import {prepareTaxReview} from '@/lib/fulfillment-tax/review';

const uuid=z.uuid().transform(value=>value.toLowerCase());
const identity=z.strictObject({account_id:uuid,request_id:uuid,actor_user_id:uuid});
type Identity=z.infer<typeof identity>;
type Request=z.infer<typeof MixedKitOrderRequestReadSchema>;
export type MixedKitOrderResult=
 | {status:'not_sent';error:string}
 | {status:'uncertain';error:string}
 | {status:'verified';document:Request};
const uncertain=():MixedKitOrderResult=>({status:'uncertain',error:'Original request outcome is unverified. Keep the same account, actor, review and request key; do not create a replacement on this basis.'});
const notSent=():MixedKitOrderResult=>({status:'not_sent',error:'Current verified identity and exact reviewed inputs are required. No mutation was sent by this attempt; earlier uncertainty remains locked.'});
const same=(a:string,b:string)=>a.toLowerCase()===b.toLowerCase();

// Server-only DAL used by explicit original-request actions/recovery, not by
// general cart selection. No legacy fallback. SQL promotion remains separate.
export async function readMixedKitOrderReview(value:unknown){
 const input=z.strictObject({account_id:uuid,actor_user_id:uuid,input:CustomerOrderIntentPayloadSchema}).safeParse(value);
 if(!input.success)throw Error('Mixed-kit review unavailable.');
 try{
  const {client,user}=await getCustomerPortalSession(input.data.input.portal);
  if(!same(user.id,input.data.actor_user_id))throw Error('Identity changed');
  const response=await client.rpc('review_mixed_kit_order',{p_account:input.data.account_id,p_input:input.data.input});
  const review=MixedKitOrderReviewSchema.safeParse(response.data);
  if(response.error||!review.success||!same(review.data.policy_context.current_context.actor_user_id,user.id)||
   !same(review.data.policy_context.current_context.account_id,input.data.account_id)||!equalEvidence(review.data.input,input.data.input))throw Error('Invalid review');
  return review.data;
 }catch{throw Error('Mixed-kit review unavailable.');}
}

// Tax-review IDs are not order request IDs. The latter is still generated only
// after the shopper reviews and acknowledges the complete returned document.
export async function readMixedKitTaxOrderReview(value:unknown){
 const parsed=z.strictObject({account_id:uuid,actor_user_id:uuid,tax_request_id:uuid,input:CustomerOrderIntentPayloadSchema,
  expected_subtotal:z.number().int().nonnegative().max(2000000000),expected_shipping:z.number().int().nonnegative().max(2000000000)}).safeParse(value);
 if(!parsed.success)throw Error('Mixed-kit tax review unavailable.');const v=parsed.data;
 const {client,user}=await getCustomerPortalSession(v.input.portal);if(!same(user.id,v.actor_user_id))throw Error('Identity changed');
 const tax=await prepareTaxReview(client,{actor:user.id,kind:'supplier',scope:v.account_id,request:v.tax_request_id},{lines:v.input.lines,notes:v.input.notes,portal:v.input.portal});
 if(tax.status==='legacy')return readMixedKitOrderReview({account_id:v.account_id,actor_user_id:v.actor_user_id,input:v.input});
 if(tax.status!=='calculated'||tax.total_cents===null||tax.subtotal_cents!==v.expected_subtotal||tax.shipping_cents!==v.expected_shipping)throw Error('Goods or shipping prices changed.');
 const input={...v.input,expected_total:tax.total_cents},pointer={job_id:tax.job_id,request_id:tax.request_id,source_hash:tax.source_hash,engine:tax.engine};
 const response=await client.rpc('review_mixed_kit_tax_order',{p_account:v.account_id,p_input:input,p_tax:pointer}),review=MixedKitOrderReviewSchema.safeParse(response.data);
 if(response.error||!review.success||!same(review.data.policy_context.current_context.actor_user_id,user.id)||!same(review.data.policy_context.current_context.account_id,v.account_id)||
  !equalEvidence(review.data.input,input)||!equalEvidence(review.data.tax_review,pointer)||review.data.totals.subtotal_cents!==v.expected_subtotal||review.data.totals.shipping_cents!==v.expected_shipping||review.data.totals.tax_cents!==tax.tax_cents||review.data.totals.total_cents!==tax.total_cents)throw Error('Mixed-kit tax review could not be verified.');
 return review.data;
}

async function readOriginal(input:Identity):Promise<Request>{
 // Independently verify the session and saved proof after a write, including a
 // lost/failed write response. Null or a changed session never proves rollback.
 const {client,user}=await getCustomerPortalSession();
 if(!same(user.id,input.actor_user_id))throw Error('Identity changed');
 const response=await client.rpc('read_mixed_kit_order_request',{p_account:input.account_id,p_request:input.request_id});
 const read=MixedKitOrderRequestReadSchema.safeParse(response.data);
 if(response.error||!read.success||!same(read.data.actor_user_id,user.id)||!same(read.data.account_id,input.account_id)||
  !same(read.data.request_id,input.request_id))throw Error('Original proof unavailable');
 return read.data;
}

export async function recoverMixedKitOrder(value:unknown):Promise<MixedKitOrderResult>{
 const input=identity.safeParse(value);if(!input.success)return uncertain();
 try{const document=await readOriginal(input.data);return document.request?{status:'verified',document}:uncertain();}catch{return uncertain();}
}

export async function registerMixedKitOrder(value:unknown):Promise<MixedKitOrderResult>{
 const input=identity.extend({review:MixedKitOrderReviewSchema}).safeParse(value);if(!input.success)return notSent();
 if(!same(input.data.review.policy_context.current_context.actor_user_id,input.data.actor_user_id)||
  !same(input.data.review.policy_context.current_context.account_id,input.data.account_id))return notSent();
 let session:Awaited<ReturnType<typeof getCustomerPortalSession>>;
 try{session=await getCustomerPortalSession();if(!same(session.user.id,input.data.actor_user_id))return notSent();}catch{return notSent();}
 try{await session.client.rpc('register_mixed_kit_order',{p_account:input.data.account_id,p_request:input.data.request_id,p_review:input.data.review});}catch{/* Still inspect the original key. */}
 try{
  const document=await readOriginal(input.data);
  return document.request&&equalEvidence(document.request.review,input.data.review)?{status:'verified',document}:uncertain();
 }catch{return uncertain();}
}

export async function confirmMixedKitOrder(value:unknown):Promise<MixedKitOrderResult>{
 const input=identity.safeParse(value);if(!input.success)return notSent();
 let session:Awaited<ReturnType<typeof getCustomerPortalSession>>;
 try{session=await getCustomerPortalSession();if(!same(session.user.id,input.data.actor_user_id))return notSent();}catch{return notSent();}
 // Confirmation accepts only the durable original reference, not revised lines,
 // prices or shopper policy authority. The database rechecks the saved review.
 try{await session.client.rpc('confirm_mixed_kit_order',{p_account:input.data.account_id,p_request:input.data.request_id});}catch{/* Read-only proof is independent. */}
 try{
  const document=await readOriginal(input.data);
  return document.request?.base_intent.state==='submitted'&&document.request.confirmation?{status:'verified',document}:uncertain();
 }catch{return uncertain();}
}
