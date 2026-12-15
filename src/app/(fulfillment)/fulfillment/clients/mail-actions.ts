"use server";
import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {deliverClientOwnerInvitation} from '@/lib/fulfillment-access/staff-mail';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {StaffMailSummary,type MailSummary} from '@/lib/fulfillment-access/staff-mail-contracts';
export async function sendSavedClientOwnerInvitation(input:unknown):Promise<MailSummary>{
 const result=await deliverClientOwnerInvitation(input);revalidatePath('/fulfillment/clients');return result;
}
export async function checkClientOwnerInvitationDelivery(invitation:unknown):Promise<MailSummary>{
 const parsed=z.uuid().safeParse(invitation);if(!parsed.success)return{state:'denied'};
 try{const{client}=await getFulfillmentAccessSession(),r=await client.rpc('read_client_owner_invitation_delivery',{p_invitation:parsed.data});
  return r.error?{state:r.error.code==='42501'?'denied':'unconfirmed'}:StaffMailSummary.safeParse(r.data).data??{state:'unconfirmed'};
 }catch{return{state:'unconfirmed'};}
}
