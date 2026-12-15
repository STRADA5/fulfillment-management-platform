'use server';
import {preparePackingReview} from './packing-intents';
import {parsePackingRegistrationForm,registrationMatchesForm,type PackingRegistrationState} from './packing-registration-contracts';
export async function registerPackingReviewAction(previous:unknown,form:unknown):Promise<PackingRegistrationState>{
 const q=parsePackingRegistrationForm(form),wasUncertain=previous!==null&&typeof previous==='object'&&(previous as {uncertain?:unknown}).uncertain===true;
 if(!q)return {error:'Review the exact original business, order, reviewer, request, SKU and lot with both physical checks.',...(wasUncertain?{uncertain:true}: {})};
 const unknown=():PackingRegistrationState=>({uncertain:true,error:'Registration outcome unverified. Keep this original review and request unchanged. Retry only this registration or read original evidence; do not create a replacement scan.'});
 try{
  const r=await preparePackingReview(q.form,q.scope.reviewer),intent=registrationMatchesForm(r.intent,q);
  return intent?{intent}:unknown(); // Review saved is not packing saved.
 }catch{return unknown();}
}
