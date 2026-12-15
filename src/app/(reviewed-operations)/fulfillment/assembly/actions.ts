'use server';
import {redirect} from 'next/navigation';
import {z} from 'zod';
import {staffAssemblyRpc,staffAssemblyUrl,StaffAssemblyScope} from '@/lib/customer-portal/shared-stock-staff';
import {equalEvidence} from '@/lib/fulfillment-inventory/repack-work-contracts';

const parseCounts=(form:FormData,prefix:string)=>{
 const result:Record<string,number>={};
 for(const [key,value] of form)if(key.startsWith(prefix)){
  const id=key.slice(prefix.length);
  if((!z.uuid().safeParse(id).success&&!['1','6','10','12'].includes(id))||Object.hasOwn(result,id)||typeof value!=='string'||!/^\d{1,10}$/.test(value))throw Error('Invalid count');
  result[id]=Number(value);
 }
 return result;
};

export async function saveStaffAssembly(form:FormData){
 const parsed=StaffAssemblyScope.safeParse({owner:form.get('owner'),account:form.get('account'),request:form.get('request'),hold:form.get('hold')??undefined,mode:form.get('mode')});
 const key=z.uuid().safeParse(form.get('action_key')),actor=z.uuid().safeParse(form.get('actor'));
 const operation=form.get('operation');
 if(!parsed.success||!key.success||!actor.success||(operation!=='complete'&&operation!=='inspect'&&operation!=='assign'))redirect('/fulfillment/assembly');
 const scope=parsed.data,path=staffAssemblyUrl(scope);
 let verified=false,reference:string|undefined,payload:unknown;
 try{
  reference=z.string().trim().min(1).max(120).parse(form.get('reference'));
  const raw=z.string().max(250000).parse(form.get('snapshot'));
  payload=operation==='complete'?{manifest:JSON.parse(raw),unopened_packages:parseCounts(form,'source:'),outputs_counted:parseCounts(form,'output:'),
   output_expiry:form.get('expiry'),reference,physically_assembled:form.get('assembled')==='yes',lot_positions_verified:form.get('trace')==='yes',unopened_condition_checked:form.get('condition')==='yes'}:
   operation==='inspect'?{outputs_counted:parseCounts(form,'lot:'),reference,trace_checked:form.get('trace')==='yes',expiry_checked:form.get('expiry_checked')==='yes',condition_checked:form.get('condition')==='yes'}:
   {lots:JSON.parse(raw),reference,reviewed:form.get('reviewed')==='yes'};
  await staffAssemblyRpc(scope,operation,key.data,payload,actor.data);
 }catch{/* Read the original scope; an error is not proof of rollback. */}
 try{
  const saved=await staffAssemblyRpc(scope,scope.mode,null,null,actor.data);
  verified=operation==='complete'?saved.completion_key===key.data&&equalEvidence(saved.completion_review,payload):operation==='inspect'?saved.inspection_key===key.data&&equalEvidence(saved.inspection_review,payload):
   saved.phase==='assigned'&&reference!==undefined&&saved.assignment_reference===reference;
 }catch{/* Retain the exact scope and action key for a deliberate retry. */}
 redirect(`${path}&action=${key.data}${verified?'':'&check=yes'}`);
}
