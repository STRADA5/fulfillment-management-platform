'use server';
import {revalidatePath} from 'next/cache';
import {deliverStaffInvitation} from '@/lib/fulfillment-access/staff-mail';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {StaffMailSummary} from '@/lib/fulfillment-access/staff-mail-contracts';
import {z} from 'zod';
export async function sendSavedStaffInvitation(input:unknown){const result=await deliverStaffInvitation(input);revalidatePath('/fulfillment/access');return result;}
export async function checkStaffInvitationDelivery(invitation:unknown){
 const p=z.uuid().safeParse(invitation);if(!p.success)return{state:'denied' as const};
 try{const {client}=await getFulfillmentAccessSession(),r=await client.rpc('read_staff_invitation_delivery',{p_invitation:p.data});return !r.error?StaffMailSummary.parse(r.data):{state:r.error.code==='42501'?'denied' as const:'unconfirmed' as const};}catch{return{state:'unconfirmed' as const};}
}
