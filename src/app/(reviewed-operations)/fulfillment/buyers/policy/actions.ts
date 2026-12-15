'use server';
import {saveMixedKitStaffPolicy} from '@/lib/customer-portal/mixed-kit-staff-writes';
import {readMixedKitStaffRequest} from '@/lib/customer-portal/mixed-kit-staff';
import {matchesMixedKitStaffWrite} from '@/lib/customer-portal/mixed-kit-staff-write-contracts';
import {checkedMixedKitPolicyDocument,mixedKitPolicyOriginalScope,parseMixedKitPolicySaveForm,parseMixedKitPolicyLookupForm,type MixedKitPolicyScreenState} from '@/lib/customer-portal/mixed-kit-staff-screen-contracts';
const uncertain=():MixedKitPolicyScreenState=>({uncertain:true,error:'The original policy operation is unverified. Keep its exact account, actor, full review and key. No replacement, current activation or successful withdrawal is inferred.'});
export async function saveMixedKitPolicyAction(_previous:unknown,form:FormData):Promise<MixedKitPolicyScreenState>{
 const input=parseMixedKitPolicySaveForm(form);if(!input)return uncertain();
 try{const result=await saveMixedKitStaffPolicy(input),document=result.status==='verified'?checkedMixedKitPolicyDocument(result.document,mixedKitPolicyOriginalScope(input)):null;
  return document&&matchesMixedKitStaffWrite(document,input)?{document}:uncertain();
 }catch{return uncertain();}
}
export async function inspectMixedKitPolicyAction(_previous:unknown,form:FormData):Promise<MixedKitPolicyScreenState>{
 const scope=parseMixedKitPolicyLookupForm(form);if(!scope)return uncertain();
 try{const document=checkedMixedKitPolicyDocument(await readMixedKitStaffRequest(scope),scope);return document?{document}:uncertain();}catch{return uncertain();}
}
