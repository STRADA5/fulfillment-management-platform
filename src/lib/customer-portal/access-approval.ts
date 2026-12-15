import 'server-only';
import {z} from 'zod';
import {createSupabaseServerClient} from '@/lib/supabase/server';
import {CustomerAccessReviewSchema,CustomerAccessLookupSchema} from './access-approval-contracts';
// A missing identity is unavailable, not a redirect that could discard a frozen
// uncertain approval. The GET recovery page offers an explicit safe login link.
export async function getCustomerApprovalSession(){
 const client=await createSupabaseServerClient();const {data,error}=await client.auth.getUser();
 if(error||!data.user||!z.uuid().safeParse(data.user.id).success)throw Error('Current staff identity is unavailable.');
 return{client,user:data.user};
}
export async function readCustomerAccessReview(owner:string,access:string,account:string){
 if(![owner,access,account].every(v=>z.uuid().safeParse(v).success))throw Error('Customer access review is unavailable.');
 try{
  const {client,user}=await getCustomerApprovalSession(),r=await client.rpc('read_fulfillment_customer_access_review',{p_owner:owner,p_access:access,p_account:account});
  const p=CustomerAccessReviewSchema.safeParse(r.data);
  if(r.error||!p.success||p.data.owner_tenant_id!==owner||p.data.access_request_id!==access||p.data.account.id!==account||p.data.reviewing_actor_id!==user.id)throw Error('Invalid review');
  return p.data;
 }catch{throw Error('Customer access review is unavailable.');}
}
export async function readCustomerAccessApproval(owner:string,access:string,request:string){
 if(![owner,access,request].every(v=>z.uuid().safeParse(v).success))throw Error('Saved customer approval is unavailable.');
 try{
  const {client,user}=await getCustomerApprovalSession(),r=await client.rpc('read_fulfillment_customer_access_approval',{p_owner:owner,p_access:access,p_request:request});
  const p=CustomerAccessLookupSchema.safeParse(r.data);
  if(r.error||!p.success||p.data.owner_tenant_id!==owner||p.data.access_request_id!==access||p.data.request_id!==request||p.data.actor_user_id!==user.id)throw Error('Invalid proof');
  return p.data;
 }catch{throw Error('Saved customer approval is unavailable.');}
}
