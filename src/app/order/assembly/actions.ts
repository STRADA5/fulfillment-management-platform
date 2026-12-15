'use server';
import {z} from 'zod';
import {sharedStockRpc,type SharedStockActionState} from '@/lib/customer-portal/shared-stock-checkout';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
import {redirect} from 'next/navigation';
import {startSharedStockPayment} from '@/lib/customer-portal/shared-stock-payment';

const ids=z.tuple([z.uuid(),z.uuid(),z.uuid()]);
const failure={error:'The request could not be verified. Check this original reference before starting another order.'};
export async function assemblyAction(_previous:SharedStockActionState,form:FormData):Promise<SharedStockActionState>{
 const scope=ids.safeParse([form.get('account'),form.get('request'),form.get('actor')]);
 if(!scope.success)return failure;
 const [account,request,actor]=scope.data;
 const operation=form.get('operation');
 if(operation==='pay'||operation==='pay-live'){
  let url:string;
  try{url=await startSharedStockPayment(account,request,actor,operation==='pay-live'?'live':'test');}
  catch{return {error:'Could not open Stripe payment. Check the original request before trying again.'};}
  redirect(url);
 }
 if(operation==='review'){
  try{
   const selection:Record<string,number>={};
   for(const [key,value] of form){
    if(!key.startsWith('pack:')||value===''||value==='0')continue;
    const variant=key.slice(5);
    if(!z.uuid().safeParse(variant).success||typeof value!=='string'||!/^[1-9]\d{0,5}$/.test(value)||Object.hasOwn(selection,variant))return failure;
    selection[variant]=Number(value);
   }
   const result=await sharedStockRpc(account,request,'review',selection,actor);
   return result.review?{review:result.review}:failure;
  }catch{return {error:'Could not review that selection. Check the quantities and current offers.'};}
 }
 if(operation!=='hold'&&operation!=='confirm'&&operation!=='cancel'&&operation!=='read')return failure;
 let heldReview:unknown;
 if(operation!=='read'){
  try{
   const raw=form.get('review');
   if(operation==='hold'&&(typeof raw!=='string'||raw.length>250000))return failure;
   if(operation==='hold')heldReview=JSON.parse(raw as string);
   await sharedStockRpc(account,request,operation,operation==='hold'?heldReview:null,actor);
  }catch{/* A lost write response does not prove rollback. Read the original. */}
 }
 try{
  const result=await sharedStockRpc(account,request,'read',null,actor);
  if(result.document){
   const verified=operation==='read'||(operation==='hold'&&equalEvidence(heldReview,result.document.review))||(operation==='confirm'&&['confirmed','cancelled'].includes(result.document.status))||
    (operation==='cancel'&&result.document.status==='cancelled');
   return {document:result.document,...(!verified?{...failure,uncertain:true}:{})};
  }
 }catch{/* Keep the original reference. */}
 return {...failure,uncertain:true};
}
