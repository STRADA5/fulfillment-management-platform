'use server';
import {revalidatePath} from 'next/cache';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {OpeningActivationInput,OpeningActivationReceipt,matchesActivationReceipt,type ActivationState} from '@/lib/fulfillment-inventory/opening-activation-contracts';
export async function activateReviewedOpeningLine(raw:unknown):Promise<ActivationState>{
 const parsed=OpeningActivationInput.safeParse(raw);if(!parsed.success)return{status:'invalid'};const v=parsed.data;
 try{
  const {client,user}=await getFulfillmentAccessSession();
  const r=await client.rpc('activate_reviewed_opening_inventory_line',{p_owner:v.owner,p_custodian:v.custodian,p_location:v.location,p_input:v.input,p_request:v.request});
  if(r.error)return{status:r.error.code==='42501'?'denied':['PGRST202','42883'].includes(r.error.code??'')?'missing':['40001','23505'].includes(r.error.code??'')?'changed':['22023','23514'].includes(r.error.code??'')?'invalid':'uncertain'};
  const p=OpeningActivationReceipt.safeParse(r.data);if(!p.success||!matchesActivationReceipt(v,p.data,user.id))return{status:'uncertain'};
  for(const path of ['/fulfillment/inventory','/fulfillment/products','/fulfillment/pos','/fulfillment/purchasing'])revalidatePath(path);
  return{status:'saved',receipt:p.data};
 }catch{return{status:'uncertain'};}
}
