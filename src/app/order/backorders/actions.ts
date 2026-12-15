'use server';
import {z} from 'zod';
import {getCustomerPortalSession} from '@/lib/customer-portal/data';
import {backorderRpc} from '@/lib/customer-portal/backorders';
import {BackorderReview,BackorderSelection,sameBackorderReview,type BackorderState} from '@/lib/customer-portal/backorder-contracts';
import {startBackorderPayment} from '@/lib/customer-portal/backorder-payment';
import {prepareTaxReview} from '@/lib/fulfillment-tax/review';
export async function backorderAction(input:{actor:string;account:string;request:string;operation:'review'|'confirm'|'read'|'pay';payload?:unknown}):Promise<BackorderState>{
 const valid=z.object({actor:z.uuid(),account:z.uuid(),request:z.uuid(),operation:z.enum(['review','confirm','read','pay']),payload:z.unknown().optional()}).safeParse(input);
 if(!valid.success)return {error:'Choose an approved buyer account and review this order.'};
 const value=valid.data;const {user,client}=await getCustomerPortalSession();if(user.id!==value.actor)return {error:'Sign-in changed. Return to your original account.'};
 if(value.operation==='review'){
  const selection=BackorderSelection.safeParse(value.payload);if(!selection.success)return {error:'Choose valid package quantities.'};
  try{await prepareTaxReview(client,{actor:user.id,kind:'backorder',scope:value.account,request:value.request},{selection:selection.data});return {review:(await backorderRpc(value.account,value.request,'review',selection.data,value.actor)).review??undefined};}catch{return {error:'The backorder tax, address or package prices need review. No order or payment was created. Retry the original review.'};}
 }
 if(value.operation==='pay'){
  try{return {checkoutUrl:await startBackorderPayment(value.account,value.request,value.actor)};}
  catch{return {error:'Payment could not be opened or confirmed. Keep this order and check its saved status before retrying.'};}
 }
 if(value.operation==='confirm'){
  const review=BackorderReview.safeParse(value.payload);if(!review.success||review.data.account_id!==value.account)return {error:'Keep the original reviewed order.'};
  try{await backorderRpc(value.account,value.request,'confirm',value.payload,value.actor);}catch{/* The read below, not the POST response, proves the saved outcome. */}
 }
 try{
  const {document}=await backorderRpc(value.account,value.request,'read',null,value.actor);
  if(document&&(value.operation!=='confirm'||sameBackorderReview(document.review,value.payload)))return {document};
 }catch{/* Keep the original request available after an uncertain save. */}
 return {uncertain:true,error:'The original backorder is not confirmed. Keep this review and retry only this request. Live payment setup may still be incomplete.'};
}
