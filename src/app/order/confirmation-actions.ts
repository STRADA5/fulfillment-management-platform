'use server';
import {z} from 'zod';
import {revalidatePath} from 'next/cache';
import {getCustomerPortalSession} from '@/lib/customer-portal/data';
import {readCustomerOrderConfirmation} from '@/lib/customer-portal/order-confirmation';
import {readCustomerOrderIntent} from '@/lib/customer-portal/order-intents';
import {customerOrderIntentMatches} from '@/lib/customer-portal/order-intent-contracts';
import {customerSpecificationLinesMatch} from '@/lib/customer-portal/product-specification-contracts';
import {parseCustomerOrderForm,customerOrderConfirmationMatches,type CustomerOrderConfirmationState} from '@/lib/customer-portal/order-confirmation-contracts';
const unknown=():CustomerOrderConfirmationState=>({uncertain:true,error:'The original order outcome could not be verified. It may already be saved. Keep the original account, items, total and retry key; retry only the same order, not a new one.'});
export async function confirmCustomerOrderAction(_previous:CustomerOrderConfirmationState,form:FormData):Promise<CustomerOrderConfirmationState> {
 const input=parseCustomerOrderForm(form);
 if(!input?.actorId)return {error:'Check the signed-in account, whole package quantities, reviewed total and original request ID. No order request was sent.'};
 let session:Awaited<ReturnType<typeof getCustomerPortalSession>>;
 try{session=await getCustomerPortalSession();}catch{return {error:'Current verified customer access is required. Keep any earlier uncertain order locked.'};}
 if(session.user.id.toLowerCase()!==input.actorId.toLowerCase())return {error:'The signed-in customer changed. Return to the original account; no order request was sent.'};
 try{
  const original=(await readCustomerOrderIntent(input.accountId,input.requestId)).intent;
  if(!original||!customerOrderIntentMatches(original,input,session.user.id))return unknown();
  if(original.state==='abandoned')return {error:'This original review was abandoned. Check its saved request before starting a separate order.'};
  if(original.state==='submitted'&&original.confirmation){revalidatePath('/order');revalidatePath('/order/requests');return {saved:original.confirmation,replayed:true};}
  const response=await session.client.rpc('submit_bulk_buyer_order',{p_request:input.requestId,p_account:input.accountId,p_expected_total:input.expectedTotal,p_lines:input.lines,p_notes:input.notes});
  if(response.error){
   if(response.error.code==='42501')return {error:'Current approved customer account access is required. No access has been granted.'};
   if(['40001','23514'].includes(response.error.code))return {stale:true,error:'Current price, quantity, stock or account details need a fresh review. Keep any earlier uncertain order locked.'};
   if(['22023','23505'].includes(response.error.code))return {error:'The request conflicts with the original order or has invalid details. Keep its original payload and key.'};
   return unknown();
  }
  const pointer=z.object({status:z.literal('submitted'),order_id:z.uuid(),replayed:z.boolean()}).safeParse(response.data);
  if(!pointer.success)return unknown();
  const {confirmation}=await readCustomerOrderConfirmation(input.accountId,input.requestId);
  if(!confirmation||!customerOrderConfirmationMatches(confirmation,input,session.user.id,pointer.data.order_id)||!customerSpecificationLinesMatch(original.labels,confirmation.payload.lines))return unknown();
  revalidatePath('/order');revalidatePath('/order/requests');return {saved:confirmation,replayed:pointer.data.replayed};
 }catch{return unknown();}
}

// Read-only recovery: a later price/stock hold must not force another write in
// order to inspect a previously committed original order. Missing is uncertain.
export async function recoverCustomerOrderAction(_previous:CustomerOrderConfirmationState,form:FormData):Promise<CustomerOrderConfirmationState> {
 const input=parseCustomerOrderForm(form);if(!input?.actorId)return unknown();
 try{
  const {user}=await getCustomerPortalSession();if(user.id.toLowerCase()!==input.actorId.toLowerCase())return unknown();
  const {confirmation}=await readCustomerOrderConfirmation(input.accountId,input.requestId);
  if(!confirmation||!customerOrderConfirmationMatches(confirmation,input,user.id,confirmation.order_id))return unknown();
  revalidatePath('/order');return {saved:confirmation,replayed:true};
 }catch{return unknown();}
}
