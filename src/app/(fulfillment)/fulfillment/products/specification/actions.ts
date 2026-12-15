'use server';
import {revalidatePath} from 'next/cache';
import {getFulfillmentSession} from '@/lib/fulfillment-operations/data';
import {parseSpecificationCorrectionForm,parseSpecificationCorrectionLookup,SpecificationCorrectionResultSchema,SpecificationCorrectionReadSchema,type SpecificationCorrectionState} from '@/lib/fulfillment-inventory/specification-correction-contracts';
import {readSpecificationCorrection} from '@/lib/fulfillment-inventory/specification-corrections';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
export async function correctDraftSpecificationAction(_previous:SpecificationCorrectionState,form:FormData):Promise<SpecificationCorrectionState>{
 const input=parseSpecificationCorrectionForm(form);if(!input)return {error:'Review the unchanged product identity, complete corrected text, reason and original version with every check. No correction request was sent.'};
 const unknown=():SpecificationCorrectionState=>({uncertain:true,error:'The original specification correction could not be verified. Keep the complete review and original key unchanged; do not start a replacement.'});
 try{
  const {client,user}=await getFulfillmentSession();if(user.id.toLowerCase()!==input.actor.toLowerCase())return {error:'The signed-in operator changed. Return to the original account; no correction request was sent.'};
  const r=await client.rpc('correct_fulfillment_draft_specification',{p_owner:input.owner,p_product:input.product,p_snapshot:input.snapshot,p_specification:input.specification,p_review:input.review,p_request:input.request});
  if(r.error){const code=r.error.code;if(code==='42501')return {error:'Current business-admin and catalog authority are required. No access was granted.'};
   if(code==='40001')return {stale:true,error:'The draft or specification version changed or is busy. Reload before a new review; retain any earlier uncertain request.'};
   if(['22023','23514'].includes(code))return {error:'Only a changed complete specification for the same unpublished draft can be corrected. Published identity, prices, contents and stock are not editable here.'};
   if(['PGRST202','42883'].includes(code))return {error:'Specification correction is not installed. Hosted installation requires separate approval.'};return unknown();}
  const p=SpecificationCorrectionResultSchema.safeParse(r.data);if(!p.success)return unknown();const saved=p.data;
  if(saved.owner_tenant_id.toLowerCase()!==input.owner.toLowerCase()||saved.product_id.toLowerCase()!==input.product.toLowerCase()||saved.actor_user_id.toLowerCase()!==user.id.toLowerCase()||saved.request_id.toLowerCase()!==input.request.toLowerCase()||
   !equalEvidence(saved.before_snapshot,input.snapshot)||!equalEvidence(saved.specification,input.specification)||!equalEvidence(saved.review,input.review))return unknown();
  const follow=await client.rpc('read_fulfillment_specification_correction',{p_owner:input.owner,p_product:input.product,p_request:input.request}),proof=SpecificationCorrectionReadSchema.safeParse(follow.data);
  if(follow.error||!proof.success||!proof.data.event||proof.data.actor_user_id.toLowerCase()!==user.id.toLowerCase()||!equalEvidence(proof.data.event.result,{...saved,replayed:false}))return unknown();
  revalidatePath('/fulfillment/products');revalidatePath('/fulfillment/products/publication');revalidatePath('/fulfillment/products/specification');return {saved};
 }catch{return unknown();}
}
export async function inspectDraftSpecificationCorrectionAction(_previous:SpecificationCorrectionState,form:FormData):Promise<SpecificationCorrectionState>{
 const fields=['ownerTenantId','productId','actorId','requestId'];
 const unknown=():SpecificationCorrectionState=>({uncertain:true,error:'No matching committed correction is verified by this read. It may still save later. Keep the original request locked; do not create a replacement.'});
 if([...form.keys()].some(k=>!fields.includes(k))||fields.some(k=>form.getAll(k).length!==1))return unknown();
 const p=parseSpecificationCorrectionLookup({owner:form.get('ownerTenantId'),product:form.get('productId'),actor:form.get('actorId'),request:form.get('requestId')});if(!p.success)return unknown();
 try{const {user}=await getFulfillmentSession();if(user.id.toLowerCase()!==p.data.actor.toLowerCase())return unknown();
  const read=await readSpecificationCorrection(p.data.owner,p.data.product,p.data.request);if(!read.event||read.actor_user_id.toLowerCase()!==user.id.toLowerCase())return unknown();return {saved:{...read.event.result,replayed:true}};
 }catch{return unknown();}
}
