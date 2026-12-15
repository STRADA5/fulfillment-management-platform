// Fictional UI transport only. Actual source/audit/ACL/races use native PG.
import {isDeepStrictEqual} from 'node:util';
export const correctionProductId=device=>`00000000-0000-4000-8000-${String(device==='phone'?9000:9100).padStart(12,'0')}`;
export const correctionOriginal=device=>({text:`Fictional ${device} original complete formulation.`,source_reference:`PRIVATE-${device}-ORIGINAL`});
export function correctionProducts(){return ['phone','tablet'].map(device=>({product_id:correctionProductId(device),name:`Fictional ${device} correction product`,slug:`fictional-correction-${device}`,family_code:`CORR-${device.toUpperCase()}`,classification:'cosmetic',status:'draft',requires_age_gate:false,compliance_summary:null,specification:correctionOriginal(device),variants:[{variant_id:correctionProductId(device).replace(/0$/,'1'),sku:`CORR-${device.toUpperCase()}-K6`,units_per_pack:6,name:'Kit of 6',price_cents:613,currency:'USD',status:'hidden'}]}));}
export function specificationCorrectionProtocol({setup,tenant,actor}){
 const rows=new Map(),requests=new Map(),unavailable=new Set();let seq=0;
 const id=n=>`e0540000-0000-4000-8000-${String(n).padStart(12,'0')}`,stamp='2026-10-18T20:30:00.123456Z';
 const snapshot=product=>({owner_tenant_id:tenant,product_id:product.product_id,name:product.name,family_code:product.family_code,product_updated_at:stamp,version:product.specification_correction?.version??0,revision_id:product.specification_correction?.revision_id??null,specification:structuredClone(product.specification_correction?.specification??product.specification??null)});
 function record(product,input,request){
  const before=snapshot(product),version=before.version+1,revision=id(++seq),audit=id(5000+seq),result={status:'draft_specification_corrected',owner_tenant_id:tenant,product_id:product.product_id,revision_id:revision,revision_number:version,previous_revision_id:before.revision_id,actor_user_id:actor,request_id:request,audit_id:audit,recorded_at:stamp,before_snapshot:before,specification:structuredClone(input.specification),review:structuredClone(input.review),inventory_changed:false,publication_changed:false,pricing_changed:false,replayed:false};
  const event={id:revision,owner_tenant_id:tenant,product_id:product.product_id,actor_user_id:actor,request_id:request,revision_number:version,previous_revision_id:before.revision_id,before_snapshot:before,specification:result.specification,review:result.review,audit_id:audit,result,created_at:stamp};
  rows.set(request,event);product.specification_correction={version,revision_id:revision,specification:structuredClone(input.specification)};return event;
 }
 for(const product of setup.products.filter(p=>p.family_code.startsWith('CORR-')))for(let n=1;n<=52;n++)record(product,{specification:{text:`Fictional prior complete correction ${n}`,source_reference:'PRIVATE-HISTORY'},review:{reference:`FICTIONAL-HISTORY-${n}`,reason:'Synthetic same-goods source history',identity_unchanged:true,complete_checked:true}},id(10000+seq));
 const fail=(code,message,status=400)=>({body:{code,message:'Synthetic '+message},status});
 return(name,p)=>{
  if(p.p_owner!==tenant)return fail('42501','wrong business',403);const product=setup.products.find(v=>v.product_id===p.p_product);if(!product)return fail('42501','wrong product',403);
  if(name==='read_fulfillment_draft_specification')return unavailable.has(product.product_id)?fail('42501','fresh draft unavailable',403):{body:snapshot(product)};
  if(name==='list_fulfillment_specification_corrections'){
   const items=[...rows.values()].filter(v=>v.product_id===p.p_product&&(!p.p_before_version||v.revision_number<p.p_before_version)).sort((a,b)=>b.revision_number-a.revision_number),page=items.slice(0,50).map(v=>({revision_id:v.id,request_id:v.request_id,revision_number:v.revision_number,recorded_at:v.created_at,reference:v.review.reference}));
   return{body:{owner_tenant_id:tenant,product_id:p.p_product,actor_user_id:actor,read_only:true,items:page,next_cursor:items.length>50?page.at(-1).revision_number:null}};
  }
  if(name==='read_fulfillment_specification_correction'){
   if(p.p_request==='00000000-0000-4000-8000-000000000991')return fail('40001','busy proof',409);
   const event=rows.get(p.p_request);if(event?.product_id===p.p_product)unavailable.delete(product.product_id);
   return{body:{owner_tenant_id:tenant,product_id:p.p_product,actor_user_id:actor,request_id:p.p_request,read_only:true,event:event?.product_id===p.p_product?structuredClone(event):null}};
  }
  if(name!=='correct_fulfillment_draft_specification')return fail('22023','unknown operation');
  const old=requests.get(p.p_request);if(old){if(!isDeepStrictEqual(old.input,p))return fail('23505','conflicting original request',409);if(!old.denied){old.denied=true;return fail('42501','later denial',403);}return{body:{...old.result,replayed:true}};}
  if(p.p_review.reference==='DENIED')return fail('42501','denied correction',403);if(p.p_review.reference==='STALE')return fail('40001','changed/busy correction',409);
  if(!isDeepStrictEqual(p.p_snapshot,snapshot(product)))return fail('40001','stale source',409);
  const event=record(product,{specification:p.p_specification,review:p.p_review},p.p_request);requests.set(p.p_request,{input:structuredClone(p),result:event.result,denied:false});
  if(p.p_review.reference.startsWith('RECOVER-')){unavailable.add(product.product_id);return{body:null};}return{body:event.result};
 };
}

