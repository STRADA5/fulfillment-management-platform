'use server';
import {redirect} from 'next/navigation';
import {z} from 'zod';
import {getFulfillmentAccessSession} from '@/lib/fulfillment-access/data';
import {ReceiptTraceabilityReview,ReceiptTraceabilityResult} from '@/lib/fulfillment-inventory/receipt-traceability';
export async function correctReceiptTraceability(form:FormData){
 const names=['snapshot','request','supplierLot','reference','reason','reviewed'];
 const raw=Object.fromEntries(names.map(k=>[k,form.getAll(k).length===1?form.get(k):null]));
 const p=z.object({snapshot:z.string().max(40000),request:z.uuid(),supplierLot:z.string().trim().min(1).max(120),
  reference:z.string().trim().min(1).max(120),reason:z.string().trim().min(1).max(2000),reviewed:z.literal('yes')}).safeParse(raw);
 let review:z.infer<typeof ReceiptTraceabilityReview>|null=null,verified=false;
 if(p.success)try{
  review=ReceiptTraceabilityReview.parse(JSON.parse(p.data.snapshot));const{client,user}=await getFulfillmentAccessSession();
  if(review.actor_id!==user.id||!review.eligible)throw Error('Traceability authority changed');
  const scope={p_owner:review.owner_id,p_custodian:review.custodian_id,p_location:review.location_id,p_receipt:review.receipt_id,p_request:p.data.request};
  try{await client.rpc('correct_fulfillment_receipt_supplier_lot',{...scope,p_expected:review,p_lot:p.data.supplierLot,
   p_reference:p.data.reference,p_reason:p.data.reason,p_reviewed:true});}catch{/* Recover only the original result. */}
  const r=await client.rpc('read_fulfillment_receipt_traceability_exact_result',{...scope,p_expected:review,p_lot:p.data.supplierLot,p_reference:p.data.reference,p_reason:p.data.reason}),proof=ReceiptTraceabilityResult.safeParse(r.data);
  verified=!r.error&&proof.success&&proof.data.actor_id===user.id&&proof.data.request_id===p.data.request&&proof.data.receipt_id===review.receipt_id&&
   proof.data.owner_id===review.owner_id&&proof.data.batch_id===review.batch_id&&proof.data.supplier_lot===p.data.supplierLot&&
   proof.data.reference===p.data.reference&&proof.data.reason===p.data.reason&&proof.data.version===review.version+1;
 }catch{/* No success without an independently matching saved receipt. */}
 if(!review)redirect('/fulfillment/receiving');
 redirect(`/fulfillment/quality?client=${review.owner_id}&location=${review.location_id}&receipt=${review.receipt_id}&traceRequest=${p.success?p.data.request:''}&traceCheck=${verified?'saved':'unverified'}`);
}
