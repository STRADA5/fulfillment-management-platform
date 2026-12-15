'use server';
import {revalidatePath} from 'next/cache';
import {getCustomerApprovalSession} from '@/lib/customer-portal/access-approval';
import {parseCustomerAccessForm,CustomerAccessResultSchema,CustomerAccessLookupSchema,type CustomerAccessState} from '@/lib/customer-portal/access-approval-contracts';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';
export async function confirmCustomerAccessAction(_previous:CustomerAccessState,form:FormData):Promise<CustomerAccessState>{
 const input=parseCustomerAccessForm(form);
 if(!input)return{error:'Check the exact applicant, buyer account and buyer-only scope, with a review reference. Nothing was confirmed.'};
 const unknown=():CustomerAccessState=>({uncertain:true,error:'The original approval outcome could not be verified. Keep this exact review and request key; do not start another approval.'});
 try{
  const {client,user}=await getCustomerApprovalSession();
  if(user.id!==input.snapshot.reviewing_actor_id)return{error:'The reviewing staff identity changed. Keep any uncertain original request locked and sign in as its original reviewer.'};
  const r=await client.rpc('confirm_fulfillment_customer_access',{p_owner:input.owner,p_access:input.access,p_account:input.account,p_snapshot:input.snapshot,p_review:input.review,p_request:input.request});
  if(r.error){
   const code=r.error.code;
   if(code==='42501')return{error:'Current verified business-admin access is required. No additional access was granted.'};
   if(code==='40001')return{stale:true,error:'The review changed or is busy. If no earlier outcome is uncertain, reload the current applicant and account before another review.'};
   if(code==='23505')return{error:'This original request key conflicts with another payload. Do not replace an uncertain request key.'};
   if(['22023','23514','40400'].includes(code))return{error:'A current pending request, verified applicant, active account and exact explicit review are required. No approval was confirmed.'};
   if(['PGRST202','42883'].includes(code))return{error:'Reviewed approval setup is not installed. Hosted installation requires separate approval.'};
   return unknown();
  }
  const parsed=CustomerAccessResultSchema.safeParse(r.data);if(!parsed.success)return unknown();const saved=parsed.data;
  if(saved.owner_tenant_id!==input.owner||saved.access_request_id!==input.access||saved.account_id!==input.account||saved.request_id!==input.request||saved.actor_user_id!==user.id||
   !equalEvidence(saved.snapshot,input.snapshot)||!equalEvidence(saved.review,input.review))return unknown();
  const follow=await client.rpc('read_fulfillment_customer_access_approval',{p_owner:input.owner,p_access:input.access,p_request:input.request});
  const p=CustomerAccessLookupSchema.safeParse(follow.data);
  if(follow.error||!p.success||p.data.owner_tenant_id!==input.owner||p.data.access_request_id!==input.access||p.data.request_id!==input.request||p.data.actor_user_id!==user.id||!p.data.event||
   !equalEvidence(p.data.event.result,{...saved,replayed:false}))return unknown();
  revalidatePath('/fulfillment/buyers');revalidatePath('/fulfillment/buyers/access');revalidatePath('/order');return{saved};
 }catch{return unknown();}
}
