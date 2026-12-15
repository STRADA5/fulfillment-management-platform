'use server';
import {redirect} from 'next/navigation';
import {z} from 'zod';
import {PosStockScope,posStockWork,posStockWorkUrl,PosAllocationReview,PosAllocationReceipt} from '@/lib/fulfillment-pos/shared-stock-work';
import {getCustomerApprovalSession} from '@/lib/customer-portal/access-approval';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
function counts(form:FormData,prefix:string){
 const result:Record<string,number>={};
 for(const[key,value]of form)if(key.startsWith(prefix)){
  const id=key.slice(prefix.length);
  if((!z.uuid().safeParse(id).success&&!['1','6','10','12','100'].includes(id))||Object.hasOwn(result,id)||typeof value!=='string'||!/^\d{1,9}$/.test(value))throw Error('Invalid package count');
  result[id]=Number(value);
 }
 return result;
}
export async function allocatePosStock(form:FormData){
 const p=PosStockScope.safeParse(Object.fromEntries(['sale','owner','hold'].map(k=>[k,form.get(k)]))),key=z.uuid().safeParse(form.get('action'));let verified=false;
 if(!p.success||!key.success)redirect('/fulfillment/shared-stock-work');
 try{
  const expected=PosAllocationReview.parse(JSON.parse(z.string().max(1500000).parse(form.get('snapshot')))),reference=z.string().trim().min(1).max(120).parse(form.get('reference'));
  const{client,user}=await getCustomerApprovalSession();
  if(expected.sale_id!==p.data.sale||expected.owner_id!==p.data.owner||expected.actor_id!==user.id||form.get('reviewed')!=='yes')throw Error('Allocation review changed');
  try{await client.rpc('allocate_shared_pos_stock',{p_sale:p.data.sale,p_owner:p.data.owner,p_request:key.data,p_review:expected,p_reference:reference,p_reviewed:true});}catch{/* Read the original allocation before any retry. */}
  const r=await client.rpc('read_shared_pos_stock_allocation',{p_sale:p.data.sale,p_owner:p.data.owner,p_request:key.data}),proof=PosAllocationReceipt.safeParse(r.data);
  verified=!r.error&&proof.success&&proof.data.sale_id===p.data.sale&&proof.data.owner_id===p.data.owner&&proof.data.actor_id===user.id&&proof.data.request_id===key.data&&proof.data.reference===reference&&equalEvidence(proof.data.outputs,expected.outputs);
 }catch{/* Keep the original allocation key for an uncertain outcome. */}
 redirect(posStockWorkUrl(p.data)+`&action=${key.data}${verified?'':'&check=yes'}`);
}
export async function savePosStockWork(form:FormData){
 const p=PosStockScope.safeParse(Object.fromEntries(['sale','owner','hold'].map(k=>[k,form.get(k)]))),key=z.uuid().safeParse(form.get('action')),actor=z.uuid().safeParse(form.get('actor'));
 const operation=z.enum(['complete','inspect','release']).safeParse(form.get('operation'));
 if(!p.success||!key.success||!actor.success||!operation.success)redirect('/fulfillment/shared-stock-work');
 let payload:unknown,verified=false;
 try{
  const reference=z.string().trim().min(1).max(120).parse(form.get('reference'));
  payload=operation.data==='complete'?{manifest:JSON.parse(z.string().max(250000).parse(form.get('manifest'))),unopened_packages:counts(form,'source:'),outputs_counted:counts(form,'output:'),output_expiry:form.get('expiry'),reference,
   physically_assembled:form.get('assembled')==='yes',lot_positions_verified:form.get('trace')==='yes',unopened_condition_checked:form.get('condition')==='yes'}:
   operation.data==='inspect'?{outputs_counted:counts(form,'lot:'),reference,trace_checked:form.get('trace')==='yes',expiry_checked:form.get('expiry_checked')==='yes',condition_checked:form.get('condition')==='yes'}:
   {counts:counts(form,'release:'),reference,untouched:form.get('untouched')==='yes',identity_checked:form.get('identity')==='yes',condition_checked:form.get('condition')==='yes'};
  await posStockWork(p.data,operation.data,key.data,payload,actor.data);
 }catch{/* An interrupted write is recovered using its original immutable key. */}
 try{
  const saved=await posStockWork(p.data,'work',null,null,actor.data);
  verified=operation.data==='complete'?saved.completion_key===key.data&&equalEvidence(saved.completion_review,payload):operation.data==='inspect'?saved.inspection_key===key.data&&equalEvidence(saved.inspection_review,payload):saved.release_key===key.data&&equalEvidence(saved.release_review,payload);
 }catch{/* No success is inferred from an error or an unavailable read. */}
 redirect(posStockWorkUrl(p.data)+`&action=${key.data}${verified?'':'&check=yes'}`);
}
