import 'server-only';
import {z} from 'zod';
import {getFulfillmentSession} from '@/lib/fulfillment-operations/data';
import {DraftSpecificationSnapshotSchema,SpecificationCorrectionReadSchema,SpecificationCorrectionIndexSchema,parseSpecificationCorrectionLookup} from './specification-correction-contracts';
export class SpecificationCorrectionUnavailable extends Error{
 constructor(public reason:'missing'|'denied'|'ineligible'|'unavailable'){super('Product specification correction is unavailable.');}
}
function unavailable(code?:string){return new SpecificationCorrectionUnavailable(['PGRST202','42883'].includes(code??'')?'missing':code==='42501'?'denied':code==='23514'?'ineligible':'unavailable');}
export async function readDraftSpecification(owner:string,product:string){
 z.uuid().parse(owner);z.uuid().parse(product);
 try{const {client}=await getFulfillmentSession(),r=await client.rpc('read_fulfillment_draft_specification',{p_owner:owner,p_product:product});if(r.error)throw unavailable(r.error.code);
  const p=DraftSpecificationSnapshotSchema.safeParse(r.data);if(!p.success||p.data.owner_tenant_id.toLowerCase()!==owner.toLowerCase()||p.data.product_id.toLowerCase()!==product.toLowerCase())throw unavailable();return p.data;
 }catch(error){if(error instanceof SpecificationCorrectionUnavailable)throw error;throw unavailable();}
}
export async function readSpecificationCorrection(owner:string,product:string,request:string){
 z.uuid().parse(owner);z.uuid().parse(product);z.uuid().parse(request);
 try{const {client,user}=await getFulfillmentSession(),r=await client.rpc('read_fulfillment_specification_correction',{p_owner:owner,p_product:product,p_request:request});if(r.error)throw unavailable(r.error.code);
  const p=SpecificationCorrectionReadSchema.safeParse(r.data),scope=parseSpecificationCorrectionLookup({owner,product,actor:user.id,request});
  if(!scope.success||!p.success||p.data.owner_tenant_id.toLowerCase()!==owner.toLowerCase()||p.data.product_id.toLowerCase()!==product.toLowerCase()||p.data.request_id.toLowerCase()!==request.toLowerCase()||p.data.actor_user_id.toLowerCase()!==user.id.toLowerCase())throw unavailable();return p.data;
 }catch(error){if(error instanceof SpecificationCorrectionUnavailable)throw error;throw unavailable();}
}
export async function listSpecificationCorrections(owner:string,product:string,before?:number){
 z.uuid().parse(owner);z.uuid().parse(product);if(before!==undefined)z.number().int().min(1).max(2147483647).parse(before);
 try{const {client,user}=await getFulfillmentSession(),r=await client.rpc('list_fulfillment_specification_corrections',{p_owner:owner,p_product:product,p_before_version:before??null});if(r.error)throw unavailable(r.error.code);
  const p=SpecificationCorrectionIndexSchema.safeParse(r.data);if(!p.success||p.data.owner_tenant_id.toLowerCase()!==owner.toLowerCase()||p.data.product_id.toLowerCase()!==product.toLowerCase()||p.data.actor_user_id.toLowerCase()!==user.id.toLowerCase()||
   (before!==undefined&&p.data.items.some(i=>i.revision_number>=before)))throw unavailable();return p.data;
 }catch(error){if(error instanceof SpecificationCorrectionUnavailable)throw error;throw unavailable();}
}
