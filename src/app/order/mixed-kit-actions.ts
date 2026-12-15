'use server';
import {revalidatePath} from 'next/cache';
import {recoverMixedKitOrder,confirmMixedKitOrder} from '@/lib/customer-portal/mixed-kit-orders';
import {checkedMixedKitRequest,parseMixedKitRequestForm,sameMixedKitOriginal,type MixedKitRequestState} from '@/lib/customer-portal/mixed-kit-request-contracts';
const unknown=():MixedKitRequestState=>({uncertain:true,error:'The original mixed-kit request outcome is unverified. Keep its original account, actor and key locked; do not create a replacement on this basis.'});
export async function inspectMixedKitRequestAction(_previous:unknown,form:FormData):Promise<MixedKitRequestState>{
 const scope=parseMixedKitRequestForm(form);if(!scope)return unknown();
 try{
  const result=await recoverMixedKitOrder(scope),document=result.status==='verified'?checkedMixedKitRequest(result.document,scope):null;
  return document?{document}:unknown();
 }catch{return unknown();}
}
export async function confirmMixedKitRequestAction(_previous:unknown,form:FormData):Promise<MixedKitRequestState>{
 const scope=parseMixedKitRequestForm(form,true);if(!scope)return unknown();
 try{
  // Current session/account access and a complete original registration are
  // required even for a direct action POST. Caller-supplied previous success
  // and shopper-supplied lines/prices/policy are never authority.
  const prior=await recoverMixedKitOrder(scope),original=prior.status==='verified'?checkedMixedKitRequest(prior.document,scope):null;
  if(!original)return unknown();
  if(original.request!.base_intent.state==='submitted')return {document:original}; // read-only historical recovery
  if(original.request!.base_intent.state!=='prepared')return {...unknown(),document:original};
  const result=await confirmMixedKitOrder(scope),document=result.status==='verified'?checkedMixedKitRequest(result.document,scope):null;
  if(!document||document.request!.base_intent.state!=='submitted'||!sameMixedKitOriginal(document,original))return unknown();
  revalidatePath('/order/mixed-request');revalidatePath('/order/requests');revalidatePath('/order');
  return {document};
 }catch{return unknown();}
}
