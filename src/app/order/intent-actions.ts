'use server';
import {z} from 'zod';
import {revalidatePath} from 'next/cache';
import {getCustomerPortalSession} from '@/lib/customer-portal/data';
import {parseCustomerOrderForm} from '@/lib/customer-portal/order-confirmation-contracts';
import {readCustomerOrderIntent} from '@/lib/customer-portal/order-intents';
import {CustomerOrderIntentPayloadSchema,customerOrderIntentMatches,type CustomerOrderIntentState} from '@/lib/customer-portal/order-intent-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
const unknown=():CustomerOrderIntentState=>({uncertain:true,error:'The original checkout request outcome is unverified. It may already be recorded or submitted. Keep its original reference; do not create a replacement order on this basis.'});
const pointer=z.strictObject({status:z.enum(['intent_registered','intent_abandoned']),account_id:z.uuid(),actor_user_id:z.uuid(),request_id:z.uuid(),replayed:z.boolean()});
export async function registerCustomerOrderIntentAction(_previous:CustomerOrderIntentState,form:FormData):Promise<CustomerOrderIntentState>{
 const input=parseCustomerOrderForm(form);if(!input?.actorId)return {error:'Review the exact signed-in account, package quantities, total, notes and original reference first. No registration request was sent.'};
 const payload=CustomerOrderIntentPayloadSchema.safeParse({lines:input.lines,expected_total:input.expectedTotal,notes:input.notes,portal:input.portal});
 if(!payload.success)return {error:'The original business portal and package request must be explicit. No registration request was sent.'};
 try{
  const {client,user}=await getCustomerPortalSession();if(user.id.toLowerCase()!==input.actorId.toLowerCase())return {error:'The signed-in customer changed. No registration request was sent.'};
  const response=await client.rpc('register_customer_order_intent',{p_account:input.accountId,p_request:input.requestId,p_input:payload.data}),p=pointer.safeParse(response.data);
  if(response.error||!p.success||p.data.status!=='intent_registered'||p.data.account_id.toLowerCase()!==input.accountId.toLowerCase()||p.data.actor_user_id!==user.id||p.data.request_id.toLowerCase()!==input.requestId.toLowerCase())return unknown();
  const read=await readCustomerOrderIntent(input.accountId,input.requestId);
  if(!read.intent||!equalEvidence(read.intent.payload,payload.data))return unknown();
  revalidatePath('/order');revalidatePath('/order/requests');return {intent:read.intent};
 }catch{return unknown();}
}
export async function abandonCustomerOrderIntentAction(_previous:CustomerOrderIntentState,form:FormData):Promise<CustomerOrderIntentState>{
 const names=['accountId','requestId','actorId','abandon'];
 if([...form.keys()].some(n=>!names.includes(n)&&!n.startsWith('$ACTION_'))||names.some(n=>form.getAll(n).length!==1))return {error:'Explicitly review the original request before abandoning it.'};
 const p=z.strictObject({accountId:z.uuid(),requestId:z.uuid(),actorId:z.uuid(),abandon:z.literal('yes')}).safeParse(Object.fromEntries(names.map(n=>[n,form.get(n)])));
 if(!p.success)return {error:'Explicitly review the original request before abandoning it.'};
 try{
  const {client,user}=await getCustomerPortalSession();if(user.id.toLowerCase()!==p.data.actorId.toLowerCase())return {error:'The signed-in customer changed. Nothing was abandoned by this request.'};
  const response=await client.rpc('abandon_customer_order_intent',{p_account:p.data.accountId,p_request:p.data.requestId}),r=pointer.safeParse(response.data);
  if(response.error||!r.success||r.data.status!=='intent_abandoned'||r.data.account_id.toLowerCase()!==p.data.accountId.toLowerCase()||r.data.actor_user_id!==user.id||r.data.request_id.toLowerCase()!==p.data.requestId.toLowerCase())return unknown();
  const read=await readCustomerOrderIntent(p.data.accountId,p.data.requestId);if(read.intent?.state!=='abandoned')return unknown();
  revalidatePath('/order');revalidatePath('/order/requests');return {intent:read.intent};
 }catch{return unknown();}
}
export async function inspectCustomerOrderIntentAction(_previous:CustomerOrderIntentState,form:FormData):Promise<CustomerOrderIntentState>{
 const input=parseCustomerOrderForm(form);if(!input?.actorId)return unknown();
 try{const {user}=await getCustomerPortalSession();if(user.id.toLowerCase()!==input.actorId.toLowerCase())return unknown();
  const read=await readCustomerOrderIntent(input.accountId,input.requestId);if(!read.intent||!customerOrderIntentMatches(read.intent,input,user.id))return unknown();
  return {intent:read.intent};
 }catch{return unknown();}
}
