'use server';
import {redirect} from 'next/navigation';
import {z} from 'zod';
import {getCustomerApprovalSession} from '@/lib/customer-portal/access-approval';
import {SharedSourceReview,SharedSourceApproval} from '@/lib/fulfillment-pos/shared-source-packages';
export async function approveSharedPosSource(form:FormData){
 const account=z.uuid().safeParse(form.get('account')),request=z.uuid().safeParse(form.get('request'));let verified=false;
 if(!account.success||!request.success)redirect('/fulfillment/buyers');
 try{
  const reference=z.string().trim().min(1).max(120).parse(form.get('reference'));
  const expected=SharedSourceReview.parse(JSON.parse(z.string().max(1500000).parse(form.get('snapshot'))));
  const {client,user}=await getCustomerApprovalSession();
  if(expected.actor_id!==user.id||expected.account_id!==account.data||form.get('reviewed')!=='yes')throw Error('Source review changed');
  try{await client.rpc('approve_shared_pos_source_packages',{p_account:account.data,p_request:request.data,p_reference:reference,p_reviewed:true,p_expected:expected});}catch{/* Recover only the original immutable approval below. */}
  const r=await client.rpc('read_shared_pos_source_approval',{p_account:account.data,p_request:request.data}),p=SharedSourceApproval.safeParse(r.data);
  verified=!r.error&&p.success&&p.data.actor_id===user.id&&p.data.account_id===account.data&&p.data.request_id===request.data&&p.data.owner_id===expected.owner_id&&p.data.approved_packages===expected.items.length&&p.data.unpriced_packages===expected.unpriced_packages;
 }catch{/* An unavailable verification is not approval. */}
 redirect(`/fulfillment/shared-stock-sources?account=${account.data}&request=${request.data}&${verified?'saved=yes':'check=yes'}`);
}
