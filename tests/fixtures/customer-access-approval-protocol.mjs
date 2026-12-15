// Disposable UI transport only; never Auth creation or real membership evidence.
import assert from 'node:assert/strict';
import {snapshot,result,lookup} from './customer-access-approval.mjs';
export const approvalId=n=>`aa620000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export function customerAccessApprovalProtocol({owner,actor,account}){
 const cases=new Map();for(const[index,device]of ['phone','tablet'].entries())for(const[kind,offset]of [['normal',0],['lost',10]]){
  const s=snapshot();Object.assign(s,{owner_tenant_id:owner,reviewing_actor_id:actor,access_request_id:approvalId(100+index*100+offset),applicant_user_id:approvalId(101+index*100+offset),requested_name:`Fictional ${device} ${kind} applicant`});s.account.id=account;
  cases.set(s.access_request_id,{s,kind,saved:null,payload:null,denyProof:false,staleRetry:false});
 }
 return{requests:()=>[...cases.values()].filter(c=>!c.saved).map(c=>({id:c.s.access_request_id,email:c.s.email,requested_name:c.s.requested_name,status:'pending',created_at:'2026-10-18T21:00:00.123456Z'})),
 handle(name,p){
  if(!['read_fulfillment_customer_access_review','confirm_fulfillment_customer_access','read_fulfillment_customer_access_approval'].includes(name))return null;
  const c=cases.get(p.p_access),error=(code,message)=>({data:{code,message},status:code==='42501'?403:409});
  if(!c||p.p_owner!==owner)return error('42501','Fictional approval scope denied');
  if(name==='read_fulfillment_customer_access_approval'){
   if(p.p_request===approvalId(991))return error('40001','Fictional busy evidence');
   if(c.denyProof){c.denyProof=false;return error('42501','PRIVATE_FICTIONAL_APPROVAL_PROOF');}
   return{data:c.saved&&p.p_request===c.saved.request_id?lookup(c.saved):{owner_tenant_id:owner,access_request_id:c.s.access_request_id,actor_user_id:actor,request_id:p.p_request,read_only:true,event:null},status:200};
  }
  if(name==='read_fulfillment_customer_access_review'){
   if(p.p_account!==account||c.saved)return error('23514','Fictional request no longer pending');return{data:JSON.parse(JSON.stringify(c.s)),status:200};
  }
  if(p.p_account!==account)return error('42501','Fictional account denied');
  if(c.saved){
   if(c.payload!==JSON.stringify(p))return error('23505','Fictional changed original payload');
   if(c.kind==='lost'&&!c.staleRetry){c.staleRetry=true;return error('40001','Fictional stale retry after uncertain save');}
   return{data:{...c.saved,replayed:true},status:200};
  }
  assert.deepEqual(p.p_snapshot,c.s);assert.equal(p.p_review.identity_checked,true);assert.equal(p.p_review.account_checked,true);assert.equal(p.p_review.scope_checked,true);
  c.payload=JSON.stringify(p);c.saved=result(c.s,p.p_review,p.p_request);c.denyProof=c.kind==='lost';return{data:c.saved,status:200};
 }};
}

