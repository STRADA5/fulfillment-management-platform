'use server';
import {revalidatePath} from 'next/cache';
import {readMixedKitOrderReview,readMixedKitTaxOrderReview,registerMixedKitOrder} from '@/lib/customer-portal/mixed-kit-orders';
import {z} from 'zod';
import {checkedMixedKitCartReview,parseMixedKitCartReviewForm,parseMixedKitRegistrationForm,preflightMixedKitRegistration,type MixedKitCartReviewState} from '@/lib/customer-portal/mixed-kit-cart-review-contracts';
import {checkedMixedKitRequest,type MixedKitRequestState} from '@/lib/customer-portal/mixed-kit-request-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
import {readMixedKitCartDiscovery} from '@/lib/customer-portal/mixed-kit-cart';
import {checkedMixedKitCartPage,parseMixedKitCartPageForm} from '@/lib/customer-portal/mixed-kit-cart-screen-contracts';

export async function loadMixedKitCartPageAction(_previous:unknown,form:FormData){
 const input=parseMixedKitCartPageForm(form);
 const unavailable=()=>({error:'Current account-scoped catalog page is unavailable. Keep the displayed selection; do not select another checkout path.'});
 if(!input)return unavailable();
 try{
  const page=checkedMixedKitCartPage(await readMixedKitCartDiscovery({account_id:input.account_id,after:input.after}),{account_id:input.account_id,actor_user_id:input.actor_user_id});
  return page&&page.after===input.after?{page}:unavailable();
 }catch{return unavailable();}
}

export async function reviewMixedKitCartAction(_previous:unknown,form:FormData):Promise<MixedKitCartReviewState>{
 let taxRequest:string|undefined,original=form;
 if(form instanceof FormData&&form.has('taxReviewId')){
  if(form.getAll('taxReviewId').length!==1||form.getAll('draft').length!==1||[...form.keys()].some(k=>!['draft','taxReviewId'].includes(k)&&!k.startsWith('$ACTION_')))return {error:'Keep the original tax review and complete cart.'};
  const p=z.uuid().safeParse(form.get('taxReviewId'));if(!p.success)return {error:'Keep the original tax review reference.'};taxRequest=p.data;original=new FormData();original.set('draft',form.get('draft')!);
 }
 const prepared=parseMixedKitCartReviewForm(original);
 if(prepared.status==='below_minimum')return {error:`Add ${prepared.additional_kits_needed} physical kit(s) to reach the one-kit minimum per order. Choose an approved kit of six, ten or twelve.`};
 if(prepared.status!=='reviewable')return {error:'Current scoped package selections are required. No review was saved and no order was submitted.'};
 try{
  const result=taxRequest?await readMixedKitTaxOrderReview({...prepared.scope,input:prepared.input,tax_request_id:taxRequest,
   expected_subtotal:prepared.items.reduce((sum,item)=>sum+item.unit_price_cents*item.quantity,0),expected_shipping:prepared.page.account.shipping_cents}):
   await readMixedKitOrderReview({...prepared.scope,input:prepared.input}),review=checkedMixedKitCartReview(result,prepared);
  if(review&&preflightMixedKitRegistration(prepared.scope,review).status!=='ready')return {transport_unavailable:true,error:'The complete current review cannot fit this screen’s save transport. No request was registered, nothing was shortened and no alternate checkout was selected. Keep your selection for a fresh review.'};
  return review?{review}:{error:'Catalog, policy or reviewed terms changed. Reload and review the exact current selection before saving. No request was registered.'};
 }catch{return {error:'Current mixed-kit review is unavailable. No request was registered; do not fall back to a different checkout path.'};}
}

export async function registerMixedKitCartAction(_previous:unknown,form:FormData):Promise<MixedKitRequestState>{
 const unknown=():MixedKitRequestState=>({uncertain:true,error:'The original review registration is unverified. Keep its account, actor, full review and request key locked. Inspect or retry only that original; do not create a replacement or treat this as an order/payment.'});
 const original=parseMixedKitRegistrationForm(form);if(!original)return unknown();
 try{
  // The posted review is the user's exact acknowledged snapshot, not policy
  // authority. The fixed DAL/SQL re-resolve current authority and terms within
  // registration, then independently read the original key even after a lost
  // response. Do NOT pre-review on retry: genuine saved history must survive
  // later stock/price/policy changes without changing the original payload.
  const result=await registerMixedKitOrder({...original.scope,review:original.review});
  const document=result.status==='verified'?checkedMixedKitRequest(result.document,original.scope):null;
  if(!document||!equalEvidence(document.request!.review,original.review))return unknown();
  revalidatePath('/order/requests');revalidatePath('/order/mixed-request');
  return {document}; // prepared is registration only; confirmation is separate
 }catch{return unknown();}
}
