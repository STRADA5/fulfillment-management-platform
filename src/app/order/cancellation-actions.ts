'use server';
import {z} from 'zod';
import {revalidatePath} from 'next/cache';
import {getCustomerPortalSession} from '@/lib/customer-portal/data';
import {readCustomerCancellation} from '@/lib/customer-portal/cancellation';
import {parseCustomerCancellationForm,customerCancellationMatches,type CustomerCancellationState} from '@/lib/customer-portal/cancellation-contracts';
const unknown=():CustomerCancellationState=>({uncertain:true,error:'The original cancellation outcome could not be verified. It may already be saved. Keep the original order and request reference; do not assume inventory was released.'});
// Both application entries require reviewed confirmation and matching proof.
// A bare cancelled pointer is never saved stock evidence.
export async function confirmCustomerCancellationAction(_previous:CustomerCancellationState,form:FormData):Promise<CustomerCancellationState>{
 const input=parseCustomerCancellationForm(form,true);if(!input)return {error:'Explicitly review the original account, order and request reference before confirming cancellation. No cancellation request was sent.'};
 try{
  const {client,user}=await getCustomerPortalSession();if(user.id.toLowerCase()!==input.actorId.toLowerCase())return {error:'The signed-in customer changed. No cancellation request was sent.'};
  const original=(await readCustomerCancellation(input.accountId,input.orderId)).cancellation;
  if(original){if(!customerCancellationMatches(original,input,user.id))return unknown();return {saved:original,replayed:true};}
  const response=await client.rpc('cancel_bulk_buyer_order',{p_order:input.orderId,p_request:input.requestId});
  if(response.error){
   if(response.error.code==='42501')return {error:'Current approved customer access is required. Keep any earlier uncertain cancellation locked.'};
   if(response.error.code==='23514')return {error:'This order requires business review before cancellation. No payment hold has been bypassed. Keep any earlier uncertain cancellation locked.'};
   return unknown();
  }
  if(!z.strictObject({status:z.literal('cancelled')}).safeParse(response.data).success)return unknown();
  const saved=(await readCustomerCancellation(input.accountId,input.orderId)).cancellation;
  if(!saved||!customerCancellationMatches(saved,input,user.id))return unknown();
  revalidatePath('/order');revalidatePath('/order/requests');revalidatePath('/order/cancellations');return {saved,replayed:saved.request_id.toLowerCase()!==input.requestId.toLowerCase()};
 }catch{return unknown();}
}
export async function recoverCustomerCancellationAction(_previous:CustomerCancellationState,form:FormData):Promise<CustomerCancellationState>{
 const input=parseCustomerCancellationForm(form);if(!input)return unknown();
 try{const {user}=await getCustomerPortalSession();if(user.id.toLowerCase()!==input.actorId.toLowerCase())return unknown();
  const saved=(await readCustomerCancellation(input.accountId,input.orderId)).cancellation;if(!saved||!customerCancellationMatches(saved,input,user.id))return unknown();
  return {saved,replayed:true};
 }catch{return unknown();}
}
