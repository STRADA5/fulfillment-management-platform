'use server';
import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {StaffMailConnectInput,type MailConnectionState} from '@/lib/fulfillment-access/staff-mail-contracts';
import {sealStaffMailPassword,staffMailService,verifyStaffMailSender} from '@/lib/fulfillment-access/staff-mail';
export async function connectStaffMail(input:unknown):Promise<MailConnectionState>{
 const p=StaffMailConnectInput.safeParse(input);if(!p.success)return{status:'invalid'};
 try{
  const {client}=await getFulfillmentAccessSession(),v=p.data,service=staffMailService();
  const begin=await client.rpc('begin_staff_mail_connection',{p_sender:v.sender,p_version:v.version,p_request:v.request});
  if(begin.error)return{status:begin.error.code==='42501'?'denied':begin.error.code==='40001'?'changed':'unavailable'};
  const authorization=z.object({authorization_id:z.uuid()}).safeParse(begin.data);if(!authorization.success)return{status:'unavailable'};
  if(!await verifyStaffMailSender(v.sender,v.appPassword))return{status:'unavailable'};
  const save=await service.rpc('save_staff_mail_connection',{p_sender:v.sender,p_version:v.version,p_request:authorization.data.authorization_id,p_credential:sealStaffMailPassword(v.sender,v.appPassword)});
  if(save.error)return{status:save.error.code==='42501'?'denied':save.error.code==='40001'?'changed':'uncertain'};
  const r=z.object({configured:z.literal(true),sender:z.literal(v.sender),version:z.literal(v.version+1)}).safeParse(save.data);if(!r.success)return{status:'uncertain'};
  revalidatePath('/fulfillment/access');revalidatePath('/fulfillment/access/email');return{status:'saved'};
 }catch{return{status:'uncertain'};}
}
export async function disconnectStaffMail(input:unknown):Promise<MailConnectionState>{
 const p=z.strictObject({version:z.number().int().positive(),request:z.uuid(),confirmed:z.literal(true)}).safeParse(input);if(!p.success)return{status:'invalid'};
 try{const {client}=await getFulfillmentAccessSession(),r=await client.rpc('disconnect_staff_mail_connection',{p_version:p.data.version,p_request:p.data.request});
  if(r.error)return{status:r.error.code==='42501'?'denied':r.error.code==='40001'?'changed':'uncertain'};
  if(!z.object({configured:z.literal(false),version:z.literal(p.data.version+1)}).safeParse(r.data).success)return{status:'uncertain'};
  revalidatePath('/fulfillment/access/email');revalidatePath('/fulfillment/access');return{status:'saved'};
 }catch{return{status:'uncertain'};}
}
